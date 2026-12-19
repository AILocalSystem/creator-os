import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { ScriptedRecommendationProvider } from "@/test-utils/scripted-recommendation-provider";
import { createRecommendationIdeaDraft } from "@/lib/studio/generate-content";
import { parseSourceContextJson } from "@/lib/studio/schema";
import {
  computeRecommendationSignature,
  dismissRecommendation,
  generateVideoRecommendations,
  getPersistedRecommendationById,
  listPersistedRecommendations,
  markRecommendationReviewed,
  markRecommendationSaved,
  restoreRecommendation,
} from "./generate-recommendations";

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
    await db.contentRecommendation.deleteMany({ where: { accountId: { in: accountIds } } });
    await db.lead.deleteMany({ where: { content: { accountId: { in: accountIds } } } });
    await db.analyticsSnapshot.deleteMany({ where: { content: { accountId: { in: accountIds } } } });
    await db.contentClassification.deleteMany({ where: { accountId: { in: accountIds } } });
    await db.commentAnalysis.deleteMany({ where: { interaction: { accountId: { in: accountIds } } } });
    await db.interaction.deleteMany({ where: { accountId: { in: accountIds } } });
    await db.content.deleteMany({
      where: {
        accountId: { in: accountIds },
        NOT: { platformContentId: { startsWith: "test-content-" } },
      },
    });
    await db.masterContent.deleteMany({ where: { accountId: { in: accountIds } } });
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

test("computeRecommendationSignature normalizes key order, case, whitespace, and punctuation", () => {
  const sigA = computeRecommendationSignature(["text:setup", "text:template"], "  How to Build: WhatsApp Agents! ");
  const sigB = computeRecommendationSignature(["TEXT:TEMPLATE", "text:setup", "text:setup"], "how to build whatsapp agents");
  assert.equal(sigA, "text:setup,text:template|how-to-build-whatsapp-agents");
  assert.equal(sigA, sigB);
});

test("3-signal synthesis attaches verified 7B/7C performance, attributed enquiries, and ignores fabricated AI stats", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    // Boost demandStrength past 50 for text:template using 4 unique comments on 1+ posts
    for (let i = 0; i < 4; i++) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixture.account.id, post.id, member.id, "Template", {
        primaryCategory: "RESOURCE_REQUEST",
        topic: "AI Automations",
        businessSignal: i < 2,
      });
    }
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    // Seed 3 verified Reels in pillar "AI Automations" with Insights + 2 attributed Leads (via Lead.contentId)
    const viewsList = [1000, 1200, 1400];
    const verifiedPostIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const reel = await db.content.create({
        data: {
          accountId: fixture.account.id,
          platform: "instagram",
          platformContentId: `perf-reel-${nextSuffix()}`,
          contentType: "reel",
          mediaProductType: "REELS",
          isStandalone: true,
          title: `AI Automations Demo ${i + 1}`,
          publishedAt: new Date(Date.now() - (i + 2) * 86_400_000),
        },
      });
      verifiedPostIds.push(reel.id);
      await db.contentClassification.create({
        data: {
          contentId: reel.id,
          accountId: fixture.account.id,
          pillar: "AI Automations",
          hookPattern: "demo_first",
          ctaType: "keyword_comment",
          manuallyVerified: true,
          classificationSource: "manual",
        },
      });
      await db.analyticsSnapshot.create({
        data: {
          contentId: reel.id,
          snapshotDateKey: `2026-12-1${i}`,
          capturedAt: new Date(),
          status: "ok",
          views: viewsList[i],
          reach: 1000,
          likes: 50,
          comments: 10,
          shares: 10,
          saves: 50,
          totalInteractions: 120,
        },
      });
    }

    // Attach 2 real attributed Leads (1 high-intent) directly to reel 0 via Lead.contentId
    for (let i = 0; i < 2; i++) {
      const m = await createAudienceMember(memberIds);
      const inter = await createAnalyzed(fixture.account.id, verifiedPostIds[0], m.id, `Build inquiry ${i}`, {
        primaryCategory: "BUSINESS_INQUIRY",
        topic: "AI Automations",
        businessSignal: true,
        leadIntent: "AI_AGENT_BUILD",
      });
      await db.lead.create({
        data: {
          audienceMemberId: m.id,
          interactionId: inter.id,
          contentId: verifiedPostIds[0],
          platform: "instagram",
          intent: "AI_AGENT_BUILD",
          stage: i === 0 ? "high_intent" : "discovery",
          status: "new",
          score: i === 0 ? 85 : 40,
        },
      });
    }

    // Unverified AI classification must NEVER enter verified performance/patterns
    const unverifiedReel = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `unverified-reel-${nextSuffix()}`,
        contentType: "reel",
        mediaProductType: "REELS",
        isStandalone: true,
        title: "Unverified Huge Viral Reel",
        publishedAt: new Date(Date.now() - 86_400_000),
      },
    });
    await db.contentClassification.create({
      data: {
        contentId: unverifiedReel.id,
        accountId: fixture.account.id,
        pillar: "AI Automations",
        manuallyVerified: false,
        classificationSource: "ai_inferred",
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: unverifiedReel.id,
        snapshotDateKey: "2026-12-15",
        capturedAt: new Date(),
        status: "ok",
        views: 999999,
        reach: 500000,
        saves: 5000,
      },
    });

    const provider = new ScriptedRecommendationProvider([
      [
        {
          topic: "AI Automations Template Walkthrough",
          mainTopic: "AI Automations",
          citedPerformanceTopic: "AI Automations",
          whyRelevant: "Combines repeated template asks with strong saves on past AI Automations Reels.",
          suggestedVideoStyle: "educational_short",
          evidenceBasis: "6 comments asked for Template.",
          whyAudienceWantsIt: "Audience wants a concrete template.",
          underlyingProblem: "Starting from scratch is slow.",
          suggestedAngle: "Walk through one working template end-to-end.",
          suggestedHook: "Here is the exact template flow people kept asking about.",
          sourceDemandKeys: ["text:template"],
          experiment: {
            whatToChangeOrTest: "Show the finished workflow in the first 3 seconds.",
            whatToObserve: "Save rate by reach and attributed enquiries.",
          },
          // Attempted fabricated numbers that MUST be completely ignored
          demandStrength: 999,
          businessRelevance: 999,
          medianViews: 888888,
        },
        {
          topic: "Unmatched Topic Idea",
          mainTopic: "Brand New Unposted Pillar",
          citedPerformanceTopic: "Fake Unverified Pillar",
          evidenceBasis: "2 comments asked for Setup.",
          whyAudienceWantsIt: "People asked about setup.",
          underlyingProblem: "Setup feels confusing.",
          suggestedAngle: "Show basic setup steps.",
          suggestedHook: "Let's walk through setup.",
          sourceDemandKeys: ["text:setup"],
        },
        {
          topic: "Beginner Guide Idea",
          evidenceBasis: "2 comments asked for Guide.",
          whyAudienceWantsIt: "People asked for a guide.",
          underlyingProblem: "Need a clear path.",
          suggestedAngle: "Simple checklist.",
          suggestedHook: "Start here if you are new.",
          sourceDemandKeys: ["text:guide"],
        },
      ],
    ]);

    const result = await generateVideoRecommendations(fixture.account.id, provider);

    // Check prompt includes all 3 signals
    const promptMsg = provider.calls[0].userMessage;
    assert.ok(promptMsg.includes("<audience_demands>"));
    assert.ok(promptMsg.includes("<content_performance>"));
    assert.ok(promptMsg.includes("<patterns_and_experiments>"));
    assert.ok(!promptMsg.includes("999999"), "unverified AI reel must not leak into verified prompt stats");

    assert.equal(result.recommendations.length, 3);
    assert.equal(result.newCount, 3);
    assert.equal(result.duplicateSkippedCount, 0);
    assert.ok(result.batchId);

    const matched = result.recommendations.find((r) => r.sourceDemandKeys.includes("text:template"));
    assert.ok(matched);
    assert.equal(matched!.status, "active");
    assert.equal(matched!.batchId, result.batchId);
    assert.equal(matched!.mainTopic, "AI Automations");
    assert.equal(matched!.suggestedVideoStyle, "educational_short");
    assert.notEqual(matched!.demandStrength, 999);
    assert.notEqual(matched!.businessRelevance, 999);
    assert.equal(matched!.performanceEvidence?.hasVerifiedData, true);
    assert.equal(matched!.performanceEvidence?.matchedMainTopic, "AI Automations");
    assert.equal(matched!.performanceEvidence?.matchedPostCount, 3);
    assert.equal(matched!.performanceEvidence?.medianViews, 1200);
    assert.equal(matched!.performanceEvidence?.medianSaveRateByReach, 5);
    assert.equal(matched!.performanceEvidence?.supportingPosts.length, 3);
    assert.equal(matched!.businessEvidence?.matchedTopicEnquiries, 2);
    assert.equal(matched!.businessEvidence?.matchedTopicPostsWithEnquiries, 1);
    assert.equal(matched!.businessEvidence?.matchedTopicHighIntentEnquiries, 1);
    assert.equal(matched!.confidenceLevel, "strong");
    assert.ok(matched!.experiment?.whatToChangeOrTest.includes("first 3 seconds"));
    assert.equal(matched!.experiment?.supportingPostIds.length, 3);
    assert.ok(matched!.limitationsNote?.includes("confirmed Video Style tag"), "must disclose 0 verified Video Style tags");

    const unmatched = result.recommendations.find((r) => r.sourceDemandKeys.includes("text:setup"));
    assert.ok(unmatched);
    assert.equal(unmatched!.performanceEvidence?.matchedMainTopic, null);
    assert.equal(unmatched!.performanceEvidence?.matchedPostCount, 0);
    assert.equal(unmatched!.performanceEvidence?.medianViews, null);
    assert.equal(unmatched!.confidenceLevel, "limited");
    assert.ok(unmatched!.performanceEvidence?.summaryText.includes("No matching verified Reels yet"));

    // Verify full reload persistence
    const reloaded = await listPersistedRecommendations(fixture.account.id);
    assert.equal(reloaded.length, 3);
    const reloadedMatched = reloaded.find((r) => r.id === matched!.id);
    assert.ok(reloadedMatched);
    assert.equal(reloadedMatched!.performanceEvidence?.medianViews, 1200);
    assert.equal(reloadedMatched!.businessEvidence?.matchedTopicEnquiries, 2);
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("limited performance fallback discloses limited confidence when 0 posts have Insights", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    const provider = new ScriptedRecommendationProvider([
      validGeminiResponse([["text:template"], ["text:setup"], ["text:guide"]]),
    ]);
    const result = await generateVideoRecommendations(fixture.account.id, provider);

    assert.equal(result.recommendations.length, 3);
    for (const rec of result.recommendations) {
      assert.equal(rec.confidenceLevel, "limited");
      assert.equal(rec.performanceEvidence?.hasVerifiedData, false);
      assert.equal(rec.performanceEvidence?.availability, "limited");
      assert.equal(rec.performanceEvidence?.medianViews, null);
      assert.ok(rec.performanceEvidence?.summaryText.includes("No verified post Insights"));
      assert.ok(rec.limitationsNote?.includes("fewer than 3 verified posts with Insights"));
    }
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("deduplication skips duplicates already in active, saved, or dismissed status and feeds previously_generated_ideas", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    const initialOutput = validGeminiResponse([["text:template"], ["text:setup"], ["text:guide"]]);
    const firstRun = await generateVideoRecommendations(
      fixture.account.id,
      new ScriptedRecommendationProvider([initialOutput])
    );
    assert.equal(firstRun.newCount, 3);
    assert.equal(firstRun.duplicateSkippedCount, 0);

    // Move rec 1 -> saved, rec 2 -> dismissed, rec 0 remains active
    const draft = await createRecommendationIdeaDraft(fixture.account.id, {
      topic: firstRun.recommendations[1].topic,
      sourceDemandKeys: firstRun.recommendations[1].sourceDemandKeys,
      evidence: firstRun.recommendations[1].evidence,
    });
    await markRecommendationSaved(fixture.account.id, firstRun.recommendations[1].id, draft.id);
    await dismissRecommendation(fixture.account.id, firstRun.recommendations[2].id);

    // Re-run with the 3 existing (with punctuation/case variation on topic) + 1 genuinely new title
    const secondProvider = new ScriptedRecommendationProvider([
      [
        { ...initialOutput[0], topic: "  video idea 1!  " },
        initialOutput[1],
        initialOutput[2],
        {
          topic: "Fresh Distinct Follow-up Idea",
          evidenceBasis: "2 comments asked for Template.",
          whyAudienceWantsIt: "Different angle needed.",
          underlyingProblem: "Advanced mistake avoidance.",
          suggestedAngle: "Common pitfalls.",
          suggestedHook: "Stop making this mistake.",
          sourceDemandKeys: ["text:template", "text:setup"],
        },
      ],
    ]);
    const secondRun = await generateVideoRecommendations(fixture.account.id, secondProvider);

    assert.ok(secondProvider.calls[0].userMessage.includes("<previously_generated_ideas>"));
    assert.equal(secondRun.duplicateSkippedCount, 3);
    assert.equal(secondRun.newCount, 1);
    assert.equal(secondRun.recommendations.length, 1);
    assert.equal(secondRun.recommendations[0].topic, "Fresh Distinct Follow-up Idea");

    const allPersisted = await listPersistedRecommendations(fixture.account.id);
    assert.equal(allPersisted.length, 4);
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("lifecycle transitions preserve evidence and enforce strict accountId isolation", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  const memberIds: string[] = [];
  try {
    const postA = await createPost(fixtureA.account.id);
    await seedThreeValidDemands(fixtureA.account.id, postA, memberIds);

    const runA = await generateVideoRecommendations(
      fixtureA.account.id,
      new ScriptedRecommendationProvider([
        [
          {
            ...validGeminiResponse([["text:template"]])[0],
            experiment: {
              whatToChangeOrTest: "Open with a 2-second diagram.",
              whatToObserve: "Save rate by reach.",
            },
          },
          ...validGeminiResponse([["text:setup"], ["text:guide"]]),
        ],
      ])
    );
    const recA = runA.recommendations[0];
    assert.ok(recA);

    // Account B cannot read, review, dismiss, restore, or save Account A's recommendation
    assert.equal(await getPersistedRecommendationById(fixtureB.account.id, recA.id), null);
    assert.equal(await markRecommendationReviewed(fixtureB.account.id, recA.id), null);
    assert.equal(await dismissRecommendation(fixtureB.account.id, recA.id), null);
    assert.equal(await restoreRecommendation(fixtureB.account.id, recA.id), null);
    const foreignDraft = await createRecommendationIdeaDraft(fixtureB.account.id, {
      topic: "Foreign Draft",
      sourceDemandKeys: ["text:template"],
      evidence: [],
    });
    assert.equal(await markRecommendationSaved(fixtureA.account.id, recA.id, foreignDraft.id), null);
    assert.equal(await markRecommendationSaved(fixtureB.account.id, recA.id, foreignDraft.id), null);

    // Account A lifecycle transitions succeed and preserve original experiment & evidence
    const reviewed = await markRecommendationReviewed(fixtureA.account.id, recA.id);
    assert.ok(reviewed?.reviewedAt);

    const dismissed = await dismissRecommendation(fixtureA.account.id, recA.id);
    assert.equal(dismissed?.status, "dismissed");
    assert.ok(dismissed?.dismissedAt);
    assert.equal(dismissed?.experiment?.whatToChangeOrTest, "Open with a 2-second diagram.");

    const restored = await restoreRecommendation(fixtureA.account.id, recA.id);
    assert.equal(restored?.status, "active");
    assert.equal(restored?.dismissedAt, null);
    assert.equal(restored?.experiment?.whatToChangeOrTest, "Open with a 2-second diagram.");

    const draftA = await createRecommendationIdeaDraft(fixtureA.account.id, {
      recommendationId: recA.id,
      topic: recA.topic,
      mainTopic: "AI Automations",
      suggestedVideoStyle: "educational_short",
      whyRelevant: "Directly tests repeated demand.",
      confidenceLevel: recA.confidenceLevel,
      limitationsNote: recA.limitationsNote,
      evidenceBasis: recA.evidenceBasis,
      whyAudienceWantsIt: recA.whyAudienceWantsIt,
      underlyingProblem: recA.underlyingProblem,
      suggestedAngle: recA.suggestedAngle,
      suggestedHook: recA.suggestedHook,
      demandStrength: recA.demandStrength,
      businessRelevance: recA.businessRelevance,
      sourceDemandKeys: recA.sourceDemandKeys,
      evidence: recA.evidence,
      performanceEvidence: recA.performanceEvidence,
      businessEvidence: recA.businessEvidence,
      experiment: recA.experiment,
    });
    const saved = await markRecommendationSaved(fixtureA.account.id, recA.id, draftA.id);
    assert.equal(saved?.status, "saved");
    assert.equal(saved?.savedMasterContentId, draftA.id);
    assert.ok(saved?.savedAt);
    assert.equal(saved?.experiment?.whatToChangeOrTest, "Open with a 2-second diagram.");

    // Restoring a previously saved recommendation keeps status "saved"
    const restoredAfterSave = await restoreRecommendation(fixtureA.account.id, recA.id);
    assert.equal(restoredAfterSave?.status, "saved");
    assert.equal(restoredAfterSave?.savedMasterContentId, draftA.id);

    // Enriched draft handoff fields preserved in MasterContent
    assert.equal(draftA.contentPillar, "AI Automations");
    assert.equal(draftA.format, "educational_short");
    assert.ok(draftA.coreIdea?.includes("Why relevant: Directly tests repeated demand."));
    assert.ok(draftA.coreIdea?.includes("Experiment to test: Open with a 2-second diagram."));
    assert.equal(draftA.sourceContext?.recommendationId, recA.id);
    assert.equal(draftA.sourceContext?.experiment?.whatToChangeOrTest, "Open with a 2-second diagram.");
    assert.equal(draftA.sourceContext?.performanceEvidence?.availability, "limited");

    // Backwards-compatible parsing of legacy Phase 3 drafts
    const legacyParsed = parseSourceContextJson(
      JSON.stringify({
        topic: "Legacy Phase 3 Idea",
        evidenceBasis: "3 comments asked.",
        demandStrength: 45,
        businessRelevance: 10,
        sourceDemandKeys: ["text:template"],
        evidence: [],
      })
    );
    assert.ok(legacyParsed);
    assert.equal(legacyParsed!.topic, "Legacy Phase 3 Idea");
    assert.equal(legacyParsed!.recommendationId, undefined);
    assert.equal(legacyParsed!.performanceEvidence, undefined);
  } finally {
    await cleanupExtras([fixtureA.account.id, fixtureB.account.id], memberIds);
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("topic matching rejects hallucinated citations and non-boundary substrings while deduping keys and handling Unicode signatures", async () => {
  // Pure non-ASCII topics keep distinct signature keys instead of collapsing to ""
  const sig1 = computeRecommendationSignature(["k1"], "व्हाट्सएप एजेंट");
  const sig2 = computeRecommendationSignature(["k1"], "वॉयस एजेंट");
  assert.notEqual(sig1, sig2);
  assert.ok(sig1.length > "k1|".length);

  const fixture = await createFixture();
  const memberIds: string[] = [];
  let postId: string | null = null;
  try {
    const post = await createPost(fixture.account.id);
    postId = post.id;
    await seedThreeValidDemands(fixture.account.id, post, memberIds);

    // Verified classification with short pillar "App" + 1 snapshot
    await db.contentClassification.create({
      data: {
        contentId: post.id,
        accountId: fixture.account.id,
        pillar: "App",
        hookPattern: "problem_callout",
        ctaType: "keyword_comment",
        classificationSource: "manual",
        manuallyVerified: true,
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: post.id,
        snapshotDateKey: "2026-12-10",
        views: 4200,
        reach: 3000,
        saves: 60,
        totalInteractions: 140,
      },
    });

    const provider = new ScriptedRecommendationProvider([
      [
        {
          topic: "Approvals Workflow Setup",
          mainTopic: "Approvals",
          citedPerformanceTopic: "Nonexistent Hallucinated Pillar",
          evidenceBasis: "2 comments asked for Setup.",
          whyAudienceWantsIt: "Need setup guide.",
          underlyingProblem: "Manual approvals bottleneck.",
          suggestedAngle: "Step-by-step approval flow.",
          suggestedHook: "Stop waiting on manual approvals.",
          sourceDemandKeys: ["text:setup", "text:setup"], // duplicate keys
        },
        {
          topic: "Approvals Automation Guide",
          mainTopic: "Approvals",
          citedPerformanceTopic: null, // absent citation -> word-boundary check ("App" must NOT match "Approvals")
          evidenceBasis: "2 comments asked for Guide me.",
          whyAudienceWantsIt: "Want clean guide.",
          underlyingProblem: "Confusing steps.",
          suggestedAngle: "Clear overview.",
          suggestedHook: "Here is the workflow.",
          sourceDemandKeys: ["text:guide"],
        },
        {
          topic: "Template Walkthrough",
          evidenceBasis: "2 comments asked for Template.",
          whyAudienceWantsIt: "Need template.",
          underlyingProblem: "Blank-page friction.",
          suggestedAngle: "Start from a proven template.",
          suggestedHook: "Steal this starter layout.",
          sourceDemandKeys: ["text:template"],
        },
      ],
    ]);

    const res = await generateVideoRecommendations(fixture.account.id, provider);
    assert.equal(res.recommendations.length, 3);

    const hallucinatedCite = res.recommendations.find((r) => r.topic === "Approvals Workflow Setup");
    assert.ok(hallucinatedCite);
    assert.equal(hallucinatedCite!.performanceEvidence?.matchedMainTopic, null);
    assert.deepEqual(hallucinatedCite!.sourceDemandKeys, ["text:setup"]);
    assert.equal(hallucinatedCite!.evidence.length, 1);

    const substringBoundary = res.recommendations.find((r) => r.topic === "Approvals Automation Guide");
    assert.ok(substringBoundary);
    assert.equal(substringBoundary!.performanceEvidence?.matchedMainTopic, null);
  } finally {
    await db.contentRecommendation.deleteMany({ where: { accountId: fixture.account.id } });
    await db.contentClassification.deleteMany({ where: { accountId: fixture.account.id } });
    if (postId) {
      await db.analyticsSnapshot.deleteMany({ where: { contentId: postId } });
    }
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});
