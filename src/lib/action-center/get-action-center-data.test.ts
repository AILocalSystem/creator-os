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

test("defensively excludes creator from community results even before recomputation runs", async () => {
  const fixture = await createFixture();
  const creatorMember = await db.audienceMember.create({
    data: {
      platform: "instagram",
      platformUserId: `alt-from-id-${fixture.tag}`,
      username: `@${fixture.account.username.toUpperCase()}`,
      interactionCount: 5,
    },
  });
  const genuineMember = await db.audienceMember.create({
    data: {
      platform: "instagram",
      platformUserId: `fan-id-${fixture.tag}`,
      username: `fan_${fixture.tag}`,
      interactionCount: 4,
    },
  });
  const creatorInt = await db.interaction.create({
    data: {
      platform: "instagram",
      accountId: fixture.account.id,
      contentId: fixture.content.id,
      audienceMemberId: creatorMember.id,
      externalId: `def-creator-${fixture.tag}`,
      authorExternalId: creatorMember.platformUserId,
      authorUsername: fixture.account.username,
      text: "Creator reply",
      interactionType: "comment",
      publishedAt: new Date(),
    },
  });
  const genuineInt = await db.interaction.create({
    data: {
      platform: "instagram",
      accountId: fixture.account.id,
      contentId: fixture.content.id,
      audienceMemberId: genuineMember.id,
      externalId: `def-fan-${fixture.tag}`,
      authorExternalId: genuineMember.platformUserId,
      authorUsername: genuineMember.username,
      text: "Fan comment",
      interactionType: "comment",
      publishedAt: new Date(),
    },
  });

  const staleCreatorCommunity = await db.communityMember.create({
    data: {
      audienceMemberId: creatorMember.id,
      state: "superfan",
      signals: JSON.stringify({ interactionCount: 5, postsEngaged: 3, weeksActive: 2 }),
    },
  });
  const genuineCommunity = await db.communityMember.create({
    data: {
      audienceMemberId: genuineMember.id,
      state: "returning_engager",
      signals: JSON.stringify({ interactionCount: 4, postsEngaged: 2, weeksActive: 2 }),
    },
  });

  try {
    const data = await getActionCenterData({ accountIds: [fixture.account.id] });
    assert.equal(
      data.community.some((c) => c.id === staleCreatorCommunity.id),
      false,
      "creator CommunityMember must be defensively excluded before recomputation"
    );
    assert.ok(
      data.community.some((c) => c.id === genuineCommunity.id),
      "genuine CommunityMember must remain visible"
    );
    assert.equal(data.counts.meaningfulCommunity, 1);
  } finally {
    await db.communityMember.deleteMany({
      where: { id: { in: [staleCreatorCommunity.id, genuineCommunity.id] } },
    });
    await db.interaction.deleteMany({ where: { id: { in: [creatorInt.id, genuineInt.id] } } });
    await db.audienceMember.deleteMany({ where: { id: { in: [creatorMember.id, genuineMember.id] } } });
    await fixture.cleanup();
  }
});

test("scopes Attention operational failures to SyncRun (ignoring historical SystemLog), respects lookback, and suppresses only matching account+bucket successes", async () => {
  const realFixture = await createFixture();
  const otherFixture = await createFixture();
  const now = new Date("2026-12-09T15:00:00.000Z");

  const historicalLog = await db.systemLog.create({
    data: {
      level: "error",
      category: "ai",
      message: `Stale mock failure ${realFixture.tag}`,
      metadata: JSON.stringify({ accountId: "deleted-or-mock-account" }),
      createdAt: new Date("2026-12-09T14:00:00.000Z"),
    },
  });

  // 1) Old SyncRun error outside 14-day lookback -> must NOT appear
  const expiredSyncError = await db.syncRun.create({
    data: {
      accountId: realFixture.account.id,
      syncType: "manual",
      status: "error",
      errorMessage: "Expired 15-day-old sync error",
      startedAt: new Date("2026-11-24T10:00:00.000Z"),
      finishedAt: new Date("2026-11-24T10:05:00.000Z"),
    },
  });

  // 2) Older manual sync error suppressed by later manual sync success on SAME account
  const suppressedSyncError = await db.syncRun.create({
    data: {
      accountId: realFixture.account.id,
      syncType: "manual",
      status: "error",
      errorMessage: "Transient sync timeout (suppressed)",
      startedAt: new Date("2026-12-07T10:00:00.000Z"),
      finishedAt: new Date("2026-12-07T10:02:00.000Z"),
    },
  });
  const resolvingSyncSuccess = await db.syncRun.create({
    data: {
      accountId: realFixture.account.id,
      syncType: "incremental",
      status: "success",
      objectsFetched: 12,
      startedAt: new Date("2026-12-07T11:00:00.000Z"),
      finishedAt: new Date("2026-12-07T11:01:00.000Z"),
    },
  });

  // 3) Unresolved analysis partial error AFTER any earlier analysis run, NOT suppressed by sync success!
  const unresolvedAnalysisPartial = await db.syncRun.create({
    data: {
      accountId: realFixture.account.id,
      syncType: "analysis",
      status: "partial",
      errorMessage: "Gemini quota/rate limit reached after 10 analyzed comments; 56 unanalyzed remaining.",
      startedAt: new Date("2026-12-08T09:00:00.000Z"),
      finishedAt: new Date("2026-12-08T09:04:00.000Z"),
    },
  });
  // Later sync success must NOT suppress the analysis partial failure
  const laterSyncSuccess = await db.syncRun.create({
    data: {
      accountId: realFixture.account.id,
      syncType: "manual",
      status: "success",
      objectsFetched: 5,
      startedAt: new Date("2026-12-09T08:00:00.000Z"),
      finishedAt: new Date("2026-12-09T08:01:00.000Z"),
    },
  });

  // 4) Unresolved sync error that happened AFTER laterSyncSuccess
  const unresolvedSyncError = await db.syncRun.create({
    data: {
      accountId: realFixture.account.id,
      syncType: "manual",
      status: "error",
      errorMessage: "Instagram access token has expired. Please reconnect Instagram.",
      startedAt: new Date("2026-12-09T12:00:00.000Z"),
      finishedAt: new Date("2026-12-09T12:00:05.000Z"),
    },
  });

  // 5) Unresolved error on ANOTHER account -> must NOT leak into realFixture's scoped attention
  const otherAccountError = await db.syncRun.create({
    data: {
      accountId: otherFixture.account.id,
      syncType: "analysis",
      status: "error",
      errorMessage: "Other account failure must stay isolated",
      startedAt: new Date("2026-12-09T13:00:00.000Z"),
      finishedAt: new Date("2026-12-09T13:01:00.000Z"),
    },
  });

  try {
    const data = await getActionCenterData({ accountIds: [realFixture.account.id], now });

    // SystemLog entry must NOT appear
    assert.equal(
      data.attention.some((a) => a.text.includes(`Stale mock failure ${realFixture.tag}`)),
      false,
      "SystemLog errors must not appear in Attention"
    );
    // Historical SystemLog must remain preserved in DB
    assert.ok(
      await db.systemLog.findUnique({ where: { id: historicalLog.id } }),
      "historical SystemLog row must not be deleted"
    );

    // Expired, suppressed, and other-account failures must NOT appear
    assert.equal(data.attention.some((a) => a.text.includes("Expired 15-day-old")), false);
    assert.equal(data.attention.some((a) => a.text.includes("suppressed")), false);
    assert.equal(data.attention.some((a) => a.text.includes("Other account failure")), false);

    // Unresolved analysis partial & unresolved sync error MUST appear with real reason & timestamp
    const analysisItem = data.attention.find((a) => a.text.includes("Gemini quota/rate limit"));
    assert.ok(analysisItem, "unresolved analysis partial SyncRun must appear");
    assert.equal(analysisItem!.kind, "analysis_failed");
    assert.equal(analysisItem!.reason, "AI analysis partial");
    assert.equal(analysisItem!.platform, "instagram");
    assert.equal(analysisItem!.timestamp, "2026-12-08T09:04:00.000Z");

    const syncItem = data.attention.find((a) => a.text.includes("token has expired"));
    assert.ok(syncItem, "unresolved sync error SyncRun must appear");
    assert.equal(syncItem!.kind, "sync_failed");
    assert.equal(syncItem!.reason, "Sync failed");
    assert.equal(syncItem!.timestamp, "2026-12-09T12:00:05.000Z");

    // Empty accountIds returns empty operational failures
    const emptyScope = await getActionCenterData({ accountIds: [], now });
    assert.equal(emptyScope.attention.length, 0);
  } finally {
    await db.syncRun.deleteMany({
      where: {
        id: {
          in: [
            expiredSyncError.id,
            suppressedSyncError.id,
            resolvingSyncSuccess.id,
            unresolvedAnalysisPartial.id,
            laterSyncSuccess.id,
            unresolvedSyncError.id,
            otherAccountError.id,
          ],
        },
      },
    });
    await db.systemLog.delete({ where: { id: historicalLog.id } }).catch(() => {});
    await realFixture.cleanup();
    await otherFixture.cleanup();
  }
});

test("supports leadFilter active/contacted/all and returns business enquiry counts", async () => {
  const fixture = await createFixture();
  const activeInteraction = await fixture.createInteraction("Need an AI agent for our team");
  const contactedInteraction = await fixture.createInteraction("Sent DM, interested in consulting");
  const dismissedInteraction = await fixture.createInteraction("Not actually a lead");

  const activeLead = await db.lead.create({
    data: {
      interactionId: activeInteraction.id,
      contentId: fixture.content.id,
      platform: "instagram",
      intent: "SERVICE",
      stage: "high_intent",
      status: "new",
      score: 90,
      scoreFactors: JSON.stringify(["Requested service"]),
    },
  });
  const contactedLead = await db.lead.create({
    data: {
      interactionId: contactedInteraction.id,
      contentId: fixture.content.id,
      platform: "instagram",
      intent: "CONSULTING",
      stage: "interest",
      status: "contacted",
      score: 80,
      scoreFactors: JSON.stringify(["Interested in consulting"]),
    },
  });
  const dismissedLead = await db.lead.create({
    data: {
      interactionId: dismissedInteraction.id,
      contentId: fixture.content.id,
      platform: "instagram",
      intent: "OTHER",
      stage: "discovery",
      status: "not_relevant",
      score: 30,
      scoreFactors: JSON.stringify(["Low intent"]),
    },
  });

  try {
    const defaultData = await getActionCenterData({ accountIds: [fixture.account.id] });
    assert.deepEqual(
      defaultData.business.map((b) => b.id),
      [activeLead.id],
      "default leadFilter should return only active enquiries needing reply"
    );
    assert.equal(defaultData.activeBusinessCount, 1);
    assert.equal(defaultData.contactedCount, 1);
    assert.equal(defaultData.allBusinessCount, 3);

    const contactedData = await getActionCenterData({
      accountIds: [fixture.account.id],
      leadFilter: "contacted",
    });
    assert.deepEqual(
      contactedData.business.map((b) => b.id),
      [contactedLead.id]
    );
    assert.equal(contactedData.contactedCount, 1);
    assert.equal(contactedData.allBusinessCount, 3);

    const allData = await getActionCenterData({
      accountIds: [fixture.account.id],
      leadFilter: "all",
    });
    assert.deepEqual(
      allData.business.map((b) => b.id),
      [activeLead.id, contactedLead.id, dismissedLead.id]
    );
    assert.equal(allData.activeBusinessCount, 1);
    assert.equal(allData.contactedCount, 1);
    assert.equal(allData.allBusinessCount, 3);
  } finally {
    await db.lead.deleteMany({
      where: { id: { in: [activeLead.id, contactedLead.id, dismissedLead.id] } },
    });
    await db.interaction.deleteMany({
      where: {
        id: { in: [activeInteraction.id, contactedInteraction.id, dismissedInteraction.id] },
      },
    });
    await fixture.cleanup();
  }
});
