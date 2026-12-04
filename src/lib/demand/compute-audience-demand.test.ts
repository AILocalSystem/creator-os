import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { computeAudienceDemands } from "./compute-audience-demand";

let seq = 0;
function nextSuffix(): string {
  seq += 1;
  return `${Date.now()}-${seq}`;
}

// AudienceMember has no accountId (it's cross-account by design) so it isn't
// covered by Account's cascade delete like Content/Interaction are — callers
// track member ids and interaction-owning account ids themselves and clean
// both up explicitly (interactions/analyses first, so nothing is still
// pointing at an AudienceMember row when it's deleted).
async function createAudienceMember(memberIds: string[]) {
  const suffix = nextSuffix();
  const member = await db.audienceMember.create({ data: { platform: "instagram", platformUserId: `demand-user-${suffix}`, interactionCount: 1 } });
  memberIds.push(member.id);
  return member;
}

async function createPost(accountId: string) {
  const suffix = nextSuffix();
  return db.content.create({
    data: { accountId, platform: "instagram", platformContentId: `demand-content-${suffix}`, contentType: "reel", title: `Post ${suffix}` },
  });
}

async function createAnalyzed(
  accountId: string,
  contentId: string,
  audienceMemberId: string,
  text: string,
  analysis: {
    primaryCategory: string;
    topic?: string;
    businessSignal?: boolean;
    leadIntent?: string | null;
  }
) {
  const suffix = nextSuffix();
  const interaction = await db.interaction.create({
    data: {
      platform: "instagram",
      accountId,
      contentId,
      audienceMemberId,
      externalId: `demand-${suffix}`,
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

// Cleans up everything a test created OUTSIDE the fixture's own tracking
// (extra interactions/analyses by account, extra audience members) — always
// called BEFORE fixture.cleanup() so nothing is left referencing rows the
// fixture is about to delete.
async function cleanupExtras(accountIds: string[], memberIds: string[]) {
  if (accountIds.length) {
    await db.commentAnalysis.deleteMany({ where: { interaction: { accountId: { in: accountIds } } } });
    await db.interaction.deleteMany({ where: { accountId: { in: accountIds } } });
  }
  if (memberIds.length) await db.audienceMember.deleteMany({ where: { id: { in: memberIds } } });
}

test("duplicate template requests aggregate into one demand", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    // Topics deliberately differ per comment, matching real observed Gemini
    // output for these exact four strings (it labeled the literal word
    // "Template" as "AI Automations", "AI workflows", and "templates" across
    // different real comments) — proving grouping does not depend on topic
    // agreement for short, concrete requests like this.
    const variants: Array<[string, string]> = [
      ["Template", "AI Automations"],
      ["Template please", "AI workflows"],
      ["I need this template", "AI templates"],
      ["Send template", "templates"],
    ];
    for (const [text, topic] of variants) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixture.account.id, post.id, member.id, text, { primaryCategory: "RESOURCE_REQUEST", topic });
    }

    const demands = await computeAudienceDemands(fixture.account.id);
    assert.equal(demands.length, 1, "all four template variants must collapse into a single demand");
    assert.equal(demands[0].supportingCommentCount, 4);
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("repeated requests from one person do not equal many unique people", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);

    // Same person, 3 comments.
    const repeatMember = await createAudienceMember(memberIds);
    for (let i = 0; i < 3; i++) {
      await createAnalyzed(fixture.account.id, post.id, repeatMember.id, "Setup", { primaryCategory: "RESOURCE_REQUEST" });
    }
    const repeatDemands = await computeAudienceDemands(fixture.account.id);
    const repeatDemand = repeatDemands.find((d) => d.supportingCommentCount === 3);
    assert.ok(repeatDemand);
    assert.equal(repeatDemand!.uniqueAudienceCount, 1);

    // Clear that data, then 3 different people asking the same thing.
    await db.commentAnalysis.deleteMany({ where: { interaction: { accountId: fixture.account.id } } });
    await db.interaction.deleteMany({ where: { accountId: fixture.account.id } });
    for (let i = 0; i < 3; i++) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixture.account.id, post.id, member.id, "Setup", { primaryCategory: "RESOURCE_REQUEST" });
    }
    const distinctDemands = await computeAudienceDemands(fixture.account.id);
    const distinctDemand = distinctDemands.find((d) => d.supportingCommentCount === 3);
    assert.ok(distinctDemand);
    assert.equal(distinctDemand!.uniqueAudienceCount, 3);

    assert.ok(
      distinctDemand!.demandScore > repeatDemand!.demandScore,
      "the same comment count from 3 distinct people must score higher than from 1 repeat person"
    );
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("emoji-only positive feedback does not create a topic demand", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    for (const text of ["🔥", "❤️", "🙌"]) {
      const member = await createAudienceMember(memberIds);
      await createAnalyzed(fixture.account.id, post.id, member.id, text, { primaryCategory: "POSITIVE_FEEDBACK", topic: "general appreciation" });
    }

    const demands = await computeAudienceDemands(fixture.account.id);
    assert.equal(demands.length, 0, "positive-feedback-only interactions must never produce a demand");
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("account scoping: one account's demands never include another account's data", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  const memberIds: string[] = [];
  try {
    const postA = await createPost(fixtureA.account.id);
    const postB = await createPost(fixtureB.account.id);
    const memberA = await createAudienceMember(memberIds);
    const memberB = await createAudienceMember(memberIds);

    // Same demand text/topic on both accounts.
    await createAnalyzed(fixtureA.account.id, postA.id, memberA.id, "Blueprint", { primaryCategory: "TOPIC_REQUEST", topic: "AI Blueprint" });
    await createAnalyzed(fixtureB.account.id, postB.id, memberB.id, "Blueprint", { primaryCategory: "TOPIC_REQUEST", topic: "AI Blueprint" });

    const demandsA = await computeAudienceDemands(fixtureA.account.id);
    assert.equal(demandsA.length, 1);
    assert.equal(demandsA[0].supportingCommentCount, 1, "must not include account B's matching comment");
    assert.equal(demandsA[0].accountId, fixtureA.account.id);
  } finally {
    await cleanupExtras([fixtureA.account.id, fixtureB.account.id], memberIds);
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("multiple intents/categories can contribute to the same underlying demand", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    const m1 = await createAudienceMember(memberIds);
    const m2 = await createAudienceMember(memberIds);
    const m3 = await createAudienceMember(memberIds);

    await createAnalyzed(fixture.account.id, post.id, m1.id, "Setup", { primaryCategory: "RESOURCE_REQUEST" });
    await createAnalyzed(fixture.account.id, post.id, m2.id, "Setup please", { primaryCategory: "TUTORIAL_REQUEST" });
    await createAnalyzed(fixture.account.id, post.id, m3.id, "Send setup", { primaryCategory: "FOLLOW_UP_QUESTION" });

    const demands = await computeAudienceDemands(fixture.account.id);
    assert.equal(demands.length, 1);
    assert.equal(demands[0].supportingCommentCount, 3);
    assert.deepEqual(demands[0].intentBreakdown, {
      RESOURCE_REQUEST: 1,
      TUTORIAL_REQUEST: 1,
      FOLLOW_UP_QUESTION: 1,
    });
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("EXPERIENCE_SHARED only reinforces an already-recurring demand, never creates one on its own", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post = await createPost(fixture.account.id);
    const m1 = await createAudienceMember(memberIds);
    const m2 = await createAudienceMember(memberIds);
    const m3 = await createAudienceMember(memberIds);

    await createAnalyzed(fixture.account.id, post.id, m1.id, "Template", { primaryCategory: "RESOURCE_REQUEST" });
    // Reinforces the "template" demand — shares its key.
    await createAnalyzed(fixture.account.id, post.id, m2.id, "Template", { primaryCategory: "EXPERIENCE_SHARED" });
    // Matches nothing — must be dropped, not become its own demand.
    await createAnalyzed(fixture.account.id, post.id, m3.id, "Unrelated", { primaryCategory: "EXPERIENCE_SHARED" });

    const demands = await computeAudienceDemands(fixture.account.id);
    assert.equal(demands.length, 1, "the lone unmatched EXPERIENCE_SHARED comment must not become its own demand");
    assert.equal(demands[0].supportingCommentCount, 2);
    assert.deepEqual(demands[0].intentBreakdown, { RESOURCE_REQUEST: 1, EXPERIENCE_SHARED: 1 });
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});

test("demand score is deterministic across repeated runs on the same data", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const post1 = await createPost(fixture.account.id);
    const post2 = await createPost(fixture.account.id);
    const m1 = await createAudienceMember(memberIds);
    const m2 = await createAudienceMember(memberIds);

    await createAnalyzed(fixture.account.id, post1.id, m1.id, "Onboarding", { primaryCategory: "TOPIC_REQUEST", topic: "Onboarding" });
    await createAnalyzed(fixture.account.id, post2.id, m2.id, "Onboarding", { primaryCategory: "TOPIC_REQUEST", topic: "Onboarding" });

    const run1 = await computeAudienceDemands(fixture.account.id);
    const run2 = await computeAudienceDemands(fixture.account.id);

    assert.equal(JSON.stringify(run1), JSON.stringify(run2), "identical input must produce identical output — no Gemini, no randomness");
  } finally {
    await cleanupExtras([fixture.account.id], memberIds);
    await fixture.cleanup();
  }
});
