import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { resolveDatabaseUrl } from "@/lib/env";
import { createFixture } from "@/test-utils/fixture";
import {
  dismissRecommendationAction,
  generateRecommendationsAction,
  markRecommendationReviewedAction,
  restoreRecommendationAction,
  saveRecommendationAsDraft,
} from "./actions";

function assertIsolatedTestDb() {
  const resolvedDb = resolveDatabaseUrl();
  if (path.basename(resolvedDb.replace(/^file:/, "")).toLowerCase() === "dev.db") {
    throw new Error(`Refusing to run test against dev.db (${resolvedDb}). Run tests via npm test.`);
  }
}

async function createSeededRecommendation(accountId: string, overrides?: {
  status?: string;
  savedMasterContentId?: string | null;
}) {
  const tag = randomUUID().slice(0, 8);
  const demandEvidence = [
    {
      demandLabel: "Webhook retries",
      supportingCommentCount: 5,
      uniqueAudienceCount: 4,
      representativeComments: [
        {
          interactionId: `int-${tag}`,
          authorUsername: "builder_anita",
          text: "How do I stop duplicate CRM leads when an n8n webhook times out?",
        },
      ],
    },
  ];

  const performanceEvidence = {
    hasVerifiedData: true,
    availability: "sufficient" as const,
    matchedMainTopic: "n8n Automation",
    matchedPostCount: 3,
    accountBaselinePosts: 6,
    medianViews: 4200,
    medianReach: 3100,
    medianEngagementRateByReach: 6.4,
    medianSaveRateByReach: 3.15,
    usualMedianViews: 2800,
    usualMedianSaveRateByReach: 1.9,
    outlierWarning: "One viral Reel accounts for a large share of views in this topic.",
    supportingPosts: [
      {
        id: `post-${tag}`,
        snippet: "Idempotent webhook queue walkthrough",
        views: 6800,
        saveRateByReach: 4.1,
        attributedLeadCount: 2,
      },
    ],
    summaryText: "3 verified past posts in n8n Automation reached a median of 4,200 views vs 2,800 usual.",
  };

  const businessEvidence = {
    matchedTopicEnquiries: 3,
    matchedTopicPostsWithEnquiries: 2,
    matchedTopicHighIntentEnquiries: 2,
    accountTotalEnquiries: 7,
    demandBusinessRelevance: 68,
    summaryText: "3 real enquiries (2 high-intent) came from comments on n8n Automation posts.",
  };

  const experiment = {
    whatToChangeOrTest: "Open with a side-by-side duplicate CRM error before explaining idempotency keys.",
    whatToObserve: "Watch save rate and webhook setup enquiries over the first 7 days.",
    suggestedVideoStyle: "demo_walkthrough",
    supportingPostIds: [`post-${tag}`],
    disclaimer: "Based on your audience demand and past verified posts — outcomes vary and aren't guaranteed.",
  };

  const row = await db.contentRecommendation.create({
    data: {
      accountId,
      batchId: `batch-${tag}`,
      status: overrides?.status ?? "active",
      savedMasterContentId: overrides?.savedMasterContentId ?? null,
      topic: "Idempotent n8n webhooks in 45 seconds",
      mainTopic: "n8n Automation",
      suggestedAngle: "Show the exact duplicate CRM failure, then fix it with an idempotency key.",
      suggestedHook: "One timed-out webhook can create 5 duplicate leads in your CRM.",
      suggestedVideoStyle: "demo_walkthrough",
      whyRelevant: "Combines 5 recurring audience comments with 3 verified n8n posts and 3 real enquiries.",
      evidenceBasis: "5 comments from 4 people asked about safe webhook retries.",
      whyAudienceWantsIt: "Creators want reliable automations without losing or duplicating leads.",
      underlyingProblem: "Blind retries trigger duplicate rows whenever an API times out.",
      demandStrength: 82,
      businessRelevance: 68,
      sourceDemandKeysJson: JSON.stringify(["text:webhook"]),
      demandEvidenceJson: JSON.stringify(demandEvidence),
      performanceEvidenceJson: JSON.stringify(performanceEvidence),
      businessEvidenceJson: JSON.stringify(businessEvidence),
      experimentJson: JSON.stringify(experiment),
      confidenceLevel: "moderate",
      limitationsNote: "One top post skews the average; compare medians across at least 3 posts.",
      signatureKey: `text:webhook|idempotent-n8n-webhooks-${tag}`,
      modelProvider: "gemini",
      modelName: "gemini-2.5-flash",
    },
  });

  return { row, demandEvidence, performanceEvidence, businessEvidence, experiment };
}

test("saveRecommendationAsDraft persists MasterContent with sourceContextJson, sourceKind recommendation, and backwards-compatible coreIdea", async () => {
  assertIsolatedTestDb();
  const fixture = await createFixture();

  const result = await saveRecommendationAsDraft({
    accountId: fixture.account.id,
    topic: "  n8n webhook retries without duplicates  ",
    suggestedHook: "Stop losing leads when a webhook times out.",
    suggestedAngle: "Walk through idempotency keys and dead-letter queues.",
    underlyingProblem: "Beginners retry failed webhooks blindly and create duplicate CRM entries.",
    whyAudienceWantsIt: "Multiple commenters asked how to handle API timeouts safely.",
    evidenceBasis: "4 comments across 2 reels asked about duplicate webhook runs.",
    demandStrength: 78,
    businessRelevance: 42,
    sourceDemandKeys: ["text:webhook"],
    evidence: [
      {
        demandLabel: "Webhook retries",
        supportingCommentCount: 4,
        uniqueAudienceCount: 4,
        representativeComments: [
          {
            interactionId: "i-1",
            authorUsername: "builder_ram",
            text: "How do I prevent duplicate CRM entries on webhook timeout?",
          },
        ],
      },
    ],
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;

  try {
    const saved = await db.masterContent.findUnique({ where: { id: result.id } });
    assert.ok(saved, "MasterContent draft should exist in test DB");
    assert.equal(saved!.accountId, fixture.account.id);
    assert.equal(saved!.title, "n8n webhook retries without duplicates");
    assert.equal(saved!.topic, "n8n webhook retries without duplicates");
    assert.equal(saved!.hook, "Stop losing leads when a webhook times out.");
    assert.equal(saved!.status, "idea");
    assert.equal(saved!.sourceKind, "recommendation");
    assert.equal(saved!.reviewStatus, "not_started");
    assert.ok(saved!.coreIdea?.includes("Angle: Walk through idempotency keys and dead-letter queues."));
    assert.ok(saved!.coreIdea?.includes("Evidence basis: 4 comments across 2 reels asked about duplicate webhook runs."));
    assert.ok(saved!.sourceContextJson, "sourceContextJson snapshot must be persisted");

    const parsedContext = JSON.parse(saved!.sourceContextJson!);
    assert.equal(parsedContext.demandStrength, 78);
    assert.equal(parsedContext.businessRelevance, 42);
    assert.deepEqual(parsedContext.sourceDemandKeys, ["text:webhook"]);
    assert.equal(parsedContext.evidence[0].representativeComments[0].authorUsername, "builder_ram");
  } finally {
    await db.masterContent.delete({ where: { id: result.id } }).catch(() => {});
    await fixture.cleanup();
  }
});

test("saveRecommendationAsDraft rejects empty topic or out-of-scope account without throwing", async () => {
  assertIsolatedTestDb();
  const realFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `mock-${tag}`,
      status: "connected",
    },
  });

  try {
    const emptyTopic = await saveRecommendationAsDraft({
      accountId: realFixture.account.id,
      topic: "   ",
      suggestedHook: "Unused hook",
    });

    assert.equal(emptyTopic.ok, false);
    if (!emptyTopic.ok) {
      assert.ok(emptyTopic.error.length > 0);
    }

    const wrongScope = await saveRecommendationAsDraft({
      accountId: demoAccount.id,
      topic: "Demo account should be rejected in real mode",
    });
    assert.equal(wrongScope.ok, false);
    if (!wrongScope.ok) {
      assert.ok(wrongScope.error.includes("workspace scope"));
    }
  } finally {
    await db.account.delete({ where: { id: demoAccount.id } }).catch(() => {});
    await realFixture.cleanup();
  }
});

test("saveRecommendationAsDraft with recommendationId carries all 3 signals, preserves experiment, marks saved, and is idempotent on double-save", async () => {
  assertIsolatedTestDb();
  const fixture = await createFixture();
  const { row, performanceEvidence, businessEvidence, experiment } =
    await createSeededRecommendation(fixture.account.id);

  let createdMasterContentId: string | null = null;
  try {
    const first = await saveRecommendationAsDraft({
      accountId: fixture.account.id,
      recommendationId: row.id,
      topic: row.topic,
      // Attempted client tampering must be ignored when recommendationId is given.
      experiment: {
        whatToChangeOrTest: "TAMPERED",
        whatToObserve: "TAMPERED",
        suggestedVideoStyle: "carousel",
        supportingPostIds: [],
        disclaimer: "TAMPERED",
      },
    });

    assert.equal(first.ok, true);
    if (!first.ok) return;
    createdMasterContentId = first.id;

    assert.ok(first.recommendation, "Updated persisted recommendation should be returned");
    assert.equal(first.recommendation!.status, "saved");
    assert.equal(first.recommendation!.savedMasterContentId, first.id);
    assert.ok(first.recommendation!.savedAt);
    assert.ok(first.recommendation!.reviewedAt);

    const master = await db.masterContent.findUnique({ where: { id: first.id } });
    assert.ok(master, "MasterContent should exist");
    assert.equal(master!.accountId, fixture.account.id);
    assert.equal(master!.contentPillar, "n8n Automation");
    // "demo_walkthrough" is an EditorialFormat outside PLANNER_CONTENT_FORMATS,
    // so MasterContent.format stays at Studio's default while sourceContextJson
    // preserves the suggestedVideoStyle verbatim.
    assert.equal(master!.format, "talking_head_reel");
    assert.ok(master!.sourceContextJson, "sourceContextJson should exist");

    const ctx = JSON.parse(master!.sourceContextJson!);
    assert.equal(ctx.recommendationId, row.id);
    assert.equal(ctx.mainTopic, "n8n Automation");
    assert.equal(ctx.suggestedVideoStyle, "demo_walkthrough");
    assert.equal(ctx.whyRelevant, row.whyRelevant);
    assert.equal(ctx.confidenceLevel, "moderate");
    assert.equal(ctx.limitationsNote, row.limitationsNote);
    assert.equal(ctx.demandStrength, 82);
    assert.equal(ctx.businessRelevance, 68);
    assert.deepEqual(ctx.sourceDemandKeys, ["text:webhook"]);
    assert.deepEqual(ctx.performanceEvidence, performanceEvidence);
    assert.deepEqual(ctx.businessEvidence, businessEvidence);
    assert.deepEqual(ctx.experiment, experiment);

    // Double-save idempotency check
    const second = await saveRecommendationAsDraft({
      accountId: fixture.account.id,
      recommendationId: row.id,
      topic: row.topic,
    });
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.id, first.id);

    const draftCount = await db.masterContent.count({
      where: { accountId: fixture.account.id, sourceKind: "recommendation" },
    });
    assert.equal(draftCount, 1, "Double-save must not create duplicate MasterContent drafts");

    const persistedAfter = await db.contentRecommendation.findUnique({ where: { id: row.id } });
    assert.equal(persistedAfter?.status, "saved");
    assert.equal(persistedAfter?.savedMasterContentId, first.id);
  } finally {
    if (createdMasterContentId) {
      await db.masterContent.delete({ where: { id: createdMasterContentId } }).catch(() => {});
    }
    await db.contentRecommendation.delete({ where: { id: row.id } }).catch(() => {});
    await fixture.cleanup();
  }
});

test("lifecycle actions persist reviewed/dismissed/restored states and reject cross-account or demo-mode access", async () => {
  assertIsolatedTestDb();
  const realFixture = await createFixture();
  const otherRealFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `mock-${tag}`,
      status: "connected",
    },
  });

  const { row: realRec } = await createSeededRecommendation(realFixture.account.id);
  const { row: demoRec } = await createSeededRecommendation(demoAccount.id);

  let savedDraftId: string | null = null;
  try {
    // 1. Mark reviewed
    const reviewed = await markRecommendationReviewedAction({
      accountId: realFixture.account.id,
      recommendationId: realRec.id,
    });
    assert.equal(reviewed.ok, true);
    if (!reviewed.ok) return;
    assert.ok(reviewed.recommendation.reviewedAt);

    // 2. Dismiss
    const dismissed = await dismissRecommendationAction({
      accountId: realFixture.account.id,
      recommendationId: realRec.id,
    });
    assert.equal(dismissed.ok, true);
    if (!dismissed.ok) return;
    assert.equal(dismissed.recommendation.status, "dismissed");
    assert.ok(dismissed.recommendation.dismissedAt);

    // 3. Restore returns to active when unsaved
    const restoredActive = await restoreRecommendationAction({
      accountId: realFixture.account.id,
      recommendationId: realRec.id,
    });
    assert.equal(restoredActive.ok, true);
    if (!restoredActive.ok) return;
    assert.equal(restoredActive.recommendation.status, "active");
    assert.equal(restoredActive.recommendation.dismissedAt, null);

    // 4. Save -> Dismiss -> Restore returns to saved
    const saved = await saveRecommendationAsDraft({
      accountId: realFixture.account.id,
      recommendationId: realRec.id,
      topic: realRec.topic,
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    savedDraftId = saved.id;

    const dismissedSaved = await dismissRecommendationAction({
      accountId: realFixture.account.id,
      recommendationId: realRec.id,
    });
    assert.equal(dismissedSaved.ok, true);
    if (!dismissedSaved.ok) return;
    assert.equal(dismissedSaved.recommendation.status, "dismissed");

    const restoredSaved = await restoreRecommendationAction({
      accountId: realFixture.account.id,
      recommendationId: realRec.id,
    });
    assert.equal(restoredSaved.ok, true);
    if (!restoredSaved.ok) return;
    assert.equal(restoredSaved.recommendation.status, "saved");
    assert.equal(restoredSaved.recommendation.savedMasterContentId, savedDraftId);

    // 5. Cross-account real-to-real rejection
    const crossReview = await markRecommendationReviewedAction({
      accountId: otherRealFixture.account.id,
      recommendationId: realRec.id,
    });
    assert.equal(crossReview.ok, false);

    const crossDismiss = await dismissRecommendationAction({
      accountId: otherRealFixture.account.id,
      recommendationId: realRec.id,
    });
    assert.equal(crossDismiss.ok, false);

    const crossRestore = await restoreRecommendationAction({
      accountId: otherRealFixture.account.id,
      recommendationId: realRec.id,
    });
    assert.equal(crossRestore.ok, false);

    const crossSave = await saveRecommendationAsDraft({
      accountId: otherRealFixture.account.id,
      recommendationId: realRec.id,
      topic: realRec.topic,
    });
    assert.equal(crossSave.ok, false);

    // 6. Demo-vs-Real scope rejection in real mode
    const demoReview = await markRecommendationReviewedAction({
      accountId: demoAccount.id,
      recommendationId: demoRec.id,
    });
    assert.equal(demoReview.ok, false);

    const demoDismiss = await dismissRecommendationAction({
      accountId: demoAccount.id,
      recommendationId: demoRec.id,
    });
    assert.equal(demoDismiss.ok, false);

    const demoRestore = await restoreRecommendationAction({
      accountId: demoAccount.id,
      recommendationId: demoRec.id,
    });
    assert.equal(demoRestore.ok, false);

    const demoSave = await saveRecommendationAsDraft({
      accountId: demoAccount.id,
      recommendationId: demoRec.id,
      topic: demoRec.topic,
    });
    assert.equal(demoSave.ok, false);

    const unchangedDemoRec = await db.contentRecommendation.findUnique({
      where: { id: demoRec.id },
    });
    assert.equal(unchangedDemoRec?.status, "active");
    assert.equal(unchangedDemoRec?.reviewedAt, null);
  } finally {
    if (savedDraftId) {
      await db.masterContent.delete({ where: { id: savedDraftId } }).catch(() => {});
    }
    await db.contentRecommendation.delete({ where: { id: realRec.id } }).catch(() => {});
    await db.contentRecommendation.delete({ where: { id: demoRec.id } }).catch(() => {});
    await db.account.delete({ where: { id: demoAccount.id } }).catch(() => {});
    await otherRealFixture.cleanup();
    await realFixture.cleanup();
  }
});

test("generateRecommendationsAction rejects out-of-scope accountId without calling AI", async () => {
  assertIsolatedTestDb();
  const realFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `mock-${tag}`,
      status: "connected",
    },
  });

  try {
    const emptyRes = await generateRecommendationsAction("   ");
    assert.deepEqual(emptyRes.recommendations, []);
    assert.equal(emptyRes.skippedReason, "insufficient_demand_signal");

    const demoRes = await generateRecommendationsAction(demoAccount.id);
    assert.deepEqual(demoRes.recommendations, []);
    assert.equal(demoRes.skippedReason, "insufficient_demand_signal");
  } finally {
    await db.account.delete({ where: { id: demoAccount.id } }).catch(() => {});
    await realFixture.cleanup();
  }
});
