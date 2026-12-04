import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { getActionCenterData } from "./get-action-center-data";

// getActionCenterData() reads the whole DB (like the real page does), so
// this asserts our fixture rows are present and correctly shaped rather than
// exact totals — dev.db legitimately has other rows from prior runs.
test("aggregates a business lead, a community member, and an attention item from real data", async () => {
  const fixture = await createFixture();
  const leadInteraction = await fixture.createInteraction("Can you build this for my clinic?");
  const attentionInteraction = await fixture.createInteraction("This API has changed, it's broken now");

  await db.commentAnalysis.create({
    data: {
      interactionId: leadInteraction.id,
      primaryCategory: "SERVICE_REQUEST",
      topic: "AI automation",
      sentiment: "positive",
      businessSignal: true,
      leadIntent: "SERVICE",
      leadStage: "high_intent",
      requiresReply: true,
      requiresHumanReview: false,
      confidence: 0.9,
      inputHash: "test-hash-1",
    },
  });
  const lead = await db.lead.create({
    data: {
      interactionId: leadInteraction.id,
      contentId: fixture.content.id,
      platform: "instagram",
      intent: "SERVICE",
      stage: "high_intent",
      score: 88,
      scoreFactors: JSON.stringify(["Expressed service intent"]),
    },
  });

  await db.commentAnalysis.create({
    data: {
      interactionId: attentionInteraction.id,
      primaryCategory: "TECHNICAL_CORRECTION",
      topic: "API change",
      sentiment: "neutral",
      requiresReply: true,
      requiresHumanReview: true,
      confidence: 0.6,
      inputHash: "test-hash-2",
    },
  });

  const community = await db.communityMember.create({
    data: {
      audienceMemberId: fixture.audienceMember.id,
      state: "superfan",
      signals: JSON.stringify({ interactionCount: 10, postsEngaged: 6, weeksActive: 5 }),
    },
  });

  try {
    const data = await getActionCenterData();

    const businessMatch = data.business.find((b) => b.id === lead.id);
    assert.ok(businessMatch, "the lead should appear in the business section");
    assert.equal(businessMatch!.intent, "SERVICE");
    assert.equal(businessMatch!.score, 88);
    assert.equal(businessMatch!.recommendedAction.length > 0, true);

    const communityMatch = data.community.find((c) => c.id === community.id);
    assert.ok(communityMatch, "the community member should appear in the community section");
    assert.equal(communityMatch!.state, "superfan");

    const attentionMatch = data.attention.find((a) => a.text.includes("API has changed"));
    assert.ok(attentionMatch, "the technical correction should appear in the attention section");

    assert.ok(data.counts.business >= 1);
    assert.ok(data.counts.technicalCorrections >= 1);
  } finally {
    await db.lead.delete({ where: { id: lead.id } }).catch(() => {});
    await db.communityMember.delete({ where: { id: community.id } }).catch(() => {});
    await db.commentAnalysis.deleteMany({ where: { interactionId: { in: [leadInteraction.id, attentionInteraction.id] } } });
    await fixture.cleanup();
  }
});
