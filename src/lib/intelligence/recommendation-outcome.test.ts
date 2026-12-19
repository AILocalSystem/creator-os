import { test } from "node:test";
import assert from "node:assert/strict";
import type { SourceRecommendationContext } from "@/lib/studio/schema";
import { evaluateRecommendationOutcome } from "./recommendation-outcome";

function makeSourceContext(
  overrides: Partial<SourceRecommendationContext> = {}
): SourceRecommendationContext {
  return {
    topic: "WhatsApp Webhook Deduplication",
    sourceDemandKeys: ["text:whatsapp"],
    evidence: [],
    mainTopic: "n8n Workflows",
    performanceEvidence: {
      hasVerifiedData: true,
      availability: "sufficient",
      matchedMainTopic: "n8n Workflows",
      matchedPostCount: 5,
      accountBaselinePosts: 8,
      medianViews: 1000,
      medianReach: 800,
      medianEngagementRateByReach: 5.0,
      medianSaveRateByReach: 2.0,
      usualMedianViews: 750,
      usualMedianSaveRateByReach: 1.5,
      outlierWarning: null,
      supportingPosts: [],
      summaryText: "Based on 5 verified n8n Workflows posts.",
    },
    businessEvidence: {
      matchedTopicEnquiries: 2,
      matchedTopicPostsWithEnquiries: 2,
      matchedTopicHighIntentEnquiries: 1,
      accountTotalEnquiries: 4,
      demandBusinessRelevance: 60,
      summaryText: "2 enquiries from earlier posts.",
    },
    experiment: {
      whatToChangeOrTest: "Open with the duplicate message error screen.",
      whatToObserve: "Save rate and enquiries over the first week.",
      suggestedVideoStyle: "talking_head_reel",
      supportingPostIds: ["post-1"],
      disclaimer: "Based on past posts — outcomes aren't guaranteed.",
    },
    ...overrides,
  };
}

test("evaluateRecommendationOutcome classifies improved, declined, similar, and experiment review without claiming causation", () => {
  const ctx = makeSourceContext();

  const improved = evaluateRecommendationOutcome({
    contentId: "c-1",
    actual: {
      views: 1300, // +30% vs 1000
      reach: 960, // +20% vs 800
      engagementRateByReach: 5.3, // +0.3 pp vs 5.0%
      saveRateByReach: 2.05, // +0.05 pp / +2.5% vs 2.0% -> similar
      attributedLeadCount: 2, // >= 1.0 avg -> improved
      snapshotStatus: "ok",
    },
    sourceContext: ctx,
  });

  assert.equal(improved.hasRecommendationContext, true);
  assert.equal(improved.improvedCount, 4);
  assert.equal(improved.similarCount, 1);
  assert.equal(improved.declinedCount, 0);
  assert.equal(improved.inconclusiveCount, 0);
  assert.equal(
    improved.metrics.find((m) => m.key === "views")?.verdict,
    "improved"
  );
  assert.equal(
    improved.metrics.find((m) => m.key === "views")?.deltaDisplay,
    "+30% vs baseline"
  );
  assert.equal(
    improved.metrics.find((m) => m.key === "reach")?.verdict,
    "improved"
  );
  assert.equal(
    improved.metrics.find((m) => m.key === "er")?.verdict,
    "improved"
  );
  assert.equal(
    improved.metrics.find((m) => m.key === "saveRate")?.verdict,
    "similar"
  );
  assert.equal(
    improved.metrics.find((m) => m.key === "enquiries")?.verdict,
    "improved"
  );
  assert.deepEqual(improved.experimentReview, {
    whatToChangeOrTest: "Open with the duplicate message error screen.",
    whatToObserve: "Save rate and enquiries over the first week.",
    disclaimer: "Based on past posts — outcomes aren't guaranteed.",
  });
  assert.equal(
    improved.causationNote,
    "Outcomes compare this post against earlier baseline numbers — they show what changed, not that the idea or experiment caused it."
  );

  const declined = evaluateRecommendationOutcome({
    contentId: "c-2",
    actual: {
      views: 700, // -30% vs 1000
      reach: 650, // -18.75% vs 800
      engagementRateByReach: 4.1, // -0.9 pp vs 5.0%
      saveRateByReach: 1.5, // -0.5 pp vs 2.0%
      attributedLeadCount: 0, // prior topic had enquiries
      snapshotStatus: "ok",
    },
    sourceContext: ctx,
  });

  assert.equal(declined.declinedCount, 5);
  assert.equal(declined.improvedCount, 0);
  assert.equal(
    declined.metrics.find((m) => m.key === "enquiries")?.verdict,
    "declined"
  );
});

test("evaluateRecommendationOutcome preserves nulls, zero baselines, and pending/error snapshots as inconclusive", () => {
  const ctxZeroBaseline = makeSourceContext({
    performanceEvidence: {
      hasVerifiedData: false,
      availability: "limited",
      matchedMainTopic: null,
      matchedPostCount: 0,
      accountBaselinePosts: 0,
      medianViews: 0,
      medianReach: 0,
      medianEngagementRateByReach: 0,
      medianSaveRateByReach: 0,
      usualMedianViews: 0,
      usualMedianSaveRateByReach: 0,
      outlierWarning: null,
      supportingPosts: [],
      summaryText: "No baseline yet.",
    },
    businessEvidence: {
      matchedTopicEnquiries: 0,
      matchedTopicPostsWithEnquiries: 0,
      matchedTopicHighIntentEnquiries: 0,
      accountTotalEnquiries: 0,
      demandBusinessRelevance: 0,
      summaryText: "No prior enquiries.",
    },
    experiment: null,
  });

  const zeroResult = evaluateRecommendationOutcome({
    contentId: "c-zero",
    actual: {
      views: 500,
      reach: 400,
      engagementRateByReach: 4.2,
      saveRateByReach: 1.8,
      attributedLeadCount: 0,
      snapshotStatus: "ok",
    },
    sourceContext: ctxZeroBaseline,
  });

  assert.equal(zeroResult.inconclusiveCount, 5);
  assert.equal(zeroResult.experimentReview, null);
  for (const m of zeroResult.metrics) {
    assert.equal(m.verdict, "inconclusive");
    assert.equal(m.deltaDisplay, null);
  }

  // Pending / error / permission_missing / unavailable / null snapshot forces inconclusive
  for (const snapshotStatus of [
    "pending_processing",
    "error",
    "permission_missing",
    "unavailable",
    null,
  ] as const) {
    const pendingRes = evaluateRecommendationOutcome({
      contentId: `c-${String(snapshotStatus)}`,
      actual: {
        views: 2500,
        reach: 2000,
        engagementRateByReach: 9.0,
        saveRateByReach: 4.0,
        attributedLeadCount: 3,
        snapshotStatus,
      },
      sourceContext: makeSourceContext(),
    });
    assert.equal(pendingRes.inconclusiveCount, 5);
    assert.ok(pendingRes.headline.includes("processing or unavailable"));
    for (const m of pendingRes.metrics) {
      assert.equal(m.verdict, "inconclusive");
    }
  }

  // Enquiries metric: uses perf.matchedPostCount denominator, marks exact match similar, non-zero drop declined
  const ctxEnquiryCheck = makeSourceContext({
    performanceEvidence: {
      ...makeSourceContext().performanceEvidence!,
      matchedPostCount: 5,
    },
    businessEvidence: {
      matchedTopicEnquiries: 5, // 5 / 5 = 1.0 avg per post
      matchedTopicPostsWithEnquiries: 2,
      matchedTopicHighIntentEnquiries: 1,
      accountTotalEnquiries: 5,
      demandBusinessRelevance: 60,
      summaryText: "5 enquiries across 5 posts.",
    },
  });
  const eqEnquiry = evaluateRecommendationOutcome({
    contentId: "c-eq-enq",
    actual: {
      views: 1000,
      reach: 800,
      engagementRateByReach: 5.0,
      saveRateByReach: 2.0,
      attributedLeadCount: 1, // matches 1.0 avg -> similar
      snapshotStatus: "ok",
    },
    sourceContext: ctxEnquiryCheck,
  });
  assert.equal(eqEnquiry.metrics.find((m) => m.key === "enquiries")?.verdict, "similar");
  assert.equal(
    eqEnquiry.metrics.find((m) => m.key === "enquiries")?.deltaDisplay,
    "Matches topic avg"
  );

  const ctxHigherEnquiryAvg = makeSourceContext({
    performanceEvidence: {
      ...makeSourceContext().performanceEvidence!,
      matchedPostCount: 5,
    },
    businessEvidence: {
      matchedTopicEnquiries: 10, // 10 / 5 = 2.0 avg per post
      matchedTopicPostsWithEnquiries: 3,
      matchedTopicHighIntentEnquiries: 2,
      accountTotalEnquiries: 10,
      demandBusinessRelevance: 60,
      summaryText: "10 enquiries across 5 posts.",
    },
  });
  const nonZeroDecline = evaluateRecommendationOutcome({
    contentId: "c-drop-enq",
    actual: {
      views: 1000,
      reach: 800,
      engagementRateByReach: 5.0,
      saveRateByReach: 2.0,
      attributedLeadCount: 1, // > 0 but < 2.0 avg -> declined
      snapshotStatus: "ok",
    },
    sourceContext: ctxHigherEnquiryAvg,
  });
  assert.equal(
    nonZeroDecline.metrics.find((m) => m.key === "enquiries")?.verdict,
    "declined"
  );
  assert.equal(
    nonZeroDecline.metrics.find((m) => m.key === "enquiries")?.deltaDisplay,
    "-1.0 vs topic avg"
  );

  // Missing actuals with null sourceContext falls back to currentPeerBaseline only for views when present
  const peerFallback = evaluateRecommendationOutcome({
    contentId: "c-fallback",
    actual: {
      views: 1200,
      reach: null,
      engagementRateByReach: null,
      saveRateByReach: null,
      attributedLeadCount: 1,
      snapshotStatus: "ok",
    },
    currentPeerBaseline: { medianViews: 1000 },
    sourceContext: null,
  });

  assert.equal(peerFallback.hasRecommendationContext, false);
  assert.equal(
    peerFallback.metrics.find((m) => m.key === "views")?.baselineSourceLabel,
    "Current peer median"
  );
  assert.equal(
    peerFallback.metrics.find((m) => m.key === "views")?.verdict,
    "improved"
  );
  assert.equal(
    peerFallback.metrics.find((m) => m.key === "reach")?.actualDisplay,
    "—"
  );
  assert.equal(
    peerFallback.metrics.find((m) => m.key === "reach")?.verdict,
    "inconclusive"
  );
  assert.equal(
    peerFallback.metrics.find((m) => m.key === "enquiries")?.verdict,
    "improved"
  );
});
