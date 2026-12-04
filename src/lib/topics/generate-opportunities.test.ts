import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { generateContentOpportunities } from "./generate-opportunities";
import { KeywordTopicEngine } from "./keyword-topic-engine";

async function analyze(interactionId: string, topic: string, businessSignal = false) {
  await db.commentAnalysis.create({
    data: {
      interactionId,
      primaryCategory: "TOPIC_REQUEST",
      topic,
      sentiment: "neutral",
      businessSignal,
      requiresReply: true,
      requiresHumanReview: false,
      confidence: 0.9,
      inputHash: "test-hash",
    },
  });
}

test("groups repeated topics into an opportunity with retrievable evidence", async () => {
  const fixture = await createFixture();
  const topic = `Test Topic ${fixture.tag}`;
  try {
    const a = await fixture.createInteraction("Can this work with WhatsApp?", { likeCount: 5 });
    const b = await fixture.createInteraction("How do I connect WhatsApp?", { likeCount: 3 });
    const c = await fixture.createInteraction("Would this work with WhatsApp Business?", { likeCount: 10 });
    await analyze(a.id, topic, true);
    await analyze(b.id, topic);
    await analyze(c.id, topic);

    // Below the minimum-evidence threshold — must not produce an opportunity.
    const lonely = await fixture.createInteraction("Unrelated one-off comment");
    await analyze(lonely.id, `Lonely Topic ${fixture.tag}`);

    const results = await generateContentOpportunities(new KeywordTopicEngine());
    const match = results.find((r) => r.opportunity.topic === topic);
    assert.ok(match, "expected an opportunity for the repeated topic");
    assert.equal(match!.evidenceCount, 3);
    assert.ok(match!.opportunity.totalScore >= 0 && match!.opportunity.totalScore <= 100);
    assert.equal(match!.opportunity.businessRelevanceScore, Math.round((1 / 3) * 100));

    const noMatch = results.find((r) => r.opportunity.topic === `Lonely Topic ${fixture.tag}`);
    assert.equal(noMatch, undefined, "a single comment must not become an opportunity");

    // Evidence traceability: every supporting comment must be findable from the opportunity.
    const cluster = await db.topicCluster.findFirstOrThrow({ where: { contentOpportunityId: match!.opportunity.id } });
    const members = await db.clusterMember.findMany({ where: { clusterId: cluster.id } });
    assert.deepEqual(
      members.map((m) => m.interactionId).sort(),
      [a.id, b.id, c.id].sort()
    );
  } finally {
    // TopicCluster.members (ClusterMember) cascade-delete with the cluster.
    await db.topicCluster.deleteMany({ where: { contentOpportunity: { topic: { in: [topic, `Lonely Topic ${fixture.tag}`] } } } });
    await db.contentOpportunity.deleteMany({ where: { topic: { in: [topic, `Lonely Topic ${fixture.tag}`] } } });
    await fixture.cleanup();
  }
});

test("account-scoped run only pulls evidence from the given account, not other accounts' data", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  const topicA = `Scoped Topic A ${fixtureA.tag}`;
  const topicB = `Scoped Topic B ${fixtureB.tag}`;
  try {
    // Account A: 3 comments on topicA (enough evidence).
    for (const text of ["A comment one", "A comment two", "A comment three"]) {
      const interaction = await fixtureA.createInteraction(text);
      await analyze(interaction.id, topicA);
    }
    // Account B: 3 comments on topicB (also enough evidence, on a DIFFERENT account).
    for (const text of ["B comment one", "B comment two", "B comment three"]) {
      const interaction = await fixtureB.createInteraction(text);
      await analyze(interaction.id, topicB);
    }

    const scopedToA = await generateContentOpportunities(new KeywordTopicEngine(), { accountId: fixtureA.account.id });
    assert.ok(scopedToA.some((r) => r.opportunity.topic === topicA), "account A's own topic must be included");
    assert.equal(
      scopedToA.some((r) => r.opportunity.topic === topicB),
      false,
      "account B's data must not contaminate an account-A-scoped run"
    );
  } finally {
    await db.topicCluster.deleteMany({ where: { contentOpportunity: { topic: { in: [topicA, topicB] } } } });
    await db.contentOpportunity.deleteMany({ where: { topic: { in: [topicA, topicB] } } });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});
