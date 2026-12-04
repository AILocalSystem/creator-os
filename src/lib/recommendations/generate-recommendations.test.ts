import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { ScriptedRecommendationProvider } from "@/test-utils/scripted-recommendation-provider";
import { generateVideoRecommendations } from "./generate-recommendations";

let seq = 0;
function nextSuffix(): string {
  seq += 1;
  return `${Date.now()}-${seq}`;
}

async function createAudienceMember(memberIds: string[]) {
  const suffix = nextSuffix();
  const member = await db.audienceMember.create({ data: { platform: "instagram", platformUserId: `rec-user-${suffix}`, interactionCount: 1 } });
  memberIds.push(member.id);
  return member;
}

async function createPost(accountId: string) {
  const suffix = nextSuffix();
  return db.content.create({
    data: { accountId, platform: "instagram", platformContentId: `rec-content-${suffix}`, contentType: "reel", title: `Post ${suffix}` },
  });
}

async function createAnalyzed(
  accountId: string,
  contentId: string,
  audienceMemberId: string,
  text: string,
  analysis: { primaryCategory: string; topic?: string; businessSignal?: boolean; leadIntent?: string | null }
) {
  const suffix = nextSuffix();
  const interaction = await db.interaction.create({
    data: {
      platform: "instagram",
      accountId,
      contentId,
      audienceMemberId,
      externalId: `rec-${suffix}`,
      text,
      interactionType: "comment",
      publishedAt: new Date(),
    },
  });
  await db.commentAnalysis.create({
    data: {
      interactionId: interaction.id,
      primaryCategory: analysis.primaryCategory,
      topic: analysis.topic ?? "General",
      sentiment: "neutral",
      businessSignal: analysis.businessSignal ?? false,
      contentSignal: true,
      communitySignal: false,
      leadIntent: analysis.leadIntent ?? null,
      requiresReply: true,
      requiresHumanReview: false,
      confidence: 0.9,
      inputHash: `hash-${suffix}`,
    },
  });
  return interaction;
}

async function cleanupExtras(accountIds: string[], memberIds: string[]) {
  if (accountIds.length) {
    await db.commentAnalysis.deleteMany({ where: { interaction: { accountId: { in: accountIds } } } });
    await db.interaction.deleteMany({ where: { accountId: { in: accountIds } } });
  }
  if (memberIds.length) await db.audienceMember.deleteMany({ where: { id: { in: memberIds } } });
}

// Seeds 3 qualifying demands (2+ comments each) so the "at least 3 valid
// demands" floor is met and Gemini synthesis is actually attempted.
async function seedThreeValidDemands(accountId: string, post: { id: string }, memberIds: string[]) {
  const topics: Array<[string, string]> = [
    ["Template", "AI Automations"],
    ["Setup", "WhatsApp AI Agents"],
    ["Guide me", "Tutorials"],
  ];
  for (const [text, topic] of topics) {
    for (let i = 0; i < 2; i++) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(accountId, post.id, member.id, text, { primaryCategory: i === 0 ? "RESOURCE_REQUEST" : "TUTORIAL_REQUEST", topic });
    }
  }
}

function validGeminiResponse(sourceDemandKeys: string[][]) {
  return sourceDemandKeys.map((keys, i) => ({
    topic: `Video idea ${i + 1}`,
    evidenceBasis: "Multiple people left comments asking for this directly.",
    whyAudienceWantsIt: "Multiple people asked for this directly.",
    underlyingProblem: "They don't know how to get started.",
    suggestedAngle: "Step-by-step walkthrough from zero.",
    suggestedHook: "You've been asking for this — here it is.",
    sourceDemandKeys: keys,
  }));
}

test("recommendations are generated from demand data, not raw comments", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    // 5 supporting comments for one demand — only a capped few should ever
    // reach the prompt, proving the engine sends aggregated demand data
    // (comment counts, intent breakdown) rather than every raw comment.
    for (let i = 0; i < 5; i++) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixture.account.id, post.id, member.id, "Template", { primaryCategory: "RESOURCE_REQUEST" });
    }
    await seedThreeValidDemands(fixture.account.id, post, memberIds); // pad past the 3-valid-demand floor

    // 3 items (matching the 3 valid demands) so this response is accepted
    // on the first attempt — this test is about what's SENT, not the
    // under-fill retry behavior (covered separately).
    const provider = new ScriptedRecommendationProvider([validGeminiResponse([["text:template"], ["text:setup"], ["text:guide"]])]);
    await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 1);
    const { userMessage } = provider.calls[0];
    assert.ok(userMessage.includes("supportingComments:"), "must send aggregated demand fields, not raw comments");
    assert.ok(userMessage.includes("uniquePeople:"), "must send aggregated demand fields, not raw comments");

    const occurrences = userMessage.split('"Template"').length - 1 + userMessage.split('"template"').length - 1;
    assert.ok(occurrences <= 2, "at most a capped number of representative comments per demand, not all 5 raw comments");
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("account A cannot use account B's demands", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  const memberIds: string[] = [];
  try {
    const postA = await createPost(fixtureA.account.id);
    const postB = await createPost(fixtureB.account.id);
    // Both accounts get the exact same demand keys/labels/comment texts —
    // the only way A's result can be "clean" is if computeAudienceDemands
    // was actually scoped to A's own interactions, not a global query.
    await seedThreeValidDemands(fixtureA.account.id, postA, memberIds);
    await seedThreeValidDemands(fixtureB.account.id, postB, memberIds);
    // Account B gets 3 extra "Template" comments on top — if account
    // isolation broke, A's "text:template" demand would pick these up too.
    for (let i = 0; i < 3; i++) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixtureB.account.id, postB.id, member.id, "Template", { primaryCategory: "RESOURCE_REQUEST" });
    }

    const provider = new ScriptedRecommendationProvider([validGeminiResponse([["text:template"], ["text:setup"], ["text:guide"]])]);
    const result = await generateVideoRecommendations(fixtureA.account.id, provider);

    const rec = result.recommendations.find((r) => r.sourceDemandKeys.includes("text:template"));
    assert.ok(rec);
    assert.equal(rec!.accountId, fixtureA.account.id);
    assert.equal(rec!.evidence[0].supportingCommentCount, 2, "must reflect only account A's 2 comments, not account B's extra 3");
  } finally {
    await cleanupExtras([fixtureA.account.id, fixtureB.account.id], memberIds);
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("emoji-only demand cannot produce a recommendation", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    for (const text of ["🔥", "❤️", "🙌"]) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixture.account.id, post.id, member.id, text, { primaryCategory: "POSITIVE_FEEDBACK" });
    }

    const provider = new ScriptedRecommendationProvider([]); // must never be called
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 0);
    assert.equal(result.recommendations.length, 0);
    assert.equal(result.skippedReason, "insufficient_demand_signal");
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("fewer than 3 valid demands is handled gracefully", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    // Only 2 qualifying demands (2 comments each) — below the floor of 3.
    for (const text of ["Template", "Setup"]) {
      for (let i = 0; i < 2; i++) {
        const member = await createAudienceMember(memberIds);
        await createAnalyzed(fixture.account.id, post.id, member.id, text, { primaryCategory: "RESOURCE_REQUEST" });
      }
    }

    const provider = new ScriptedRecommendationProvider([]); // must never be called
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 0);
    assert.deepEqual(result, { recommendations: [], skippedReason: "insufficient_demand_signal" });
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("output is limited to 5 recommendations", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    const fiveRecommendations = validGeminiResponse([
      ["text:template"],
      ["text:setup"],
      ["text:guide"],
      ["text:template", "text:setup"],
      ["text:setup", "text:guide"],
    ]);
    const provider = new ScriptedRecommendationProvider([fiveRecommendations]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(result.recommendations.length, 5);
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("malformed Gemini output is handled safely (retries once, then fails gracefully)", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    const provider = new ScriptedRecommendationProvider([{ not: "an array of recommendations" }, { still: "wrong shape" }]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 2, "must retry exactly once before giving up");
    assert.deepEqual(result, { recommendations: [], skippedReason: "invalid_output" });
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("a recommendation citing an unknown/hallucinated demand key is dropped", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    // 3 genuine items (so the first attempt already meets the 3-minimum
    // even after the fabricated one is dropped, keeping this test focused
    // on key-validation rather than the separate under-fill retry) plus one
    // citing only a fabricated key.
    const provider = new ScriptedRecommendationProvider([
      [
        ...validGeminiResponse([["text:template"], ["text:setup"], ["text:guide"]]),
        { ...validGeminiResponse([["text:not-a-real-demand-key"]])[0], topic: "Invented topic" },
      ],
    ]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 1);
    assert.equal(result.recommendations.length, 3, "the recommendation citing only a fabricated key must be dropped");
    assert.ok(!result.recommendations.some((r) => r.topic === "Invented topic"));
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("strongly related demands can still be combined into one recommendation", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds); // text:template, text:setup, text:guide
    // A 4th valid demand so the response below can still return 3 items
    // (meeting the target) after combining two of the other three.
    for (let i = 0; i < 2; i++) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixture.account.id, post.id, member.id, "Blueprint", { primaryCategory: "RESOURCE_REQUEST" });
    }

    const provider = new ScriptedRecommendationProvider([
      validGeminiResponse([["text:template", "text:setup"], ["text:guide"], ["text:blueprint"]]),
    ]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 1);
    const combined = result.recommendations.find((r) => r.sourceDemandKeys.length === 2);
    assert.ok(combined, "a recommendation citing two demand keys must be accepted, not split or rejected");
    assert.equal(combined!.evidence.length, 2, "evidence must be attached from both cited demands");
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("3 valid candidate demands producing 3 distinct recommendations is accepted without a retry", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    const provider = new ScriptedRecommendationProvider([validGeminiResponse([["text:template"], ["text:setup"], ["text:guide"]])]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 1, "3 distinct recommendations from 3 candidates needs no retry");
    assert.equal(result.recommendations.length, 3);
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("fewer than 3 recommendations with >=3 valid candidate demands triggers the retry with an explicit instruction", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    const provider = new ScriptedRecommendationProvider([
      validGeminiResponse([["text:template"]]), // only 1, despite 3 candidates
      validGeminiResponse([["text:template"], ["text:setup"], ["text:guide"]]), // retry covers all 3
    ]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 2, "must retry exactly once when under-filled");
    assert.ok(
      provider.calls[1].userMessage.includes("only 1 recommendation"),
      "the retry must carry an explicit instruction naming the under-fill"
    );
    assert.equal(result.recommendations.length, 3);
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("still fewer than 3 after the one retry is accepted gracefully, not discarded", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    const provider = new ScriptedRecommendationProvider([
      validGeminiResponse([["text:template"]]),
      validGeminiResponse([["text:template"], ["text:setup"]]), // retry still only 2 — genuinely fewer than 3
    ]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 2, "exactly one retry, never more");
    assert.equal(result.recommendations.length, 2, "a smaller honest count is accepted rather than treated as failure");
    assert.equal(result.skippedReason, undefined);
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("recommendations citing the exact same set of source demands are deduped (structural distinctness backstop)", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds); // text:template, text:setup, text:guide
    // A 4th valid demand so that after the duplicate below is dropped, 3
    // distinct recommendations still remain and no retry is triggered.
    for (let i = 0; i < 2; i++) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixture.account.id, post.id, member.id, "Blueprint", { primaryCategory: "RESOURCE_REQUEST" });
    }

    const duplicated = validGeminiResponse([["text:template"], ["text:template"], ["text:setup"], ["text:blueprint"]]);
    duplicated[1].topic = "A differently-worded restatement of the same idea";
    const provider = new ScriptedRecommendationProvider([duplicated]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 1, "deduping must not itself trigger a retry when enough distinct ones remain");
    const templateRecs = result.recommendations.filter((r) => r.sourceDemandKeys.length === 1 && r.sourceDemandKeys[0] === "text:template");
    assert.equal(templateRecs.length, 1, "two recommendations citing the identical single demand must collapse to one");
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("evidence, demand strength, and business relevance are preserved from real demand data, not the model", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    // A business-flavored demand mixed in for realism — a word not used by
    // seedThreeValidDemands below, so its count can't collide with theirs.
    for (let i = 0; i < 2; i++) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixture.account.id, post.id, member.id, "Onboarding", {
        primaryCategory: "RESOURCE_REQUEST",
        businessSignal: i === 0,
      });
    }
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    // 4 items (all 4 valid demands) so this is accepted on the first
    // attempt — this test is about evidence integrity, not the retry gate.
    const provider = new ScriptedRecommendationProvider([
      validGeminiResponse([["text:onboarding"], ["text:template"], ["text:setup"], ["text:guide"]]),
    ]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(provider.calls.length, 1);
    const rec = result.recommendations.find((r) => r.sourceDemandKeys.includes("text:onboarding"));
    assert.ok(rec);
    assert.equal(rec!.evidence.length, 1);
    assert.equal(rec!.evidence[0].supportingCommentCount, 2);
    assert.equal(rec!.evidence[0].uniqueAudienceCount, 2);
    assert.equal(rec!.businessRelevance, 50, "businessRelevance must come from real demand data (1 of 2 comments had businessSignal), never from the model");
    assert.ok(rec!.demandStrength > 0);
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});
