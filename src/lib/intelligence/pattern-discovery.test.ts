import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import {
  getPerformanceIntelligenceData,
  type AccountFormatBaseline,
  type PerformanceIntelligenceData,
  type PostPerformanceIntelligence,
} from "./performance-intelligence";
import type { MetricPeerComparison } from "./performance-metrics";
import {
  buildPatternExperiments,
  discoverContentPatterns,
} from "./pattern-discovery";

const NOW = new Date("2026-12-18T12:00:00.000Z");

const EMPTY_COMPARISON: MetricPeerComparison = {
  actual: null,
  baselineMedian: null,
  absoluteDiff: null,
  pctDiff: null,
  sampleCount: 0,
  confidenceTier: "insufficient",
  direction: "unavailable",
  status: null,
  limitations: [],
};

interface SyntheticPostOverrides {
  id: string;
  accountId?: string;
  accountUsername?: string;
  canonicalFormat?: "REEL" | "CAROUSEL" | "POST" | "STORY" | "OTHER";
  canonicalFormatLabel?: string;
  title?: string | null;
  caption?: string | null;
  publishedAt?: string | null;
  verified?: boolean;
  source?:
    | "master_synced"
    | "manual"
    | "staged_ai"
    | "unverified_ai"
    | "unclassified";
  pillar?: string | null;
  format?: string | null;
  language?: string | null;
  hookPattern?: string | null;
  ctaType?: string | null;
  hookText?: string | null;
  ctaText?: string | null;
  durationSec?: number | null;
  views?: number | null;
  reach?: number | null;
  engagementRateByReach?: number | null;
  saveRateByReach?: number | null;
  shareRateByReach?: number | null;
  avgWatchTimeMs?: number | null;
  attributedLeadCount?: number;
  highIntentLeadCount?: number;
}

function makePost(o: SyntheticPostOverrides): PostPerformanceIntelligence {
  const canonicalFormat = o.canonicalFormat ?? "REEL";
  const canonicalFormatLabel =
    o.canonicalFormatLabel ??
    (canonicalFormat === "REEL"
      ? "Reel"
      : canonicalFormat === "CAROUSEL"
        ? "Carousel"
        : "Post / Image");
  const leadCount = o.attributedLeadCount ?? 0;
  const highIntent = o.highIntentLeadCount ?? 0;
  const verified = o.verified ?? true;

  return {
    id: o.id,
    accountId: o.accountId ?? "acc-1",
    accountUsername: o.accountUsername ?? "creator_one",
    platform: "instagram",
    platformContentId: `ig-${o.id}`,
    contentType: canonicalFormat.toLowerCase(),
    mediaProductType: canonicalFormat === "REEL" ? "REELS" : "FEED",
    canonicalFormat,
    canonicalFormatLabel,
    title: o.title ?? `Title ${o.id}`,
    caption: o.caption ?? `Caption for ${o.id}`,
    url: `https://instagram.com/p/${o.id}`,
    thumbnailUrl: null,
    publishedAt: o.publishedAt ?? "2026-12-10T10:00:00.000Z",
    isStandalone: true,
    masterContentId: null,
    masterContentTitle: null,
    snapshotStatus: "ok",
    snapshotCapturedAt: "2026-12-17T10:00:00.000Z",
    snapshotErrorMessage: null,
    metricStatus: {},
    ageInfo: {
      publishedAt: o.publishedAt ?? "2026-12-10T10:00:00.000Z",
      snapshotCapturedAt: "2026-12-17T10:00:00.000Z",
      referenceCapturedAt: "2026-12-17T10:00:00.000Z",
      usedNowFallback: false,
      postAgeAtCaptureDays: 7,
      postAgeCurrentDays: 8,
      ageBucket: "establishing_7_30d",
    },
    classification: {
      verified,
      source: o.source ?? (verified ? "manual" : "staged_ai"),
      verifiedPillar: verified ? (o.pillar ?? null) : null,
      verifiedFormat: verified ? (o.format ?? null) : null,
      verifiedLanguage: verified ? (o.language ?? null) : null,
      verifiedTone: null,
      verifiedHookPattern: verified ? (o.hookPattern ?? null) : null,
      verifiedCtaType: verified ? (o.ctaType ?? null) : null,
      hookText: verified ? (o.hookText ?? `Hook for ${o.id}`) : null,
      ctaText: verified ? (o.ctaText ?? null) : null,
      durationSec: o.durationSec ?? null,
      hasStagedAiSuggestion: o.source === "staged_ai",
      aiConfidence: null,
    },
    discovery: {
      views: o.views === undefined ? null : o.views,
      reach: o.reach === undefined ? null : o.reach,
      viewsPerReachedAccount: null,
      viewsComparison: EMPTY_COMPARISON,
      reachComparison: EMPTY_COMPARISON,
      viewsPerReachedAccountComparison: EMPTY_COMPARISON,
      ageMatchedViews: EMPTY_COMPARISON,
      ageMatchedReach: EMPTY_COMPARISON,
      ageMatchedSampleCount: 0,
      ageMatchedAvailable: false,
      ageLimitationNote: null,
    },
    engagement: {
      likes: null,
      comments: null,
      totalInteractions: null,
      totalInteractionsSource: null,
      engagementRateByReach:
        o.engagementRateByReach === undefined ? null : o.engagementRateByReach,
      commentRateByReach: null,
      engagementRateByReachComparison: EMPTY_COMPARISON,
      totalInteractionsComparison: EMPTY_COMPARISON,
      likesComparison: EMPTY_COMPARISON,
      commentsComparison: EMPTY_COMPARISON,
      commentRateByReachComparison: EMPTY_COMPARISON,
    },
    resonance: {
      saves: null,
      shares: null,
      saveRateByReach: o.saveRateByReach === undefined ? null : o.saveRateByReach,
      shareRateByReach:
        o.shareRateByReach === undefined ? null : o.shareRateByReach,
      avgWatchTimeMs: o.avgWatchTimeMs === undefined ? null : o.avgWatchTimeMs,
      totalWatchTimeMs: null,
      watchTimeSupported: canonicalFormat === "REEL",
      completionRateSupported: false,
      saveRateByReachComparison: EMPTY_COMPARISON,
      shareRateByReachComparison: EMPTY_COMPARISON,
      savesComparison: EMPTY_COMPARISON,
      sharesComparison: EMPTY_COMPARISON,
      avgWatchTimeMsComparison: EMPTY_COMPARISON,
    },
    business: {
      attributedLeadCount: leadCount,
      highIntentLeadCount: highIntent,
      avgLeadScore: leadCount > 0 ? 75 : null,
      maxLeadScore: leadCount > 0 ? 85 : null,
      leadStatusDistribution: [],
      leadIntentDistribution: [],
      leads: [],
      leadCountComparison: EMPTY_COMPARISON,
    },
    limitations: [],
  };
}

function makeReelBaseline(
  accountId: string,
  values: {
    totalPosts?: number;
    views?: number | null;
    reach?: number | null;
    engagementRateByReach?: number | null;
    saveRateByReach?: number | null;
    shareRateByReach?: number | null;
    avgWatchTimeMs?: number | null;
  }
): AccountFormatBaseline {
  const sampleCount = values.totalPosts ?? 6;
  const entry = (median: number | null) => ({
    median,
    sampleCount: median !== null ? sampleCount : 0,
    confidenceTier:
      sampleCount >= 10
        ? ("strong" as const)
        : sampleCount >= 5
          ? ("moderate" as const)
          : sampleCount >= 3
            ? ("low" as const)
            : ("insufficient" as const),
  });
  return {
    accountId,
    accountUsername: "creator_one",
    canonicalFormat: "REEL",
    canonicalFormatLabel: "Reel",
    totalPosts: sampleCount,
    metrics: {
      views: entry(values.views ?? null),
      reach: entry(values.reach ?? null),
      viewsPerReachedAccount: entry(null),
      engagementRateByReach: entry(values.engagementRateByReach ?? null),
      saveRateByReach: entry(values.saveRateByReach ?? null),
      shareRateByReach: entry(values.shareRateByReach ?? null),
      totalInteractions: entry(null),
      avgWatchTimeMs: entry(values.avgWatchTimeMs ?? null),
      attributedLeadCount: entry(null),
    },
  };
}

function makeIntelData(
  posts: PostPerformanceIntelligence[],
  baselines: AccountFormatBaseline[] = []
): PerformanceIntelligenceData {
  const activeAccountIds = [...new Set(posts.map((p) => p.accountId))];
  return {
    range: "all",
    activeAccountIds,
    posts,
    dimensionSummaries: {
      discovery: {
        postCount: posts.length,
        viewsCoverage: { withData: 0, total: posts.length },
        reachCoverage: { withData: 0, total: posts.length },
        totalViews: null,
        medianViews: null,
        avgViews: null,
        medianReach: null,
        avgReach: null,
        medianViewsPerReachedAccount: null,
        confidenceTier: "insufficient",
        disclosure: "",
      },
      engagement: {
        postCount: posts.length,
        coverage: { withData: 0, total: posts.length },
        totalInteractions: null,
        medianTotalInteractions: null,
        medianEngagementRateByReach: null,
        avgEngagementRateByReach: null,
        medianCommentRateByReach: null,
        totalLikes: null,
        totalComments: null,
        confidenceTier: "insufficient",
        disclosure: "",
      },
      resonance: {
        postCount: posts.length,
        coverage: {
          withSaveRate: 0,
          withShareRate: 0,
          withWatchTime: 0,
          total: posts.length,
        },
        totalSaves: null,
        totalShares: null,
        medianSaveRateByReach: null,
        medianShareRateByReach: null,
        avgSaveRateByReach: null,
        avgShareRateByReach: null,
        medianAvgWatchTimeMs: null,
        confidenceTier: "insufficient",
        disclosure: "",
      },
      business: {
        postCount: posts.length,
        postsWithAttributedLeads: 0,
        totalAttributedLeads: 0,
        highIntentLeadCount: 0,
        avgLeadScore: null,
        maxLeadScore: null,
        leadStatusDistribution: [],
        leadIntentDistribution: [],
        disclosure: "",
      },
    },
    classificationCoverage: {
      totalPosts: posts.length,
      verifiedCount: posts.filter((p) => p.classification.verified).length,
      masterSyncedCount: 0,
      manualVerifiedCount: posts.filter((p) => p.classification.verified).length,
      unverifiedCount: posts.filter((p) => !p.classification.verified).length,
      stagedAiCount: posts.filter((p) => p.classification.source === "staged_ai")
        .length,
      unverifiedAiCount: posts.filter(
        (p) => p.classification.source === "unverified_ai"
      ).length,
      unclassifiedCount: posts.filter(
        (p) => p.classification.source === "unclassified"
      ).length,
      verifiedPct: null,
    },
    verifiedFilterOptions: { pillars: [], editorialFormats: [], languages: [] },
    accountPeerBaselines: baselines,
    accountSnapshotSeparation: {
      accountDailySnapshotCount: 0,
      accountPeriodSnapshotCount: 0,
      combinedWithMediaMetrics: false,
      note: "",
    },
    globalLimitations: [],
  };
}

// ---------------------------------------------------------------------------
// 1. Exact grouping & medians across topic, openingStyle, viewerAction
// ---------------------------------------------------------------------------
test("groups verified posts by topic, openingStyle, and viewerAction with exact medians and vsUsual deltas", () => {
  const posts = [
    makePost({
      id: "p1",
      pillar: "AI Workflows",
      hookPattern: "problem_callout",
      ctaType: "keyword_comment",
      views: 1000,
      reach: 800,
      engagementRateByReach: 4.0,
      saveRateByReach: 2.0,
      shareRateByReach: 1.0,
      avgWatchTimeMs: 8000,
      attributedLeadCount: 1,
      highIntentLeadCount: 1,
    }),
    makePost({
      id: "p2",
      pillar: "AI Workflows",
      hookPattern: "problem_callout",
      ctaType: "keyword_comment",
      views: 3000,
      reach: 2400,
      engagementRateByReach: 6.0,
      saveRateByReach: 4.0,
      shareRateByReach: 2.0,
      avgWatchTimeMs: 12000,
      attributedLeadCount: 2,
      highIntentLeadCount: 1,
    }),
    makePost({
      id: "p3",
      pillar: "AI Workflows",
      hookPattern: "direct_howto",
      ctaType: "keyword_comment",
      views: 5000,
      reach: 4000,
      engagementRateByReach: 8.0,
      saveRateByReach: 6.0,
      shareRateByReach: 3.0,
      avgWatchTimeMs: 16000,
      attributedLeadCount: 0,
      highIntentLeadCount: 0,
    }),
    makePost({
      id: "p4",
      pillar: "Founder Lessons",
      hookPattern: "problem_callout",
      ctaType: "save_share",
      views: 1500,
      reach: 1200,
      engagementRateByReach: 3.0,
      saveRateByReach: 1.5,
      shareRateByReach: 0.5,
      avgWatchTimeMs: 7000,
    }),
    makePost({
      id: "p5",
      pillar: "Founder Lessons",
      hookPattern: "direct_howto",
      ctaType: "save_share",
      views: 1700,
      reach: 1300,
      engagementRateByReach: 3.5,
      saveRateByReach: 1.8,
      shareRateByReach: 0.7,
      avgWatchTimeMs: 7500,
    }),
    makePost({
      id: "p6",
      pillar: "Founder Lessons",
      hookPattern: "statement",
      ctaType: "save_share",
      views: 1600,
      reach: 1250,
      engagementRateByReach: 3.2,
      saveRateByReach: 1.6,
      shareRateByReach: 0.6,
      avgWatchTimeMs: 7200,
    }),
  ];

  const baseline = makeReelBaseline("acc-1", {
    totalPosts: 6,
    views: 2000,
    reach: 1600,
    engagementRateByReach: 4.0,
    saveRateByReach: 2.0,
    shareRateByReach: 1.0,
    avgWatchTimeMs: 10000,
  });

  const result = discoverContentPatterns(makeIntelData(posts, [baseline]));
  assert.equal(result.summary.baseline.source, "account_reel_baseline");
  assert.equal(result.summary.verifiedPostCount, 6);
  assert.equal(result.summary.unverifiedPostCount, 0);
  assert.equal(result.summary.isMultiAccountScope, false);
  assert.equal(
    result.causationDisclosure,
    "These patterns show what lined up with higher views, saves, or enquiries in your past posts — they don't guarantee the topic or opening caused them."
  );

  const aiGroup = result.groups.topic.groups.find(
    (g) => g.key === "AI Workflows"
  );
  assert.ok(aiGroup);
  assert.equal(aiGroup.reelCount, 3);
  assert.equal(aiGroup.isWinnerEligible, true);
  assert.equal(aiGroup.evidenceStrength, "early");
  assert.equal(aiGroup.evidenceLabel, "Early pattern (3 Reels)");
  assert.equal(aiGroup.metrics.medianViews, 3000);
  assert.equal(aiGroup.metrics.avgViews, 3000);
  assert.equal(aiGroup.metrics.medianReach, 2400);
  assert.equal(aiGroup.metrics.medianEngagementRateByReach, 6.0);
  assert.equal(aiGroup.metrics.medianSaveRateByReach, 4.0);
  assert.equal(aiGroup.metrics.medianShareRateByReach, 2.0);
  assert.equal(aiGroup.metrics.medianAvgWatchTimeMs, 12000);
  assert.equal(aiGroup.metrics.totalEnquiries, 3);
  assert.equal(aiGroup.metrics.postsWithEnquiries, 2);
  assert.equal(aiGroup.metrics.highIntentEnquiries, 2);
  assert.equal(aiGroup.vsUsual.viewsDeltaPct, 50);
  assert.equal(aiGroup.vsUsual.reachDeltaPct, 50);
  assert.equal(aiGroup.vsUsual.engagementRateDeltaPp, 2.0);
  assert.equal(aiGroup.vsUsual.saveRateDeltaPp, 2.0);
  assert.equal(aiGroup.vsUsual.shareRateDeltaPp, 1.0);
  assert.equal(aiGroup.vsUsual.watchTimeDeltaMs, 2000);

  // Supporting posts sorted by views desc
  assert.deepEqual(
    aiGroup.supportingPosts.map((p) => p.id),
    ["p3", "p2", "p1"]
  );

  const problemOpening = result.groups.openingStyle.groups.find(
    (g) => g.key === "problem_callout"
  );
  assert.ok(problemOpening);
  assert.equal(problemOpening.label, "Problem Callout");
  assert.equal(problemOpening.reelCount, 3);
  assert.equal(problemOpening.metrics.medianViews, 1500);

  const keywordCta = result.groups.viewerAction.groups.find(
    (g) => g.key === "keyword_comment"
  );
  assert.ok(keywordCta);
  assert.equal(keywordCta.label, "Keyword Comment Prompt");
  assert.equal(keywordCta.metrics.totalEnquiries, 3);

  // Founder Lessons trailed on views (-20% <= -15%) and engagement (-0.8 pp) and save rate (-0.4 pp)
  assert.ok(
    result.whatCouldBeImproved.some(
      (n) => n.category === "underperforming" && n.groupKey === "Founder Lessons"
    )
  );
  // Underperforming groups must never appear inside "What's working?"
  assert.equal(
    result.whatsWorking.some((n) => n.groupKey === "Founder Lessons"),
    false
  );
  assert.equal(
    result.whatsWorking.some((n) => n.groupKey === "save_share"),
    false
  );
});

// ---------------------------------------------------------------------------
// 2. Optional classifications: included when verified, unknownCount when null
// ---------------------------------------------------------------------------
test("optional dimensions include verified values with exact length boundaries and count nulls in unknownCount", () => {
  const posts = [
    makePost({
      id: "l1",
      pillar: "Tech",
      format: "demo_walkthrough",
      language: "hinglish",
      durationSec: 29,
      views: 1000,
    }),
    makePost({
      id: "l2",
      pillar: "Tech",
      format: "talking_head_reel",
      language: "english",
      durationSec: 30,
      views: 2000,
    }),
    makePost({
      id: "l3",
      pillar: "Tech",
      format: null,
      language: null,
      durationSec: 44,
      views: 3000,
    }),
    makePost({
      id: "l4",
      pillar: "Tech",
      format: null,
      language: null,
      durationSec: 45,
      views: 4000,
    }),
    makePost({
      id: "l5",
      pillar: "Tech",
      format: null,
      language: null,
      durationSec: 60,
      views: 5000,
    }),
    makePost({
      id: "l6",
      pillar: "Tech",
      format: null,
      language: null,
      durationSec: 61,
      views: 6000,
    }),
    makePost({
      id: "l7",
      pillar: "Tech",
      format: null,
      language: null,
      durationSec: null,
      views: 7000,
    }),
    makePost({
      id: "l8",
      pillar: "Tech",
      format: null,
      language: null,
      durationSec: 0,
      views: 8000,
    }),
  ];

  const result = discoverContentPatterns(makeIntelData(posts));

  assert.equal(result.groups.videoStyle.classifiedCount, 2);
  assert.equal(result.groups.videoStyle.unknownCount, 6);
  assert.equal(
    result.groups.videoStyle.groups.find((g) => g.key === "demo_walkthrough")
      ?.label,
    "Demo / Screen Walkthrough"
  );

  assert.equal(result.groups.spokenLanguage.classifiedCount, 2);
  assert.equal(result.groups.spokenLanguage.unknownCount, 6);
  assert.equal(
    result.groups.spokenLanguage.groups.find((g) => g.key === "hinglish")?.label,
    "Hinglish (Conversational)"
  );

  assert.equal(result.groups.contentLength.classifiedCount, 6);
  assert.equal(result.groups.contentLength.unknownCount, 2); // null and 0 excluded
  assert.equal(
    result.groups.contentLength.groups.find((g) => g.key === "under_30s")
      ?.reelCount,
    1
  );
  assert.equal(
    result.groups.contentLength.groups.find((g) => g.key === "30_to_45s")
      ?.reelCount,
    2
  );
  assert.equal(
    result.groups.contentLength.groups.find((g) => g.key === "45_to_60s")
      ?.reelCount,
    2
  );
  assert.equal(
    result.groups.contentLength.groups.find((g) => g.key === "over_60s")
      ?.reelCount,
    1
  );

  // Gap note should plainly surface missing optional coverage without guessing
  const gapNote = result.whatCouldBeImproved.find((n) => n.category === "data_gap");
  assert.ok(gapNote);
  assert.ok(gapNote.detail.includes("hidden rather than guessed"));
});

// ---------------------------------------------------------------------------
// 3. Verified-only filtering & missing metric null preservation
// ---------------------------------------------------------------------------
test("excludes staged AI, unverified AI, and unclassified posts and preserves null metrics", () => {
  const posts = [
    makePost({
      id: "v1",
      pillar: "Verified Pillar",
      hookPattern: "question",
      ctaType: "dm_inquiry",
      views: 2000,
      reach: 1500,
      saveRateByReach: null,
      avgWatchTimeMs: null,
      engagementRateByReach: null,
      shareRateByReach: null,
    }),
    makePost({
      id: "v2",
      pillar: "Verified Pillar",
      hookPattern: "question",
      ctaType: "dm_inquiry",
      views: 4000,
      reach: 3000,
      saveRateByReach: null,
      avgWatchTimeMs: null,
      engagementRateByReach: null,
      shareRateByReach: null,
    }),
    makePost({
      id: "v3",
      pillar: "Verified Pillar",
      hookPattern: "question",
      ctaType: "dm_inquiry",
      views: null,
      reach: null,
      saveRateByReach: null,
      avgWatchTimeMs: null,
      engagementRateByReach: null,
      shareRateByReach: null,
    }),
    makePost({
      id: "u1",
      verified: false,
      source: "staged_ai",
      pillar: "Fake Staged Pillar",
      views: 999999,
      attributedLeadCount: 50,
    }),
    makePost({
      id: "u2",
      verified: false,
      source: "unverified_ai",
      pillar: "Fake Unverified Pillar",
      views: 888888,
    }),
    makePost({
      id: "u3",
      verified: false,
      source: "unclassified",
      views: 777777,
    }),
  ];

  const result = discoverContentPatterns(makeIntelData(posts));
  assert.equal(result.summary.totalPostsInScope, 6);
  assert.equal(result.summary.verifiedPostCount, 3);
  assert.equal(result.summary.unverifiedPostCount, 3);
  assert.equal(result.summary.totalEnquiriesAcrossVerified, 0);

  // Only Verified Pillar exists
  assert.deepEqual(
    result.groups.topic.groups.map((g) => g.key),
    ["Verified Pillar"]
  );
  const grp = result.groups.topic.groups[0];
  assert.equal(grp.metrics.medianViews, 3000); // null excluded, not coerced to 0
  assert.equal(grp.metrics.avgViews, 3000);
  assert.equal(grp.metrics.medianSaveRateByReach, null);
  assert.equal(grp.metrics.medianShareRateByReach, null);
  assert.equal(grp.metrics.medianEngagementRateByReach, null);
  assert.equal(grp.metrics.medianAvgWatchTimeMs, null);
  assert.equal(grp.supportingPosts[2].id, "v3"); // null views sorted last
});

// ---------------------------------------------------------------------------
// 4. Sample-size thresholds (n < 3, 3-4, 5-9, >= 10) & posts vs Reels unit
// ---------------------------------------------------------------------------
test("enforces sample-size guardrails across <3, 3-4, 5-9, and >=10 tiers and keeps <3 out of whatsWorking", () => {
  const posts: PostPerformanceIntelligence[] = [
    // 2 posts (too_early) with huge views — MUST NOT be promoted to whatsWorking!
    makePost({
      id: "tiny1",
      pillar: "Tiny Topic",
      views: 50000,
      reach: 40000,
      saveRateByReach: 9.0,
      attributedLeadCount: 10,
    }),
    makePost({
      id: "tiny2",
      pillar: "Tiny Topic",
      views: 60000,
      reach: 45000,
      saveRateByReach: 10.0,
    }),
    // 5 Reels (steady)
    ...Array.from({ length: 5 }, (_, i) =>
      makePost({
        id: `steady-${i}`,
        pillar: "Steady Reels",
        views: 3000 + i * 100,
        reach: 2000,
        engagementRateByReach: 5,
        saveRateByReach: 2.5,
      })
    ),
    // 10 mixed posts (strong, "posts" unit because not all Reels)
    ...Array.from({ length: 10 }, (_, i) =>
      makePost({
        id: `strong-${i}`,
        pillar: "Strong Mixed",
        canonicalFormat: i === 0 ? "CAROUSEL" : "REEL",
        views: 2500 + i * 50,
        reach: 1800,
        engagementRateByReach: 4.5,
        saveRateByReach: 2.0,
      })
    ),
  ];

  const baseline = makeReelBaseline("acc-1", {
    totalPosts: 17,
    views: 2500,
    reach: 1800,
    engagementRateByReach: 4.0,
    saveRateByReach: 2.0,
  });

  const result = discoverContentPatterns(makeIntelData(posts, [baseline]));

  const tiny = result.groups.topic.groups.find((g) => g.key === "Tiny Topic");
  assert.ok(tiny);
  assert.equal(tiny.evidenceStrength, "too_early");
  assert.equal(tiny.evidenceLabel, "Too early to tell");
  assert.equal(tiny.isWinnerEligible, false);
  assert.deepEqual(tiny.vsUsual, {
    viewsDeltaPct: null,
    reachDeltaPct: null,
    engagementRateDeltaPp: null,
    saveRateDeltaPp: null,
    shareRateDeltaPp: null,
    watchTimeDeltaMs: null,
  });

  const steady = result.groups.topic.groups.find(
    (g) => g.key === "Steady Reels"
  );
  assert.ok(steady);
  assert.equal(steady.evidenceStrength, "steady");
  assert.equal(steady.evidenceLabel, "Steady pattern (5 Reels)");
  assert.equal(steady.isWinnerEligible, true);

  const strong = result.groups.topic.groups.find(
    (g) => g.key === "Strong Mixed"
  );
  assert.ok(strong);
  assert.equal(strong.evidenceStrength, "strong");
  assert.equal(strong.evidenceLabel, "Strong pattern (10 posts)");
  assert.equal(strong.isWinnerEligible, true);

  // Tiny Topic MUST NOT appear in whatsWorking; MUST appear in earlySignals
  assert.equal(
    result.whatsWorking.some((n) => n.groupKey === "Tiny Topic"),
    false
  );
  assert.equal(
    result.earlySignals.some(
      (n) =>
        n.groupKey === "Tiny Topic" && n.evidenceLabel === "Too early to tell"
    ),
    true
  );
});

// ---------------------------------------------------------------------------
// 5. Outlier skew detection
// ---------------------------------------------------------------------------
test("detects single-post skew via avg/median and top/median ratios and surfaces skewPostId", () => {
  const posts = [
    makePost({ id: "o1", pillar: "Skewed Topic", views: 2000, reach: 1500 }),
    makePost({ id: "o2", pillar: "Skewed Topic", views: 2900, reach: 2000 }),
    makePost({ id: "o3", pillar: "Skewed Topic", views: 3000, reach: 2100 }),
    makePost({ id: "o-viral", pillar: "Skewed Topic", views: 18400, reach: 14000 }),
    makePost({ id: "e1", pillar: "Even Topic", views: 2000 }),
    makePost({ id: "e2", pillar: "Even Topic", views: 2200 }),
    makePost({ id: "e3", pillar: "Even Topic", views: 2400 }),
  ];

  const result = discoverContentPatterns(makeIntelData(posts));

  const skewed = result.groups.topic.groups.find(
    (g) => g.key === "Skewed Topic"
  );
  assert.ok(skewed);
  assert.equal(skewed.outlierCheck.isSkewedBySinglePost, true);
  assert.equal(skewed.outlierCheck.skewPostId, "o-viral");
  assert.equal(skewed.outlierCheck.skewPostViews, 18400);
  assert.equal(skewed.outlierCheck.medianViews, 2950);
  assert.ok(skewed.outlierCheck.note?.includes("18,400 views"));

  const even = result.groups.topic.groups.find((g) => g.key === "Even Topic");
  assert.ok(even);
  assert.equal(even.outlierCheck.isSkewedBySinglePost, false);
  assert.equal(even.outlierCheck.skewPostId, null);
  assert.equal(even.outlierCheck.note, null);

  // Outlier warning surfaced in whatCouldBeImproved and on whatsWorking when highlighted
  assert.ok(
    result.whatCouldBeImproved.some(
      (n) => n.category === "outlier_warning" && n.groupKey === "Skewed Topic"
    )
  );
  assert.ok(
    result.whatsWorking.some(
      (n) => n.groupKey === "Skewed Topic" && n.isSkewedBySinglePost === true
    )
  );
});

// ---------------------------------------------------------------------------
// 6. Empty (0 posts) & insufficient (1-2 posts) datasets handled gracefully
// ---------------------------------------------------------------------------
test("handles empty (0 posts) and insufficient (1-2 posts) datasets cleanly", () => {
  const empty = discoverContentPatterns(makeIntelData([]));
  assert.equal(empty.summary.verifiedPostCount, 0);
  assert.equal(empty.summary.baseline.source, "none");
  assert.equal(empty.whatsWorking.length, 0);
  assert.equal(empty.earlySignals.length, 0);
  assert.equal(empty.experiments.length, 0);
  assert.equal(empty.whatCouldBeImproved.length, 1);
  assert.equal(empty.whatCouldBeImproved[0].category, "data_gap");

  const onePost = discoverContentPatterns(
    makeIntelData([
      makePost({
        id: "solo",
        pillar: "Solo Topic",
        views: 1500,
        reach: 1100,
      }),
    ])
  );
  assert.equal(onePost.summary.verifiedPostCount, 1);
  assert.equal(onePost.whatsWorking.length, 0);
  assert.equal(onePost.earlySignals.length, 1);
  assert.equal(onePost.earlySignals[0].evidenceLabel, "Too early to tell");
  assert.equal(onePost.experiments.length, 0);
});

// ---------------------------------------------------------------------------
// 7. Multi-account scope warning & options.accountId strict filtering
// ---------------------------------------------------------------------------
test("flags multi-account scope with limitation note and filters cleanly by options.accountId", () => {
  const posts = [
    makePost({ id: "a1", accountId: "acc-a", pillar: "Topic A", views: 1000 }),
    makePost({ id: "a2", accountId: "acc-a", pillar: "Topic A", views: 2000 }),
    makePost({ id: "a3", accountId: "acc-a", pillar: "Topic A", views: 3000 }),
    makePost({ id: "b1", accountId: "acc-b", pillar: "Topic B", views: 50000 }),
    makePost({ id: "b2", accountId: "acc-b", pillar: "Topic B", views: 60000 }),
    makePost({ id: "b3", accountId: "acc-b", pillar: "Topic B", views: 70000 }),
  ];

  const multiBaseline = [
    makeReelBaseline("acc-a", { totalPosts: 3, views: 2000 }),
    makeReelBaseline("acc-b", { totalPosts: 3, views: 60000 }),
  ];
  const data = makeIntelData(posts, multiBaseline);

  const combined = discoverContentPatterns(data);
  assert.equal(combined.summary.isMultiAccountScope, true);
  assert.equal(combined.summary.activeAccountId, null);
  assert.equal(combined.summary.baseline.source, "scoped_verified_median");
  assert.ok(combined.summary.scopeLimitationNote?.includes("single account"));
  assert.ok(
    combined.experiments.every((e) => e.studioPrefill.accountId === null)
  );

  const scopedA = discoverContentPatterns(data, { accountId: "acc-a" });
  assert.equal(scopedA.summary.isMultiAccountScope, false);
  assert.equal(scopedA.summary.activeAccountId, "acc-a");
  assert.equal(scopedA.summary.verifiedPostCount, 3);
  assert.equal(scopedA.summary.scopeLimitationNote, null);
  assert.equal(scopedA.summary.baseline.source, "account_reel_baseline");
  assert.equal(scopedA.summary.baseline.medianViews, 2000);
  assert.deepEqual(
    scopedA.groups.topic.groups.map((g) => g.key),
    ["Topic A"]
  );
  assert.ok(
    scopedA.experiments.every((e) => e.studioPrefill.accountId === "acc-a")
  );
});

// ---------------------------------------------------------------------------
// 8. Phase 7C-3 Practical Experiments generation (direct & integrated)
// ---------------------------------------------------------------------------
test("generates 2-4 distinct non-duplicate experiments with supporting posts, Studio prefill, and honest disclaimers", () => {
  const posts = [
    // Enquiry-generating topic (2+ posts with leads)
    makePost({
      id: "enq1",
      pillar: "Client Automation",
      hookPattern: "problem_callout",
      ctaType: "dm_inquiry",
      views: 3000,
      reach: 2200,
      saveRateByReach: 2.8,
      attributedLeadCount: 2,
      highIntentLeadCount: 1,
    }),
    makePost({
      id: "enq2",
      pillar: "Client Automation",
      hookPattern: "direct_howto",
      ctaType: "keyword_comment",
      views: 4200,
      reach: 3100,
      saveRateByReach: 3.1,
      attributedLeadCount: 3,
      highIntentLeadCount: 2,
    }),
    // High-save/high-reach topic with 0 enquiries using passive CTAs & explainer hooks
    makePost({
      id: "save1",
      pillar: "Prompt Templates",
      hookPattern: "problem_callout",
      ctaType: "save_share",
      views: 6000,
      reach: 4500,
      saveRateByReach: 6.5,
      attributedLeadCount: 0,
    }),
    makePost({
      id: "save2",
      pillar: "Prompt Templates",
      hookPattern: "direct_howto",
      ctaType: "link_in_bio",
      views: 7200,
      reach: 5400,
      saveRateByReach: 7.0,
      attributedLeadCount: 0,
    }),
    makePost({
      id: "save3",
      pillar: "Prompt Templates",
      hookPattern: "statement",
      ctaType: "none",
      views: 6800,
      reach: 5000,
      saveRateByReach: 6.8,
      attributedLeadCount: 0,
    }),
  ];

  const discovery = discoverContentPatterns(
    makeIntelData(posts, [
      makeReelBaseline("acc-1", {
        totalPosts: 5,
        views: 4500,
        reach: 3500,
        saveRateByReach: 4.0,
        engagementRateByReach: 5.0,
      }),
    ])
  );

  // Also test buildPatternExperiments directly for determinism
  const directExperiments = buildPatternExperiments(
    discovery.groups,
    discovery.summary,
    posts
  );
  assert.deepEqual(directExperiments, discovery.experiments);

  assert.equal(discovery.experiments.length, 4);
  const dedupeKeys = new Set(
    discovery.experiments.map(
      (e) => `${e.kind}::${(e.studioPrefill.pillar ?? "").toLowerCase()}`
    )
  );
  assert.equal(dedupeKeys.size, discovery.experiments.length);

  const kinds = discovery.experiments.map((e) => e.kind);
  assert.ok(kinds.includes("repeat_enquiry_topic"));
  assert.ok(kinds.includes("test_new_opening"));
  assert.ok(kinds.includes("turn_into_demo"));
  assert.ok(kinds.includes("test_enquiry_cta"));

  const repeatExp = discovery.experiments.find(
    (e) => e.kind === "repeat_enquiry_topic"
  );
  assert.ok(repeatExp);
  assert.equal(repeatExp.title, "Make another Reel about Client Automation");
  assert.equal(repeatExp.studioPrefill.pillar, "Client Automation");
  assert.equal(repeatExp.studioPrefill.accountId, "acc-1");

  const ctaExp = discovery.experiments.find(
    (e) => e.kind === "test_enquiry_cta"
  );
  assert.ok(ctaExp);
  assert.equal(ctaExp.studioPrefill.pillar, "Prompt Templates");

  for (const exp of discovery.experiments) {
    assert.ok(exp.supportingPosts.length >= 1 && exp.supportingPosts.length <= 3);
    assert.ok(exp.studioPrefill.topic.length > 0);
    assert.ok(exp.studioPrefill.objective.length > 0);
    assert.equal(
      exp.disclaimer,
      "Based on your past posts — outcomes vary and aren't guaranteed."
    );
  }

  // Opportunity note in whatCouldBeImproved flags Prompt Templates (high saves, 0 enquiries)
  assert.ok(
    discovery.whatCouldBeImproved.some(
      (n) => n.category === "opportunity" && n.groupKey === "Prompt Templates"
    )
  );

  // Verify no developer field identifiers leak into user-facing copy
  const allCopy = [
    discovery.causationDisclosure,
    discovery.summary.scopeLimitationNote ?? "",
    ...discovery.whatsWorking.flatMap((n) => [n.headline, n.detail]),
    ...discovery.earlySignals.flatMap((n) => [n.headline, n.detail]),
    ...discovery.whatCouldBeImproved.flatMap((n) => [n.headline, n.detail]),
    ...discovery.experiments.flatMap((e) => [
      e.title,
      e.whatToCreate,
      e.whySuggested,
      e.whatToChangeOrTest,
      e.whatToObserve,
      e.disclaimer,
    ]),
  ].join("\n");

  for (const devToken of [
    "Lead.contentId",
    "durationSec",
    "ContentClassification",
    "aiSuggestionJson",
    "publishedAt",
    "MasterContent",
    "verifiedPillar",
    "hookPattern",
    "ctaType",
  ]) {
    assert.equal(
      allCopy.includes(devToken),
      false,
      `User-facing copy must not leak developer identifier ${devToken}`
    );
  }
});

// ---------------------------------------------------------------------------
// 9. Integration test against prisma/test.db: strict Real vs Demo isolation
// ---------------------------------------------------------------------------
test("integration: getPerformanceIntelligenceData -> discoverContentPatterns isolates Real vs Demo accounts", async () => {
  const fixture = await createFixture();
  const extraContentIds: string[] = [];
  let demoAccountId: string | null = null;
  let demoContentId: string | null = null;

  try {
    // Create 3 verified Real reels on fixture.account
    const realIds = [fixture.content.id];
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        contentType: "reel",
        mediaProductType: "REELS",
        duration: 40,
        publishedAt: new Date("2026-12-10T00:00:00.000Z"),
      },
    });

    for (let i = 1; i <= 2; i += 1) {
      const c = await db.content.create({
        data: {
          accountId: fixture.account.id,
          platform: "instagram",
          platformContentId: `real-reel-${fixture.tag}-${i}`,
          contentType: "reel",
          mediaProductType: "REELS",
          duration: 50,
          publishedAt: new Date(`2026-12-1${i}T00:00:00.000Z`),
          title: `Real Reel ${i}`,
        },
      });
      realIds.push(c.id);
      extraContentIds.push(c.id);
    }

    for (const [idx, cid] of realIds.entries()) {
      await db.analyticsSnapshot.create({
        data: {
          contentId: cid,
          capturedAt: new Date("2026-12-17T00:00:00.000Z"),
          status: "ok",
          views: 2000 + idx * 500,
          reach: 1500 + idx * 300,
          likes: 80 + idx * 10,
          comments: 10,
          saves: 40,
          shares: 15,
          avgWatchTimeMs: 11000,
        },
      });
      await db.contentClassification.create({
        data: {
          contentId: cid,
          accountId: fixture.account.id,
          pillar: "Real Ops Pillar",
          editorialFormat: "talking_head_reel",
          language: "hinglish",
          hookText: `Real hook ${idx}`,
          hookPattern: idx === 0 ? "problem_callout" : "direct_howto",
          ctaText: "Comment OPS",
          ctaType: "keyword_comment",
          classificationSource: "manual",
          manuallyVerified: true,
        },
      });
    }

    // Create 1 Lead strictly attributed via Lead.contentId
    const interaction = await fixture.createInteraction("Interested in OPS!");
    await db.lead.create({
      data: {
        contentId: fixture.content.id,
        interactionId: interaction.id,
        audienceMemberId: fixture.audienceMember.id,
        platform: "instagram",
        intent: "SERVICE_INQUIRY",
        stage: "high_intent",
        status: "new",
        score: 82,
      },
    });

    // Create a Demo account with huge views that MUST NEVER contaminate Real results
    const demoAccount = await db.account.create({
      data: {
        platform: "instagram",
        platformAccountId: `mock-ig-${fixture.tag}`,
        username: `demo-${fixture.tag}`,
        status: "connected",
      },
    });
    demoAccountId = demoAccount.id;

    const demoContent = await db.content.create({
      data: {
        accountId: demoAccount.id,
        platform: "instagram",
        platformContentId: `demo-reel-${fixture.tag}`,
        contentType: "reel",
        mediaProductType: "REELS",
        duration: 35,
        publishedAt: new Date("2026-12-12T00:00:00.000Z"),
        title: "Demo Viral Reel",
      },
    });
    demoContentId = demoContent.id;

    await db.analyticsSnapshot.create({
      data: {
        contentId: demoContent.id,
        capturedAt: new Date("2026-12-17T00:00:00.000Z"),
        status: "ok",
        views: 999999,
        reach: 800000,
        likes: 50000,
        saves: 25000,
      },
    });
    await db.contentClassification.create({
      data: {
        contentId: demoContent.id,
        accountId: demoAccount.id,
        pillar: "Demo Polluting Pillar",
        editorialFormat: "demo_walkthrough",
        language: "english",
        hookPattern: "question",
        ctaType: "dm_inquiry",
        classificationSource: "manual",
        manuallyVerified: true,
      },
    });

    // Passing both Real + Demo accounts triggers getPerformanceIntelligenceData's Real/Demo isolation
    const intel = await getPerformanceIntelligenceData(
      [fixture.account, demoAccount],
      { now: NOW }
    );
    const patterns = discoverContentPatterns(intel);

    assert.equal(patterns.summary.isMultiAccountScope, false);
    assert.equal(patterns.summary.activeAccountId, fixture.account.id);
    assert.equal(patterns.summary.verifiedPostCount, 3);
    assert.deepEqual(
      patterns.groups.topic.groups.map((g) => g.key),
      ["Real Ops Pillar"]
    );
    assert.equal(patterns.groups.topic.groups[0].metrics.medianViews, 2500);
    assert.equal(patterns.groups.topic.groups[0].metrics.totalEnquiries, 1);
    assert.equal(patterns.groups.topic.groups[0].metrics.highIntentEnquiries, 1);
    assert.equal(patterns.summary.baseline.source, "account_reel_baseline");
    assert.equal(patterns.experiments.length >= 2, true);
    assert.ok(
      patterns.experiments.every(
        (e) => e.studioPrefill.accountId === fixture.account.id
      )
    );

    // Demo-only scope stays cleanly isolated too
    const demoIntel = await getPerformanceIntelligenceData([demoAccount], {
      now: NOW,
    });
    const demoPatterns = discoverContentPatterns(demoIntel);
    assert.equal(demoPatterns.summary.activeAccountId, demoAccount.id);
    assert.deepEqual(
      demoPatterns.groups.topic.groups.map((g) => g.key),
      ["Demo Polluting Pillar"]
    );
  } finally {
    if (demoContentId) {
      await db.contentClassification.deleteMany({
        where: { accountId: demoAccountId ?? undefined },
      });
      await db.analyticsSnapshot.deleteMany({
        where: { contentId: demoContentId },
      });
      await db.content.deleteMany({ where: { id: demoContentId } });
    }
    if (demoAccountId) {
      await db.account.deleteMany({ where: { id: demoAccountId } });
    }
    await db.contentClassification.deleteMany({
      where: { accountId: fixture.account.id },
    });
    await db.analyticsSnapshot.deleteMany({
      where: { contentId: { in: [fixture.content.id, ...extraContentIds] } },
    });
    await db.content.deleteMany({ where: { id: { in: extraContentIds } } });
    await fixture.cleanup();
  }
});
