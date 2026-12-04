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

test("falls back to IG caption and @authorUsername when title and authorName are null", async () => {
  const fixture = await createFixture();
  const igContent = await db.content.create({
    data: {
      accountId: fixture.account.id,
      platform: "instagram",
      platformContentId: `ig-reel-${fixture.tag}`,
      contentType: "reel",
      title: null,
      caption: "Automating client onboarding\nwith n8n #automation",
    },
  });
  const igLeadInteraction = await db.interaction.create({
    data: {
      platform: "instagram",
      accountId: fixture.account.id,
      contentId: igContent.id,
      audienceMemberId: fixture.audienceMember.id,
      externalId: `ig-lead-${fixture.tag}`,
      text: "How much to build this for my agency?",
      interactionType: "comment",
      authorName: null,
      authorUsername: `agency_owner_${fixture.tag}`,
      publishedAt: new Date(),
    },
  });
  const igAttentionInteraction = await db.interaction.create({
    data: {
      platform: "instagram",
      accountId: fixture.account.id,
      contentId: igContent.id,
      audienceMemberId: fixture.audienceMember.id,
      externalId: `ig-attn-${fixture.tag}`,
      text: "Audio cuts out at 0:12",
      interactionType: "comment",
      authorName: null,
      authorUsername: `viewer_${fixture.tag}`,
      publishedAt: new Date(),
    },
  });

  await db.commentAnalysis.create({
    data: {
      interactionId: igAttentionInteraction.id,
      primaryCategory: "NEGATIVE_FEEDBACK",
      requiresHumanReview: true,
      confidence: 0.75,
      inputHash: `ig-attn-hash-${fixture.tag}`,
    },
  });

  const igLead = await db.lead.create({
    data: {
      interactionId: igLeadInteraction.id,
      contentId: igContent.id,
      platform: "instagram",
      intent: "SERVICE",
      stage: "high_intent",
      score: 91,
      scoreFactors: JSON.stringify(["Asked for agency pricing"]),
    },
  });

  try {
    const data = await getActionCenterData();
    const businessMatch = data.business.find((b) => b.id === igLead.id);
    assert.ok(businessMatch, "IG lead should appear in business list");
    assert.equal(businessMatch!.author, `@agency_owner_${fixture.tag}`);
    assert.equal(businessMatch!.contentTitle, "Automating client onboarding with n8n #automation");

    const attentionMatch = data.attention.find((a) => a.text === "Audio cuts out at 0:12");
    assert.ok(attentionMatch, "IG attention item should appear in attention list");
    assert.equal(attentionMatch!.author, `@viewer_${fixture.tag}`);
  } finally {
    await db.lead.delete({ where: { id: igLead.id } }).catch(() => {});
    await db.commentAnalysis.deleteMany({ where: { interactionId: igAttentionInteraction.id } });
    await db.interaction.deleteMany({ where: { id: { in: [igLeadInteraction.id, igAttentionInteraction.id] } } });
    await db.content.delete({ where: { id: igContent.id } }).catch(() => {});
    await fixture.cleanup();
  }
});
