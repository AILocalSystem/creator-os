// Strictly client-safe Phase 7C-1 (Deterministic Content Pattern Discovery) and
// Phase 7C-3 (Deterministic Practical Content Experiments).
// Never import `@/lib/db`, `@/lib/env`, `@prisma/client`, `@/lib/ai/*`, `node:*`,
// or perform runtime imports from `@/lib/intelligence/performance-intelligence`.

import type {
  AccountFormatBaseline,
  PerformanceIntelligenceData,
  PostPerformanceIntelligence,
} from "@/lib/intelligence/performance-intelligence";
import {
  computeAverage,
  computeBaselineDeltaPct,
  computeMedianBaseline,
  getSampleConfidenceTier,
  type SampleConfidenceTier,
} from "@/lib/intelligence/performance-metrics";
import {
  CTA_TYPE_LABELS,
  EDITORIAL_FORMAT_LABELS,
  HOOK_PATTERN_LABELS,
} from "@/lib/intelligence/classification-constants";
import { STUDIO_LANGUAGE_LABELS } from "@/lib/studio/constants";

export type PatternDimensionKey =
  | "topic"
  | "openingStyle"
  | "viewerAction"
  | "videoStyle"
  | "spokenLanguage"
  | "contentLength";

export type PatternEvidenceStrength =
  | "too_early"
  | "early"
  | "steady"
  | "strong";

export type ContentLengthBucket =
  | "under_30s"
  | "30_to_45s"
  | "45_to_60s"
  | "over_60s";

export type PatternInsightCategory =
  | "views_reach"
  | "save_rate"
  | "engagement_rate"
  | "enquiries"
  | "opportunity"
  | "underperforming"
  | "outlier_warning"
  | "data_gap";

export type PracticalExperimentKind =
  | "repeat_enquiry_topic"
  | "test_new_opening"
  | "turn_into_demo"
  | "test_enquiry_cta";

export interface PatternBaselineMetrics {
  source:
    | "account_reel_baseline"
    | "account_primary_format_baseline"
    | "scoped_verified_median"
    | "none";
  canonicalFormat: string | null;
  canonicalFormatLabel: string | null;
  sampleCount: number;
  medianViews: number | null;
  medianReach: number | null;
  medianEngagementRateByReach: number | null;
  medianSaveRateByReach: number | null;
  medianShareRateByReach: number | null;
  medianAvgWatchTimeMs: number | null;
}

export interface PatternSupportingPost {
  id: string;
  snippet: string;
  publishedAt: string | null;
  canonicalFormatLabel: string;
  views: number | null;
  reach: number | null;
  engagementRateByReach: number | null;
  saveRateByReach: number | null;
  shareRateByReach: number | null;
  avgWatchTimeMs: number | null;
  attributedLeadCount: number;
  hookText: string | null;
  ctaText: string | null;
  pillar: string | null;
  hookPattern: string | null;
  ctaType: string | null;
}

export interface PatternGroupMetrics {
  medianViews: number | null;
  avgViews: number | null;
  medianReach: number | null;
  medianEngagementRateByReach: number | null;
  medianSaveRateByReach: number | null;
  medianShareRateByReach: number | null;
  medianAvgWatchTimeMs: number | null;
  totalEnquiries: number;
  postsWithEnquiries: number;
  highIntentEnquiries: number;
}

export interface PatternVsUsual {
  viewsDeltaPct: number | null;
  reachDeltaPct: number | null;
  engagementRateDeltaPp: number | null;
  saveRateDeltaPp: number | null;
  shareRateDeltaPp: number | null;
  watchTimeDeltaMs: number | null;
}

export interface PatternOutlierCheck {
  isSkewedBySinglePost: boolean;
  skewPostId: string | null;
  skewPostSnippet: string | null;
  skewPostViews: number | null;
  medianViews: number | null;
  avgViews: number | null;
  note: string | null;
}

export interface PatternGroup {
  dimension: PatternDimensionKey;
  key: string;
  label: string;
  reelCount: number;
  isAllReels: boolean;
  evidenceStrength: PatternEvidenceStrength;
  evidenceLabel: string;
  sampleConfidenceTier: SampleConfidenceTier;
  isWinnerEligible: boolean;
  metrics: PatternGroupMetrics;
  vsUsual: PatternVsUsual;
  outlierCheck: PatternOutlierCheck;
  supportingPosts: PatternSupportingPost[];
}

export interface PatternDimensionSummary {
  dimension: PatternDimensionKey;
  label: string;
  description: string;
  isOptionalTag: boolean;
  totalVerifiedPosts: number;
  classifiedCount: number;
  unknownCount: number;
  groups: PatternGroup[];
}

export interface PatternInsightNote {
  id: string;
  category: PatternInsightCategory;
  dimension: PatternDimensionKey | null;
  groupKey: string | null;
  groupLabel: string | null;
  headline: string;
  detail: string;
  evidenceLabel: string;
  isSkewedBySinglePost: boolean;
  supportingPosts: PatternSupportingPost[];
}

export interface PatternSummaryStats {
  totalPostsInScope: number;
  verifiedPostCount: number;
  unverifiedPostCount: number;
  accountIds: string[];
  activeAccountId: string | null;
  isMultiAccountScope: boolean;
  scopeLimitationNote: string | null;
  baseline: PatternBaselineMetrics;
  causationDisclosure: string;
  totalEnquiriesAcrossVerified: number;
  verifiedPostsWithEnquiries: number;
}

export interface ExperimentStudioPrefill {
  topic: string;
  pillar: string | null;
  objective: string;
  accountId: string | null;
}

export interface PracticalExperimentSuggestion {
  id: string;
  kind: PracticalExperimentKind;
  badgeLabel: string;
  title: string;
  whatToCreate: string;
  whySuggested: string;
  whatToChangeOrTest: string;
  whatToObserve: string;
  supportingPosts: PatternSupportingPost[];
  disclaimer: string;
  studioPrefill: ExperimentStudioPrefill;
}

export interface ContentPatternDiscoveryResult {
  summary: PatternSummaryStats;
  groups: Record<PatternDimensionKey, PatternDimensionSummary>;
  whatsWorking: PatternInsightNote[];
  earlySignals: PatternInsightNote[];
  whatCouldBeImproved: PatternInsightNote[];
  experiments: PracticalExperimentSuggestion[];
  causationDisclosure: string;
}

export interface PatternDiscoveryOptions {
  accountId?: string | null;
}

const CAUSATION_DISCLOSURE =
  "These patterns show what lined up with higher views, saves, or enquiries in your past posts — they don't guarantee the topic or opening caused them.";

const EXPERIMENT_DISCLAIMER =
  "Based on your past posts — outcomes vary and aren't guaranteed.";

const CONTENT_LENGTH_LABELS: Record<ContentLengthBucket, string> = {
  under_30s: "Under 30 sec",
  "30_to_45s": "30–44 sec",
  "45_to_60s": "45–60 sec",
  over_60s: "Over 60 sec",
};

const DIMENSION_META: Record<
  PatternDimensionKey,
  { label: string; description: string; isOptionalTag: boolean }
> = {
  topic: {
    label: "Main Topic",
    description: "Verified main topics linked to Studio or confirmed by you.",
    isOptionalTag: false,
  },
  openingStyle: {
    label: "Opening Style",
    description: "How the opening line or visual hook begins.",
    isOptionalTag: false,
  },
  viewerAction: {
    label: "Viewer Action",
    description: "The main viewer action at the end of the post.",
    isOptionalTag: false,
  },
  videoStyle: {
    label: "Video Style",
    description: "Verified post style; posts without a confirmed style stay excluded.",
    isOptionalTag: true,
  },
  spokenLanguage: {
    label: "Spoken Language",
    description:
      "Verified language tag; posts without a confirmed language stay excluded.",
    isOptionalTag: true,
  },
  contentLength: {
    label: "Content Length",
    description:
      "Grouped from verified video length; posts missing length stay excluded.",
    isOptionalTag: true,
  },
};

const DIMENSION_ORDER: PatternDimensionKey[] = [
  "topic",
  "openingStyle",
  "viewerAction",
  "videoStyle",
  "spokenLanguage",
  "contentLength",
];

const CORE_DIMENSIONS: PatternDimensionKey[] = [
  "topic",
  "openingStyle",
  "viewerAction",
];

const OPTIONAL_DIMENSIONS: PatternDimensionKey[] = [
  "videoStyle",
  "spokenLanguage",
  "contentLength",
];

const OUTLIER_AVG_RATIO = 1.8;
const OUTLIER_TOP_RATIO = 2.5;
const UNDERPERFORMING_VIEWS_DELTA_PCT = -15;
const MAX_WHATS_WORKING = 5;
const MAX_IMPROVEMENTS = 4;
const MAX_EXPERIMENTS = 4;
const MIN_BASELINE_SAMPLES = 3;

function cleanText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function humanizeKey(raw: string): string {
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatWholeNumber(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function formatPct(value: number): string {
  return `${Math.round(value * 10) / 10}%`;
}

function formatSignedPct(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

function formatSignedPp(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded} pts`;
}

function formatSeconds(ms: number): string {
  return `${Math.round((ms / 1000) * 10) / 10}s`;
}

function formatEnquiryCount(count: number): string {
  return `${count} ${count === 1 ? "enquiry" : "enquiries"}`;
}

function truncateSnippet(raw: string, maxLength = 80): string {
  const compact = raw.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLength) return compact;
  return `${compact.slice(0, maxLength - 1).trimEnd()}…`;
}

function buildPostSnippet(post: PostPerformanceIntelligence): string {
  const hook = cleanText(post.classification.hookText);
  if (hook) return truncateSnippet(hook);

  const title = cleanText(post.title);
  if (title) return truncateSnippet(title);

  const masterTitle = cleanText(post.masterContentTitle);
  if (masterTitle) return truncateSnippet(masterTitle);

  const captionFirstLine = cleanText(post.caption)?.split(/\r?\n/)[0];
  if (captionFirstLine) return truncateSnippet(captionFirstLine);

  return "Untitled post";
}

function toSupportingPost(
  post: PostPerformanceIntelligence
): PatternSupportingPost {
  return {
    id: post.id,
    snippet: buildPostSnippet(post),
    publishedAt: post.publishedAt,
    canonicalFormatLabel: post.canonicalFormatLabel,
    views: post.discovery.views,
    reach: post.discovery.reach,
    engagementRateByReach: post.engagement.engagementRateByReach,
    saveRateByReach: post.resonance.saveRateByReach,
    shareRateByReach: post.resonance.shareRateByReach,
    avgWatchTimeMs: post.resonance.avgWatchTimeMs,
    attributedLeadCount: post.business.attributedLeadCount,
    hookText: post.classification.hookText,
    ctaText: post.classification.ctaText,
    pillar: post.classification.verifiedPillar,
    hookPattern: post.classification.verifiedHookPattern,
    ctaType: post.classification.verifiedCtaType,
  };
}

function sortSupportingPosts(
  posts: readonly PatternSupportingPost[]
): PatternSupportingPost[] {
  return [...posts].sort((a, b) => {
    const aHasViews = a.views !== null && Number.isFinite(a.views);
    const bHasViews = b.views !== null && Number.isFinite(b.views);
    if (aHasViews && bHasViews && a.views !== b.views) {
      return (b.views as number) - (a.views as number);
    }
    if (aHasViews !== bHasViews) {
      return aHasViews ? -1 : 1;
    }

    const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : NaN;
    const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : NaN;
    const aHasTime = Number.isFinite(aTime);
    const bHasTime = Number.isFinite(bTime);
    if (aHasTime && bHasTime && aTime !== bTime) {
      return bTime - aTime;
    }
    if (aHasTime !== bHasTime) {
      return aHasTime ? -1 : 1;
    }

    return a.id.localeCompare(b.id);
  });
}

function mapTierToEvidenceStrength(
  tier: SampleConfidenceTier
): PatternEvidenceStrength {
  switch (tier) {
    case "insufficient":
      return "too_early";
    case "low":
      return "early";
    case "moderate":
      return "steady";
    case "strong":
      return "strong";
  }
}

function formatEvidenceLabel(
  strength: PatternEvidenceStrength,
  count: number,
  isAllReels: boolean
): string {
  const unit = isAllReels ? "Reels" : "posts";
  switch (strength) {
    case "too_early":
      return "Too early to tell";
    case "early":
      return `Early pattern (${count} ${unit})`;
    case "steady":
      return `Steady pattern (${count} ${unit})`;
    case "strong":
      return `Strong pattern (${count} ${unit})`;
  }
}

function hasAnyUsableBaselineMetric(baseline: AccountFormatBaseline): boolean {
  return (
    baseline.metrics.views.median !== null ||
    baseline.metrics.reach.median !== null ||
    baseline.metrics.engagementRateByReach.median !== null ||
    baseline.metrics.saveRateByReach.median !== null ||
    baseline.metrics.shareRateByReach.median !== null ||
    baseline.metrics.avgWatchTimeMs.median !== null
  );
}

function computeScopedVerifiedBaseline(
  verifiedPosts: readonly PostPerformanceIntelligence[]
): PatternBaselineMetrics {
  const views = computeMedianBaseline(
    verifiedPosts.map((p) => p.discovery.views),
    MIN_BASELINE_SAMPLES
  );
  const reach = computeMedianBaseline(
    verifiedPosts.map((p) => p.discovery.reach),
    MIN_BASELINE_SAMPLES
  );
  const engagementRate = computeMedianBaseline(
    verifiedPosts.map((p) => p.engagement.engagementRateByReach),
    MIN_BASELINE_SAMPLES
  );
  const saveRate = computeMedianBaseline(
    verifiedPosts.map((p) => p.resonance.saveRateByReach),
    MIN_BASELINE_SAMPLES
  );
  const shareRate = computeMedianBaseline(
    verifiedPosts.map((p) => p.resonance.shareRateByReach),
    MIN_BASELINE_SAMPLES
  );
  const avgWatchTime = computeMedianBaseline(
    verifiedPosts.map((p) => p.resonance.avgWatchTimeMs),
    MIN_BASELINE_SAMPLES
  );

  const hasAny =
    views.median !== null ||
    reach.median !== null ||
    engagementRate.median !== null ||
    saveRate.median !== null ||
    shareRate.median !== null ||
    avgWatchTime.median !== null;

  return {
    source: hasAny ? "scoped_verified_median" : "none",
    canonicalFormat: null,
    canonicalFormatLabel: null,
    sampleCount: verifiedPosts.length,
    medianViews: views.median,
    medianReach: reach.median,
    medianEngagementRateByReach: engagementRate.median,
    medianSaveRateByReach: saveRate.median,
    medianShareRateByReach: shareRate.median,
    medianAvgWatchTimeMs: avgWatchTime.median,
  };
}

function resolveBaselineMetrics(params: {
  accountIds: readonly string[];
  isMultiAccountScope: boolean;
  accountPeerBaselines: readonly AccountFormatBaseline[];
  verifiedPosts: readonly PostPerformanceIntelligence[];
}): PatternBaselineMetrics {
  const { accountIds, isMultiAccountScope, accountPeerBaselines, verifiedPosts } =
    params;

  if (isMultiAccountScope || accountIds.length !== 1) {
    return computeScopedVerifiedBaseline(verifiedPosts);
  }

  const singleAccountId = accountIds[0];
  const accountBaselines = accountPeerBaselines.filter(
    (b) => b.accountId === singleAccountId
  );

  const reelBaseline = accountBaselines.find(
    (b) => b.canonicalFormat === "REEL"
  );
  if (reelBaseline && hasAnyUsableBaselineMetric(reelBaseline)) {
    return {
      source: "account_reel_baseline",
      canonicalFormat: reelBaseline.canonicalFormat,
      canonicalFormatLabel: reelBaseline.canonicalFormatLabel,
      sampleCount: reelBaseline.totalPosts,
      medianViews: reelBaseline.metrics.views.median,
      medianReach: reelBaseline.metrics.reach.median,
      medianEngagementRateByReach:
        reelBaseline.metrics.engagementRateByReach.median,
      medianSaveRateByReach: reelBaseline.metrics.saveRateByReach.median,
      medianShareRateByReach: reelBaseline.metrics.shareRateByReach.median,
      medianAvgWatchTimeMs: reelBaseline.metrics.avgWatchTimeMs.median,
    };
  }

  const primaryFallback = [...accountBaselines]
    .filter(hasAnyUsableBaselineMetric)
    .sort((a, b) => b.totalPosts - a.totalPosts)[0];

  if (primaryFallback) {
    return {
      source: "account_primary_format_baseline",
      canonicalFormat: primaryFallback.canonicalFormat,
      canonicalFormatLabel: primaryFallback.canonicalFormatLabel,
      sampleCount: primaryFallback.totalPosts,
      medianViews: primaryFallback.metrics.views.median,
      medianReach: primaryFallback.metrics.reach.median,
      medianEngagementRateByReach:
        primaryFallback.metrics.engagementRateByReach.median,
      medianSaveRateByReach: primaryFallback.metrics.saveRateByReach.median,
      medianShareRateByReach: primaryFallback.metrics.shareRateByReach.median,
      medianAvgWatchTimeMs: primaryFallback.metrics.avgWatchTimeMs.median,
    };
  }

  return computeScopedVerifiedBaseline(verifiedPosts);
}

function getContentLengthBucket(
  durationSec: number | null
): ContentLengthBucket | null {
  if (durationSec === null || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }
  if (durationSec < 30) return "under_30s";
  if (durationSec < 45) return "30_to_45s";
  if (durationSec <= 60) return "45_to_60s";
  return "over_60s";
}

function extractDimensionEntry(
  post: PostPerformanceIntelligence,
  dimension: PatternDimensionKey
): { lookupKey: string; key: string; label: string } | null {
  const cls = post.classification;
  switch (dimension) {
    case "topic": {
      const value = cleanText(cls.verifiedPillar);
      if (!value) return null;
      return {
        lookupKey: value.toLowerCase(),
        key: value,
        label: value,
      };
    }
    case "openingStyle": {
      const value = cleanText(cls.verifiedHookPattern);
      if (!value) return null;
      const label =
        HOOK_PATTERN_LABELS[value as keyof typeof HOOK_PATTERN_LABELS] ??
        humanizeKey(value);
      return { lookupKey: value, key: value, label };
    }
    case "viewerAction": {
      const value = cleanText(cls.verifiedCtaType);
      if (!value) return null;
      const label =
        CTA_TYPE_LABELS[value as keyof typeof CTA_TYPE_LABELS] ??
        humanizeKey(value);
      return { lookupKey: value, key: value, label };
    }
    case "videoStyle": {
      const value = cleanText(cls.verifiedFormat);
      if (!value) return null;
      const label =
        EDITORIAL_FORMAT_LABELS[value as keyof typeof EDITORIAL_FORMAT_LABELS] ??
        humanizeKey(value);
      return { lookupKey: value, key: value, label };
    }
    case "spokenLanguage": {
      const value = cleanText(cls.verifiedLanguage);
      if (!value) return null;
      const label =
        STUDIO_LANGUAGE_LABELS[value as keyof typeof STUDIO_LANGUAGE_LABELS] ??
        humanizeKey(value);
      return { lookupKey: value, key: value, label };
    }
    case "contentLength": {
      const bucket = getContentLengthBucket(cls.durationSec);
      if (!bucket) return null;
      return {
        lookupKey: bucket,
        key: bucket,
        label: CONTENT_LENGTH_LABELS[bucket],
      };
    }
  }
}

function computeDeltaWhenPositiveBaseline(
  actual: number | null,
  baseline: number | null
): number | null {
  if (
    actual === null ||
    !Number.isFinite(actual) ||
    baseline === null ||
    !Number.isFinite(baseline) ||
    baseline <= 0
  ) {
    return null;
  }
  return actual - baseline;
}

function computeOutlierCheck(
  supportingPosts: readonly PatternSupportingPost[],
  medianViews: number | null,
  avgViews: number | null
): PatternOutlierCheck {
  const postsWithViews = supportingPosts.filter(
    (p): p is PatternSupportingPost & { views: number } =>
      p.views !== null && Number.isFinite(p.views)
  );
  const topPost = postsWithViews[0] ?? null;

  const hasValidSample =
    supportingPosts.length >= 2 &&
    postsWithViews.length >= 2 &&
    topPost !== null &&
    medianViews !== null &&
    medianViews > 0;

  const avgSkewed =
    hasValidSample &&
    avgViews !== null &&
    avgViews >= medianViews * OUTLIER_AVG_RATIO;
  const topSkewed =
    hasValidSample && topPost.views >= medianViews * OUTLIER_TOP_RATIO;

  if (hasValidSample && (avgSkewed || topSkewed)) {
    return {
      isSkewedBySinglePost: true,
      skewPostId: topPost.id,
      skewPostSnippet: topPost.snippet,
      skewPostViews: topPost.views,
      medianViews,
      avgViews,
      note: `One standout post (${formatWholeNumber(topPost.views)} views) is much higher than the rest of this group (median ${formatWholeNumber(medianViews)}), so check individual posts before relying on averages.`,
    };
  }

  return {
    isSkewedBySinglePost: false,
    skewPostId: null,
    skewPostSnippet: null,
    skewPostViews: null,
    medianViews,
    avgViews,
    note: null,
  };
}

function buildPatternGroup(
  dimension: PatternDimensionKey,
  key: string,
  label: string,
  posts: readonly PostPerformanceIntelligence[],
  baseline: PatternBaselineMetrics
): PatternGroup {
  const reelCount = posts.length;
  const isAllReels =
    reelCount > 0 && posts.every((p) => p.canonicalFormat === "REEL");
  const sampleConfidenceTier = getSampleConfidenceTier(reelCount);
  const evidenceStrength = mapTierToEvidenceStrength(sampleConfidenceTier);
  const evidenceLabel = formatEvidenceLabel(
    evidenceStrength,
    reelCount,
    isAllReels
  );
  const isWinnerEligible = reelCount >= MIN_BASELINE_SAMPLES;

  const viewValues = posts.map((p) => p.discovery.views);
  const reachValues = posts.map((p) => p.discovery.reach);
  const engagementRateValues = posts.map(
    (p) => p.engagement.engagementRateByReach
  );
  const saveRateValues = posts.map((p) => p.resonance.saveRateByReach);
  const shareRateValues = posts.map((p) => p.resonance.shareRateByReach);
  const watchTimeValues = posts.map((p) => p.resonance.avgWatchTimeMs);

  const medianViews = computeMedianBaseline(viewValues, 1).median;
  const avgViews = computeAverage(viewValues).average;
  const medianReach = computeMedianBaseline(reachValues, 1).median;
  const medianEngagementRateByReach = computeMedianBaseline(
    engagementRateValues,
    1
  ).median;
  const medianSaveRateByReach = computeMedianBaseline(
    saveRateValues,
    1
  ).median;
  const medianShareRateByReach = computeMedianBaseline(
    shareRateValues,
    1
  ).median;
  const medianAvgWatchTimeMs = computeMedianBaseline(
    watchTimeValues,
    1
  ).median;

  const totalEnquiries = posts.reduce(
    (acc, p) => acc + p.business.attributedLeadCount,
    0
  );
  const postsWithEnquiries = posts.filter(
    (p) => p.business.attributedLeadCount > 0
  ).length;
  const highIntentEnquiries = posts.reduce(
    (acc, p) => acc + p.business.highIntentLeadCount,
    0
  );

  const vsUsual: PatternVsUsual = isWinnerEligible
    ? {
        viewsDeltaPct: computeBaselineDeltaPct(
          medianViews,
          baseline.medianViews
        ),
        reachDeltaPct: computeBaselineDeltaPct(
          medianReach,
          baseline.medianReach
        ),
        engagementRateDeltaPp: computeDeltaWhenPositiveBaseline(
          medianEngagementRateByReach,
          baseline.medianEngagementRateByReach
        ),
        saveRateDeltaPp: computeDeltaWhenPositiveBaseline(
          medianSaveRateByReach,
          baseline.medianSaveRateByReach
        ),
        shareRateDeltaPp: computeDeltaWhenPositiveBaseline(
          medianShareRateByReach,
          baseline.medianShareRateByReach
        ),
        watchTimeDeltaMs: computeDeltaWhenPositiveBaseline(
          medianAvgWatchTimeMs,
          baseline.medianAvgWatchTimeMs
        ),
      }
    : {
        viewsDeltaPct: null,
        reachDeltaPct: null,
        engagementRateDeltaPp: null,
        saveRateDeltaPp: null,
        shareRateDeltaPp: null,
        watchTimeDeltaMs: null,
      };

  const supportingPosts = sortSupportingPosts(posts.map(toSupportingPost));
  const outlierCheck = computeOutlierCheck(
    supportingPosts,
    medianViews,
    avgViews
  );

  return {
    dimension,
    key,
    label,
    reelCount,
    isAllReels,
    evidenceStrength,
    evidenceLabel,
    sampleConfidenceTier,
    isWinnerEligible,
    metrics: {
      medianViews,
      avgViews,
      medianReach,
      medianEngagementRateByReach,
      medianSaveRateByReach,
      medianShareRateByReach,
      medianAvgWatchTimeMs,
      totalEnquiries,
      postsWithEnquiries,
      highIntentEnquiries,
    },
    vsUsual,
    outlierCheck,
    supportingPosts,
  };
}

function sortPatternGroups(groups: readonly PatternGroup[]): PatternGroup[] {
  return [...groups].sort((a, b) => {
    if (a.isWinnerEligible !== b.isWinnerEligible) {
      return a.isWinnerEligible ? -1 : 1;
    }
    const aViews = a.metrics.medianViews;
    const bViews = b.metrics.medianViews;
    if (aViews !== null && bViews !== null && aViews !== bViews) {
      return bViews - aViews;
    }
    if ((aViews !== null) !== (bViews !== null)) {
      return aViews !== null ? -1 : 1;
    }
    if (a.metrics.totalEnquiries !== b.metrics.totalEnquiries) {
      return b.metrics.totalEnquiries - a.metrics.totalEnquiries;
    }
    if (a.reelCount !== b.reelCount) {
      return b.reelCount - a.reelCount;
    }
    return a.label.localeCompare(b.label);
  });
}

function buildDimensionSummary(
  dimension: PatternDimensionKey,
  verifiedPosts: readonly PostPerformanceIntelligence[],
  baseline: PatternBaselineMetrics
): PatternDimensionSummary {
  const meta = DIMENSION_META[dimension];
  const buckets = new Map<
    string,
    { key: string; label: string; posts: PostPerformanceIntelligence[] }
  >();
  let unknownCount = 0;

  for (const post of verifiedPosts) {
    const entry = extractDimensionEntry(post, dimension);
    if (!entry) {
      unknownCount += 1;
      continue;
    }
    const existing = buckets.get(entry.lookupKey);
    if (existing) {
      existing.posts.push(post);
    } else {
      buckets.set(entry.lookupKey, {
        key: entry.key,
        label: entry.label,
        posts: [post],
      });
    }
  }

  const groups = sortPatternGroups(
    [...buckets.values()].map((bucket) =>
      buildPatternGroup(dimension, bucket.key, bucket.label, bucket.posts, baseline)
    )
  );

  return {
    dimension,
    label: meta.label,
    description: meta.description,
    isOptionalTag: meta.isOptionalTag,
    totalVerifiedPosts: verifiedPosts.length,
    classifiedCount: verifiedPosts.length - unknownCount,
    unknownCount,
    groups,
  };
}

function pickHighestBy<T>(
  items: readonly T[],
  scoreFn: (item: T) => number | null,
  tieBreak?: (a: T, b: T) => number
): T | null {
  let best: T | null = null;
  let bestScore = -Infinity;

  for (const item of items) {
    const score = scoreFn(item);
    if (score === null || !Number.isFinite(score)) continue;
    if (best === null || score > bestScore) {
      best = item;
      bestScore = score;
    } else if (score === bestScore && tieBreak && tieBreak(item, best) > 0) {
      best = item;
    }
  }

  return best;
}

function appendSkewCaution(detail: string, group: PatternGroup): string {
  if (!group.outlierCheck.isSkewedBySinglePost || !group.outlierCheck.note) {
    return detail;
  }
  return `${detail} ${group.outlierCheck.note}`;
}

function groupIdentity(group: PatternGroup): string {
  return `${group.dimension}::${group.key}`;
}

function buildWhatsWorking(
  groups: Record<PatternDimensionKey, PatternDimensionSummary>
): PatternInsightNote[] {
  const allEligible = DIMENSION_ORDER.flatMap((dim) =>
    groups[dim].groups.filter((g) => g.isWinnerEligible)
  );
  if (allEligible.length === 0) return [];

  const notes: PatternInsightNote[] = [];
  const used = new Set<string>();

  const pickCandidate = (
    pool: readonly PatternGroup[],
    scoreFn: (g: PatternGroup) => number | null,
    tieBreak?: (a: PatternGroup, b: PatternGroup) => number
  ): PatternGroup | null => {
    const unused = pool.filter((g) => !used.has(groupIdentity(g)));
    return pickHighestBy(unused, scoreFn, tieBreak);
  };

  const usualUnit = (g: PatternGroup) => (g.isAllReels ? "Reel" : "post");

  // 1. Enquiries generated
  const enquiryWinner = pickCandidate(
    allEligible.filter((g) => g.metrics.totalEnquiries >= 1),
    (g) => g.metrics.totalEnquiries,
    (a, b) =>
      a.metrics.highIntentEnquiries - b.metrics.highIntentEnquiries ||
      a.metrics.postsWithEnquiries - b.metrics.postsWithEnquiries ||
      a.reelCount - b.reelCount
  );
  if (enquiryWinner && !used.has(groupIdentity(enquiryWinner))) {
    used.add(groupIdentity(enquiryWinner));
    const dimLabel = DIMENSION_META[enquiryWinner.dimension].label.toLowerCase();
    const highIntentClause =
      enquiryWinner.metrics.highIntentEnquiries > 0
        ? `, including ${enquiryWinner.metrics.highIntentEnquiries} high-intent`
        : "";
    const detail = appendSkewCaution(
      `${enquiryWinner.label} (${dimLabel}) brought in ${formatEnquiryCount(enquiryWinner.metrics.totalEnquiries)} across ${enquiryWinner.metrics.postsWithEnquiries} of ${enquiryWinner.reelCount} verified ${enquiryWinner.isAllReels ? "Reels" : "posts"}${highIntentClause}.`,
      enquiryWinner
    );
    const enquirySupporting = [...enquiryWinner.supportingPosts]
      .sort(
        (a, b) =>
          b.attributedLeadCount - a.attributedLeadCount ||
          (b.views ?? -1) - (a.views ?? -1)
      )
      .slice(0, 3);
    notes.push({
      id: `working-enquiries-${enquiryWinner.dimension}-${enquiryWinner.key}`,
      category: "enquiries",
      dimension: enquiryWinner.dimension,
      groupKey: enquiryWinner.key,
      groupLabel: enquiryWinner.label,
      headline: `${enquiryWinner.label} led enquiries generated`,
      detail,
      evidenceLabel: enquiryWinner.evidenceLabel,
      isSkewedBySinglePost: enquiryWinner.outlierCheck.isSkewedBySinglePost,
      supportingPosts: enquirySupporting,
    });
  }

  // 2. Views / Reach (only groups above baseline when a baseline exists)
  const viewsWinner = pickCandidate(
    allEligible.filter(
      (g) =>
        g.metrics.medianViews !== null &&
        (g.vsUsual.viewsDeltaPct === null || g.vsUsual.viewsDeltaPct > 0)
    ),
    (g) => g.metrics.medianViews,
    (a, b) => a.reelCount - b.reelCount
  );
  if (viewsWinner && !used.has(groupIdentity(viewsWinner))) {
    used.add(groupIdentity(viewsWinner));
    const dimLabel = DIMENSION_META[viewsWinner.dimension].label.toLowerCase();
    const hasBaselineDelta = viewsWinner.vsUsual.viewsDeltaPct !== null;
    const vsClause = hasBaselineDelta
      ? ` (${formatSignedPct(viewsWinner.vsUsual.viewsDeltaPct as number)} vs your usual ${usualUnit(viewsWinner)})`
      : "";
    const reachClause =
      viewsWinner.metrics.medianReach !== null
        ? ` and median reach of ${formatWholeNumber(viewsWinner.metrics.medianReach)}`
        : "";
    const detail = appendSkewCaution(
      `${viewsWinner.label} (${dimLabel}) had a median of ${formatWholeNumber(viewsWinner.metrics.medianViews as number)} views${vsClause}${reachClause}.`,
      viewsWinner
    );
    notes.push({
      id: `working-views-${viewsWinner.dimension}-${viewsWinner.key}`,
      category: "views_reach",
      dimension: viewsWinner.dimension,
      groupKey: viewsWinner.key,
      groupLabel: viewsWinner.label,
      headline: hasBaselineDelta
        ? `${viewsWinner.label} stood out for views & reach`
        : `${viewsWinner.label} had the highest recorded views`,
      detail,
      evidenceLabel: viewsWinner.evidenceLabel,
      isSkewedBySinglePost: viewsWinner.outlierCheck.isSkewedBySinglePost,
      supportingPosts: viewsWinner.supportingPosts.slice(0, 3),
    });
  }

  // 3. Save Rate (only groups above baseline when a baseline exists)
  const saveWinner = pickCandidate(
    allEligible.filter(
      (g) =>
        g.metrics.medianSaveRateByReach !== null &&
        (g.vsUsual.saveRateDeltaPp === null || g.vsUsual.saveRateDeltaPp > 0)
    ),
    (g) => g.metrics.medianSaveRateByReach,
    (a, b) => a.reelCount - b.reelCount
  );
  if (saveWinner && !used.has(groupIdentity(saveWinner))) {
    used.add(groupIdentity(saveWinner));
    const dimLabel = DIMENSION_META[saveWinner.dimension].label.toLowerCase();
    const hasBaselineDelta = saveWinner.vsUsual.saveRateDeltaPp !== null;
    const vsClause = hasBaselineDelta
      ? ` (${formatSignedPp(saveWinner.vsUsual.saveRateDeltaPp as number)} vs your usual ${usualUnit(saveWinner)})`
      : "";
    const detail = appendSkewCaution(
      `${saveWinner.label} (${dimLabel}) reached a median save rate of ${formatPct(saveWinner.metrics.medianSaveRateByReach as number)}${vsClause}.`,
      saveWinner
    );
    notes.push({
      id: `working-saves-${saveWinner.dimension}-${saveWinner.key}`,
      category: "save_rate",
      dimension: saveWinner.dimension,
      groupKey: saveWinner.key,
      groupLabel: saveWinner.label,
      headline: hasBaselineDelta
        ? `${saveWinner.label} earned stronger save rates`
        : `${saveWinner.label} had the highest recorded save rates`,
      detail,
      evidenceLabel: saveWinner.evidenceLabel,
      isSkewedBySinglePost: saveWinner.outlierCheck.isSkewedBySinglePost,
      supportingPosts: saveWinner.supportingPosts.slice(0, 3),
    });
  }

  // 4. Engagement Rate (only groups above baseline when a baseline exists)
  const erWinner = pickCandidate(
    allEligible.filter(
      (g) =>
        g.metrics.medianEngagementRateByReach !== null &&
        (g.vsUsual.engagementRateDeltaPp === null ||
          g.vsUsual.engagementRateDeltaPp > 0)
    ),
    (g) => g.metrics.medianEngagementRateByReach,
    (a, b) => a.reelCount - b.reelCount
  );
  if (erWinner && !used.has(groupIdentity(erWinner))) {
    used.add(groupIdentity(erWinner));
    const dimLabel = DIMENSION_META[erWinner.dimension].label.toLowerCase();
    const hasBaselineDelta = erWinner.vsUsual.engagementRateDeltaPp !== null;
    const vsClause = hasBaselineDelta
      ? ` (${formatSignedPp(erWinner.vsUsual.engagementRateDeltaPp as number)} vs your usual ${usualUnit(erWinner)})`
      : "";
    const detail = appendSkewCaution(
      `${erWinner.label} (${dimLabel}) held a median engagement rate of ${formatPct(erWinner.metrics.medianEngagementRateByReach as number)}${vsClause}.`,
      erWinner
    );
    notes.push({
      id: `working-engagement-${erWinner.dimension}-${erWinner.key}`,
      category: "engagement_rate",
      dimension: erWinner.dimension,
      groupKey: erWinner.key,
      groupLabel: erWinner.label,
      headline: hasBaselineDelta
        ? `${erWinner.label} held stronger engagement`
        : `${erWinner.label} had the highest recorded engagement`,
      detail,
      evidenceLabel: erWinner.evidenceLabel,
      isSkewedBySinglePost: erWinner.outlierCheck.isSkewedBySinglePost,
      supportingPosts: erWinner.supportingPosts.slice(0, 3),
    });
  }

  // 5. Fill remaining slot(s) only with genuinely positive patterns (never below-baseline trailing groups)
  const remaining = allEligible
    .filter((g) => {
      if (used.has(groupIdentity(g))) return false;
      const hasPositiveSignal =
        (g.vsUsual.viewsDeltaPct ?? -Infinity) > 0 ||
        (g.vsUsual.reachDeltaPct ?? -Infinity) > 0 ||
        (g.vsUsual.saveRateDeltaPp ?? -Infinity) > 0 ||
        (g.vsUsual.engagementRateDeltaPp ?? -Infinity) > 0 ||
        g.metrics.totalEnquiries > 0;
      if (hasPositiveSignal) return true;
      // Only surface a neutral/no-baseline group if no baseline exists to judge against
      const hasNoBaseline =
        g.vsUsual.viewsDeltaPct === null &&
        g.vsUsual.reachDeltaPct === null &&
        g.vsUsual.saveRateDeltaPp === null &&
        g.vsUsual.engagementRateDeltaPp === null;
      return hasNoBaseline && (g.metrics.medianViews ?? 0) > 0;
    })
    .sort((a, b) => {
      const aPositive =
        (a.vsUsual.viewsDeltaPct ?? -Infinity) > 0 ||
        (a.vsUsual.saveRateDeltaPp ?? -Infinity) > 0 ||
        a.metrics.totalEnquiries > 0;
      const bPositive =
        (b.vsUsual.viewsDeltaPct ?? -Infinity) > 0 ||
        (b.vsUsual.saveRateDeltaPp ?? -Infinity) > 0 ||
        b.metrics.totalEnquiries > 0;
      if (aPositive !== bPositive) return aPositive ? -1 : 1;

      const aViews = a.vsUsual.viewsDeltaPct ?? -Infinity;
      const bViews = b.vsUsual.viewsDeltaPct ?? -Infinity;
      if (aViews !== bViews) return bViews - aViews;

      if (a.metrics.totalEnquiries !== b.metrics.totalEnquiries) {
        return b.metrics.totalEnquiries - a.metrics.totalEnquiries;
      }
      return (b.metrics.medianViews ?? -1) - (a.metrics.medianViews ?? -1);
    });

  for (const extra of remaining) {
    if (notes.length >= MAX_WHATS_WORKING) break;
    used.add(groupIdentity(extra));
    const dimLabel = DIMENSION_META[extra.dimension].label.toLowerCase();
    const parts: string[] = [];
    if (extra.metrics.medianViews !== null) {
      const vs =
        extra.vsUsual.viewsDeltaPct !== null
          ? ` (${formatSignedPct(extra.vsUsual.viewsDeltaPct)} vs your usual ${usualUnit(extra)})`
          : "";
      parts.push(`median ${formatWholeNumber(extra.metrics.medianViews)} views${vs}`);
    }
    if (extra.metrics.medianSaveRateByReach !== null) {
      parts.push(`${formatPct(extra.metrics.medianSaveRateByReach)} save rate`);
    }
    if (extra.metrics.medianAvgWatchTimeMs !== null) {
      parts.push(`${formatSeconds(extra.metrics.medianAvgWatchTimeMs)} avg watch time`);
    }
    if (extra.metrics.totalEnquiries > 0) {
      parts.push(formatEnquiryCount(extra.metrics.totalEnquiries));
    }
    const baseDetail =
      parts.length > 0
        ? `${extra.label} (${dimLabel}) recorded ${parts.join(", ")}.`
        : `${extra.label} (${dimLabel}) has ${extra.reelCount} verified ${extra.isAllReels ? "Reels" : "posts"} so far.`;
    notes.push({
      id: `working-pattern-${extra.dimension}-${extra.key}`,
      category:
        extra.metrics.medianAvgWatchTimeMs !== null &&
        extra.vsUsual.viewsDeltaPct === null &&
        extra.metrics.totalEnquiries === 0
          ? "save_rate"
          : "views_reach",
      dimension: extra.dimension,
      groupKey: extra.key,
      groupLabel: extra.label,
      headline: `${extra.label} outperformed or generated enquiries`,
      detail: appendSkewCaution(baseDetail, extra),
      evidenceLabel: extra.evidenceLabel,
      isSkewedBySinglePost: extra.outlierCheck.isSkewedBySinglePost,
      supportingPosts: extra.supportingPosts.slice(0, 3),
    });
  }

  return notes.slice(0, MAX_WHATS_WORKING);
}

function buildEarlySignals(
  groups: Record<PatternDimensionKey, PatternDimensionSummary>
): PatternInsightNote[] {
  const smallGroups = DIMENSION_ORDER.flatMap((dim) =>
    groups[dim].groups.filter((g) => !g.isWinnerEligible)
  ).sort((a, b) => {
    if (a.metrics.totalEnquiries !== b.metrics.totalEnquiries) {
      return b.metrics.totalEnquiries - a.metrics.totalEnquiries;
    }
    if (a.reelCount !== b.reelCount) {
      return b.reelCount - a.reelCount;
    }
    const aViews = a.metrics.medianViews;
    const bViews = b.metrics.medianViews;
    if (aViews !== null && bViews !== null && aViews !== bViews) {
      return bViews - aViews;
    }
    if ((aViews !== null) !== (bViews !== null)) {
      return aViews !== null ? -1 : 1;
    }
    return a.label.localeCompare(b.label);
  });

  return smallGroups.map((group) => {
    const dimLabel = DIMENSION_META[group.dimension].label.toLowerCase();
    const postWord = group.isAllReels
      ? group.reelCount === 1
        ? "Reel"
        : "Reels"
      : group.reelCount === 1
        ? "post"
        : "posts";
    const facts: string[] = [];
    if (group.metrics.medianViews !== null) {
      facts.push(`${formatWholeNumber(group.metrics.medianViews)} median views`);
    }
    if (group.metrics.totalEnquiries > 0) {
      facts.push(formatEnquiryCount(group.metrics.totalEnquiries));
    }
    const factClause = facts.length > 0 ? ` (${facts.join(", ")})` : "";
    const detail = appendSkewCaution(
      `Only ${group.reelCount} verified ${postWord} in ${group.label} (${dimLabel})${factClause}. Needs at least 3 verified posts before comparing against your usual results.`,
      group
    );
    return {
      id: `early-${group.dimension}-${group.key}`,
      category: "views_reach",
      dimension: group.dimension,
      groupKey: group.key,
      groupLabel: group.label,
      headline: `${group.label} — Too early to tell`,
      detail,
      evidenceLabel: group.evidenceLabel,
      isSkewedBySinglePost: group.outlierCheck.isSkewedBySinglePost,
      supportingPosts: group.supportingPosts.slice(0, 3),
    };
  });
}

function buildWhatCouldBeImproved(
  groups: Record<PatternDimensionKey, PatternDimensionSummary>,
  verifiedPostCount: number,
  unverifiedPostCount: number
): PatternInsightNote[] {
  const notes: PatternInsightNote[] = [];
  const coreEligible = CORE_DIMENSIONS.flatMap((dim) =>
    groups[dim].groups.filter((g) => g.isWinnerEligible)
  );

  // 1. High reach or save rate with 0 enquiries
  const zeroEnquiryCandidates = coreEligible
    .filter((g) => {
      if (g.metrics.totalEnquiries > 0) return false;
      const strongVsUsual =
        (g.vsUsual.reachDeltaPct !== null && g.vsUsual.reachDeltaPct >= 0) ||
        (g.vsUsual.viewsDeltaPct !== null && g.vsUsual.viewsDeltaPct >= 0) ||
        (g.vsUsual.saveRateDeltaPp !== null && g.vsUsual.saveRateDeltaPp >= 0);
      const strongAbsolute =
        (g.metrics.medianSaveRateByReach !== null &&
          g.metrics.medianSaveRateByReach >= 2) ||
        (g.metrics.medianReach !== null && g.metrics.medianReach > 0);
      return strongVsUsual || strongAbsolute;
    })
    .sort((a, b) => {
      // Prefer topic/opening over viewerAction, and above-usual signals first
      const aAbove =
        (a.vsUsual.saveRateDeltaPp ?? -1) >= 0 ||
        (a.vsUsual.reachDeltaPct ?? -1) >= 0;
      const bAbove =
        (b.vsUsual.saveRateDeltaPp ?? -1) >= 0 ||
        (b.vsUsual.reachDeltaPct ?? -1) >= 0;
      if (aAbove !== bAbove) return aAbove ? -1 : 1;
      const aIsTopic = a.dimension === "topic" ? 1 : 0;
      const bIsTopic = b.dimension === "topic" ? 1 : 0;
      if (aIsTopic !== bIsTopic) return bIsTopic - aIsTopic;
      return (
        (b.metrics.medianSaveRateByReach ?? -1) -
          (a.metrics.medianSaveRateByReach ?? -1) ||
        (b.metrics.medianReach ?? -1) - (a.metrics.medianReach ?? -1)
      );
    });

  const opportunityGroup = zeroEnquiryCandidates[0] ?? null;
  if (opportunityGroup) {
    const dimLabel = DIMENSION_META[opportunityGroup.dimension].label.toLowerCase();
    const statParts: string[] = [];
    if (opportunityGroup.metrics.medianReach !== null) {
      statParts.push(
        `median reach of ${formatWholeNumber(opportunityGroup.metrics.medianReach)}`
      );
    }
    if (opportunityGroup.metrics.medianSaveRateByReach !== null) {
      statParts.push(
        `${formatPct(opportunityGroup.metrics.medianSaveRateByReach)} save rate`
      );
    }
    const statClause = statParts.length > 0 ? ` (${statParts.join(", ")})` : "";
    notes.push({
      id: `improve-opportunity-${opportunityGroup.dimension}-${opportunityGroup.key}`,
      category: "opportunity",
      dimension: opportunityGroup.dimension,
      groupKey: opportunityGroup.key,
      groupLabel: opportunityGroup.label,
      headline: `${opportunityGroup.label} got attention, with 0 enquiries so far`,
      detail: `Across ${opportunityGroup.reelCount} verified ${opportunityGroup.isAllReels ? "Reels" : "posts"}${statClause}, the ${dimLabel} ${opportunityGroup.label} brought in 0 enquiries. Consider testing a clearer keyword comment or DM prompt.`,
      evidenceLabel: opportunityGroup.evidenceLabel,
      isSkewedBySinglePost: opportunityGroup.outlierCheck.isSkewedBySinglePost,
      supportingPosts: opportunityGroup.supportingPosts.slice(0, 3),
    });
  }

  // 2. Underperforming materially on BOTH Views (<= -15%) and Engagement/Save Rate
  const underperformingGroup =
    coreEligible
      .filter((g) => {
        const viewsLow =
          g.vsUsual.viewsDeltaPct !== null &&
          g.vsUsual.viewsDeltaPct <= UNDERPERFORMING_VIEWS_DELTA_PCT;
        const qualityLow =
          (g.vsUsual.engagementRateDeltaPp !== null &&
            g.vsUsual.engagementRateDeltaPp < 0) ||
          (g.vsUsual.saveRateDeltaPp !== null &&
            g.vsUsual.saveRateDeltaPp < 0);
        return viewsLow && qualityLow;
      })
      .sort(
        (a, b) =>
          (a.vsUsual.viewsDeltaPct ?? 0) - (b.vsUsual.viewsDeltaPct ?? 0)
      )[0] ?? null;

  if (underperformingGroup) {
    const dimLabel =
      DIMENSION_META[underperformingGroup.dimension].label.toLowerCase();
    const parts = [
      `views ${formatSignedPct(underperformingGroup.vsUsual.viewsDeltaPct as number)}`,
    ];
    if (
      underperformingGroup.vsUsual.engagementRateDeltaPp !== null &&
      underperformingGroup.vsUsual.engagementRateDeltaPp < 0
    ) {
      parts.push(
        `engagement ${formatSignedPp(underperformingGroup.vsUsual.engagementRateDeltaPp)}`
      );
    }
    if (
      underperformingGroup.vsUsual.saveRateDeltaPp !== null &&
      underperformingGroup.vsUsual.saveRateDeltaPp < 0
    ) {
      parts.push(
        `save rate ${formatSignedPp(underperformingGroup.vsUsual.saveRateDeltaPp)}`
      );
    }
    notes.push({
      id: `improve-underperforming-${underperformingGroup.dimension}-${underperformingGroup.key}`,
      category: "underperforming",
      dimension: underperformingGroup.dimension,
      groupKey: underperformingGroup.key,
      groupLabel: underperformingGroup.label,
      headline: `${underperformingGroup.label} trailed your usual post`,
      detail: `The ${dimLabel} ${underperformingGroup.label} sat below your usual benchmark on ${parts.join(" and ")}. Try a fresher opening or tighter angle before repeating it.`,
      evidenceLabel: underperformingGroup.evidenceLabel,
      isSkewedBySinglePost:
        underperformingGroup.outlierCheck.isSkewedBySinglePost,
      supportingPosts: underperformingGroup.supportingPosts.slice(0, 3),
    });
  }

  // 3. Single-post skew warning
  const skewedGroup =
    CORE_DIMENSIONS.flatMap((dim) => groups[dim].groups)
      .filter((g) => g.outlierCheck.isSkewedBySinglePost)
      .sort((a, b) => {
        if (a.isWinnerEligible !== b.isWinnerEligible) {
          return a.isWinnerEligible ? -1 : 1;
        }
        return (
          (b.outlierCheck.skewPostViews ?? 0) -
          (a.outlierCheck.skewPostViews ?? 0)
        );
      })[0] ?? null;

  if (skewedGroup && skewedGroup.outlierCheck.note) {
    notes.push({
      id: `improve-outlier-${skewedGroup.dimension}-${skewedGroup.key}`,
      category: "outlier_warning",
      dimension: skewedGroup.dimension,
      groupKey: skewedGroup.key,
      groupLabel: skewedGroup.label,
      headline: `${skewedGroup.label} relies heavily on one standout post`,
      detail: skewedGroup.outlierCheck.note,
      evidenceLabel: skewedGroup.evidenceLabel,
      isSkewedBySinglePost: true,
      supportingPosts: skewedGroup.supportingPosts.slice(0, 3),
    });
  }

  // 4. Optional-tag availability gap (or zero verified posts gap)
  if (verifiedPostCount === 0) {
    notes.push({
      id: "improve-gap-no-verified",
      category: "data_gap",
      dimension: null,
      groupKey: null,
      groupLabel: null,
      headline: "No verified posts available yet",
      detail:
        unverifiedPostCount > 0
          ? `${unverifiedPostCount} post${unverifiedPostCount === 1 ? " is" : "s are"} still waiting for review or linking to Studio. Unreviewed AI suggestions are excluded until you verify them.`
          : "Once you verify posts or link them to Studio, topic, opening, and viewer-action patterns will appear here.",
      evidenceLabel: "Too early to tell",
      isSkewedBySinglePost: false,
      supportingPosts: [],
    });
  } else {
    const gapDims = OPTIONAL_DIMENSIONS.filter(
      (dim) => groups[dim].unknownCount > 0
    );
    if (gapDims.length > 0) {
      const gapNames = gapDims.map((dim) =>
        DIMENSION_META[dim].label.toLowerCase()
      );
      const formattedList =
        gapNames.length === 1
          ? gapNames[0]
          : `${gapNames.slice(0, -1).join(", ")} and ${gapNames[gapNames.length - 1]}`;
      const allEmpty = gapDims.every((dim) => groups[dim].classifiedCount === 0);
      const detail = allEmpty
        ? `None of your ${verifiedPostCount} verified post${verifiedPostCount === 1 ? "" : "s"} include verified ${formattedList} yet, so those breakdowns stay hidden rather than guessed.`
        : `Some of your verified posts are missing verified ${formattedList}. Unverified or missing tags stay hidden rather than guessed.`;
      notes.push({
        id: "improve-gap-optional-tags",
        category: "data_gap",
        dimension: gapDims[0],
        groupKey: null,
        groupLabel: null,
        headline: allEmpty
          ? `Optional details not verified yet (${formattedList})`
          : `Partial verified coverage for ${formattedList}`,
        detail,
        evidenceLabel: `${verifiedPostCount} verified ${verifiedPostCount === 1 ? "post" : "posts"}`,
        isSkewedBySinglePost: false,
        supportingPosts: [],
      });
    }
  }

  return notes.slice(0, MAX_IMPROVEMENTS);
}

/**
 * Generates up to 4 deterministic, practical content experiments grounded strictly
 * in verified past posts without guaranteeing outcomes or duplicating (kind, pillar).
 */
export function buildPatternExperiments(
  groups: Record<PatternDimensionKey, PatternDimensionSummary>,
  summary: PatternSummaryStats,
  verifiedPosts: readonly PostPerformanceIntelligence[]
): PracticalExperimentSuggestion[] {
  if (verifiedPosts.length < 2) return [];
  const topicGroups = groups.topic.groups;
  if (topicGroups.length === 0) return [];

  const experiments: PracticalExperimentSuggestion[] = [];
  const seenKeys = new Set<string>();

  const addExperiment = (exp: PracticalExperimentSuggestion) => {
    if (experiments.length >= MAX_EXPERIMENTS) return;
    const dedupeKey = `${exp.kind}::${(exp.studioPrefill.pillar ?? "").toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    experiments.push(exp);
  };

  const getTopicPosts = (topic: PatternGroup): PostPerformanceIntelligence[] => {
    const idSet = new Set(topic.supportingPosts.map((p) => p.id));
    return verifiedPosts.filter((p) => idSet.has(p.id));
  };

  // 1. Repeat an enquiry-generating topic
  const enquiryTopic = [...topicGroups]
    .filter((t) => t.metrics.totalEnquiries >= 1)
    .sort((a, b) => {
      const aMulti = a.reelCount >= 2 ? 1 : 0;
      const bMulti = b.reelCount >= 2 ? 1 : 0;
      if (aMulti !== bMulti) return bMulti - aMulti;
      if (a.metrics.totalEnquiries !== b.metrics.totalEnquiries) {
        return b.metrics.totalEnquiries - a.metrics.totalEnquiries;
      }
      const aRate = a.metrics.totalEnquiries / Math.max(1, a.reelCount);
      const bRate = b.metrics.totalEnquiries / Math.max(1, b.reelCount);
      if (aRate !== bRate) return bRate - aRate;
      if (a.metrics.highIntentEnquiries !== b.metrics.highIntentEnquiries) {
        return b.metrics.highIntentEnquiries - a.metrics.highIntentEnquiries;
      }
      return (b.metrics.medianViews ?? -1) - (a.metrics.medianViews ?? -1);
    })[0];

  if (enquiryTopic) {
    const leadSupporting = [...enquiryTopic.supportingPosts].sort(
      (a, b) =>
        b.attributedLeadCount - a.attributedLeadCount ||
        (b.views ?? -1) - (a.views ?? -1)
    );
    const highIntentNote =
      enquiryTopic.metrics.highIntentEnquiries > 0
        ? ` (${enquiryTopic.metrics.highIntentEnquiries} high-intent)`
        : "";
    const skewNote = enquiryTopic.outlierCheck.isSkewedBySinglePost
      ? " One standout post pulled views higher, so repeat the core question rather than copying one viral line."
      : "";

    addExperiment({
      id: `exp-repeat-enquiry-${enquiryTopic.key}`,
      kind: "repeat_enquiry_topic",
      badgeLabel: "Build on enquiries",
      title: `Make another Reel about ${enquiryTopic.label}`,
      whatToCreate: `Create a fresh Reel covering one specific question or example inside ${enquiryTopic.label}.`,
      whySuggested: `${enquiryTopic.label} generated ${formatEnquiryCount(enquiryTopic.metrics.totalEnquiries)}${highIntentNote} across ${enquiryTopic.reelCount} verified ${enquiryTopic.isAllReels ? "Reels" : "posts"}.${skewNote}`,
      whatToChangeOrTest:
        "Keep the same core topic and clear closing step while sharing a new real-world example or common pitfall.",
      whatToObserve:
        "Enquiries generated, high-intent replies, and save rate compared with your earlier posts on this topic.",
      supportingPosts: leadSupporting.slice(0, 3),
      disclaimer: EXPERIMENT_DISCLAIMER,
      studioPrefill: {
        topic: `Fresh practical angle on ${enquiryTopic.label}`,
        pillar: enquiryTopic.key,
        objective:
          "Turn viewer interest on this topic into genuine questions or enquiries",
        accountId: summary.activeAccountId,
      },
    });
  }

  // 2. Test a fresh opening on a high-save / high-reach topic
  const eligibleTopics = topicGroups.filter((t) => t.isWinnerEligible);
  const openingTopicPool =
    eligibleTopics.length > 0 ? eligibleTopics : topicGroups;
  const openingTopic = [...openingTopicPool].sort((a, b) => {
    const aSave = a.metrics.medianSaveRateByReach;
    const bSave = b.metrics.medianSaveRateByReach;
    if (aSave !== null && bSave !== null && aSave !== bSave) {
      return bSave - aSave;
    }
    if ((aSave !== null) !== (bSave !== null)) {
      return aSave !== null ? -1 : 1;
    }
    const aReach = a.metrics.medianReach;
    const bReach = b.metrics.medianReach;
    if (aReach !== null && bReach !== null && aReach !== bReach) {
      return bReach - aReach;
    }
    return (b.metrics.medianViews ?? -1) - (a.metrics.medianViews ?? -1);
  })[0];

  if (openingTopic) {
    const topicPosts = getTopicPosts(openingTopic);
    const hookCounts = new Map<string, number>();
    for (const post of topicPosts) {
      const hook = cleanText(post.classification.verifiedHookPattern);
      if (hook) {
        hookCounts.set(hook, (hookCounts.get(hook) ?? 0) + 1);
      }
    }
    const candidateHooks: Array<"question" | "demo_first" | "contrarian"> = [
      "question",
      "demo_first",
      "contrarian",
    ];
    const chosenHook = [...candidateHooks].sort(
      (a, b) =>
        (hookCounts.get(a) ?? 0) - (hookCounts.get(b) ?? 0) ||
        candidateHooks.indexOf(a) - candidateHooks.indexOf(b)
    )[0];
    const chosenHookLabel = HOOK_PATTERN_LABELS[chosenHook];
    const usedCount = hookCounts.get(chosenHook) ?? 0;

    const perfParts: string[] = [];
    if (openingTopic.metrics.medianSaveRateByReach !== null) {
      perfParts.push(
        `${formatPct(openingTopic.metrics.medianSaveRateByReach)} median save rate`
      );
    }
    if (openingTopic.metrics.medianReach !== null) {
      perfParts.push(
        `${formatWholeNumber(openingTopic.metrics.medianReach)} median reach`
      );
    } else if (openingTopic.metrics.medianViews !== null) {
      perfParts.push(
        `${formatWholeNumber(openingTopic.metrics.medianViews)} median views`
      );
    }
    const perfClause =
      perfParts.length > 0 ? ` (${perfParts.join(", ")})` : "";

    addExperiment({
      id: `exp-new-opening-${openingTopic.key}-${chosenHook}`,
      kind: "test_new_opening",
      badgeLabel: "Test a new opening",
      title: `Try a ${chosenHookLabel} on ${openingTopic.label}`,
      whatToCreate: `Film a focused Reel on ${openingTopic.label} that opens with a ${chosenHookLabel.toLowerCase()} in the first 3 seconds.`,
      whySuggested: `${openingTopic.label} has ${openingTopic.reelCount} verified ${openingTopic.isAllReels ? "Reels" : "posts"}${perfClause}, and you have used ${chosenHookLabel} ${usedCount === 0 ? "0 times" : `${usedCount} time${usedCount === 1 ? "" : "s"}`} on it so far.`,
      whatToChangeOrTest: `Keep the core topic and closing prompt steady — change only the opening line to a ${chosenHookLabel.toLowerCase()}.`,
      whatToObserve:
        "Average watch time (for Reels), views, and save rate compared with your previous posts on this topic.",
      supportingPosts: openingTopic.supportingPosts.slice(0, 3),
      disclaimer: EXPERIMENT_DISCLAIMER,
      studioPrefill: {
        topic: `${openingTopic.label} (${chosenHookLabel} test)`,
        pillar: openingTopic.key,
        objective: `Test a ${chosenHookLabel.toLowerCase()} opening on a topic your audience already saves or watches`,
        accountId: summary.activeAccountId,
      },
    });
  }

  // 3. Turn an educational/problem topic into a live demo walkthrough
  const explainerHooks = new Set(["problem_callout", "direct_howto", "statement"]);
  const demoCandidate = [...topicGroups]
    .filter((topic) => {
      const topicPosts = getTopicPosts(topic);
      const hasExplainer = topicPosts.some(
        (p) =>
          p.classification.verifiedHookPattern !== null &&
          explainerHooks.has(p.classification.verifiedHookPattern)
      );
      const demoCount = topicPosts.filter(
        (p) => p.classification.verifiedHookPattern === "demo_first"
      ).length;
      return hasExplainer || demoCount === 0;
    })
    .sort((a, b) => {
      // Prefer a different topic from openingTopic when multiple strong options exist
      const aDiff = openingTopic && a.key !== openingTopic.key ? 1 : 0;
      const bDiff = openingTopic && b.key !== openingTopic.key ? 1 : 0;
      if (aDiff !== bDiff) return bDiff - aDiff;
      const aMulti = a.reelCount >= 2 ? 1 : 0;
      const bMulti = b.reelCount >= 2 ? 1 : 0;
      if (aMulti !== bMulti) return bMulti - aMulti;
      return (
        (b.metrics.medianSaveRateByReach ?? -1) -
          (a.metrics.medianSaveRateByReach ?? -1) ||
        (b.metrics.medianViews ?? -1) - (a.metrics.medianViews ?? -1)
      );
    })[0];

  if (demoCandidate) {
    const topicPosts = getTopicPosts(demoCandidate);
    const explainerPosts = topicPosts.filter(
      (p) =>
        p.classification.verifiedHookPattern !== null &&
        explainerHooks.has(p.classification.verifiedHookPattern)
    );
    const demoCount = topicPosts.filter(
      (p) => p.classification.verifiedHookPattern === "demo_first"
    ).length;

    const demoSupporting =
      explainerPosts.length > 0
        ? sortSupportingPosts(explainerPosts.map(toSupportingPost)).slice(0, 3)
        : demoCandidate.supportingPosts.slice(0, 3);

    const whyDetail =
      explainerPosts.length > 0
        ? `${explainerPosts.length} of ${demoCandidate.reelCount} verified ${demoCandidate.isAllReels ? "Reels" : "posts"} on ${demoCandidate.label} used problem, how-to, or statement openings while ${demoCount === 0 ? "none opened with a live result first" : `only ${demoCount} opened with a demo first`}.`
        : `${demoCandidate.label} hasn't been tested with a result-first demo walkthrough yet across your ${demoCandidate.reelCount} verified ${demoCandidate.isAllReels ? "Reels" : "posts"}.`;

    addExperiment({
      id: `exp-demo-${demoCandidate.key}`,
      kind: "turn_into_demo",
      badgeLabel: "Show, don't just tell",
      title: `Turn ${demoCandidate.label} into a live demo walkthrough`,
      whatToCreate: `Record a screen or live walkthrough showing ${demoCandidate.label} working step by step, starting from the finished result.`,
      whySuggested: whyDetail,
      whatToChangeOrTest:
        "Show the outcome or live screen in the first frame instead of explaining the idea verbally before demonstrating it.",
      whatToObserve:
        "Save rate, share rate, and average watch time compared with explanation-only posts on this topic.",
      supportingPosts: demoSupporting,
      disclaimer: EXPERIMENT_DISCLAIMER,
      studioPrefill: {
        topic: `Live demo walkthrough: ${demoCandidate.label}`,
        pillar: demoCandidate.key,
        objective:
          "Show the workflow in action from the first frame to make the takeaway immediately useful",
        accountId: summary.activeAccountId,
      },
    });
  }

  // 4. Test an enquiry-oriented Viewer Action on a high-interest topic
  const passiveCtas = new Set(["link_in_bio", "save_share", "none"]);
  const ctaCandidate = [...topicGroups]
    .filter((topic) => {
      if (topic.reelCount < 2) return false;
      const hasInterestSignal =
        topic.metrics.medianReach !== null ||
        topic.metrics.medianSaveRateByReach !== null ||
        topic.metrics.medianViews !== null;
      if (!hasInterestSignal) return false;
      const topicPosts = getTopicPosts(topic);
      const usedPassive = topicPosts.some(
        (p) =>
          p.classification.verifiedCtaType !== null &&
          passiveCtas.has(p.classification.verifiedCtaType)
      );
      return topic.metrics.totalEnquiries === 0 || usedPassive;
    })
    .sort((a, b) => {
      const aZero = a.metrics.totalEnquiries === 0 ? 1 : 0;
      const bZero = b.metrics.totalEnquiries === 0 ? 1 : 0;
      if (aZero !== bZero) return bZero - aZero;
      return (
        (b.metrics.medianSaveRateByReach ?? -1) -
          (a.metrics.medianSaveRateByReach ?? -1) ||
        (b.metrics.medianReach ?? -1) - (a.metrics.medianReach ?? -1) ||
        (b.metrics.medianViews ?? -1) - (a.metrics.medianViews ?? -1)
      );
    })[0];

  if (ctaCandidate) {
    const topicPosts = getTopicPosts(ctaCandidate);
    const ctaCounts = new Map<string, number>();
    for (const post of topicPosts) {
      const cta = cleanText(post.classification.verifiedCtaType);
      if (cta) {
        ctaCounts.set(cta, (ctaCounts.get(cta) ?? 0) + 1);
      }
    }
    const suggestedCta: "keyword_comment" | "dm_inquiry" =
      (ctaCounts.get("keyword_comment") ?? 0) <=
      (ctaCounts.get("dm_inquiry") ?? 0)
        ? "keyword_comment"
        : "dm_inquiry";
    const suggestedCtaLabel = CTA_TYPE_LABELS[suggestedCta];

    const passiveLabelsUsed = [...ctaCounts.keys()]
      .filter((k) => passiveCtas.has(k))
      .map(
        (k) => CTA_TYPE_LABELS[k as keyof typeof CTA_TYPE_LABELS] ?? humanizeKey(k)
      );

    const interestParts: string[] = [];
    if (ctaCandidate.metrics.medianReach !== null) {
      interestParts.push(
        `${formatWholeNumber(ctaCandidate.metrics.medianReach)} median reach`
      );
    }
    if (ctaCandidate.metrics.medianSaveRateByReach !== null) {
      interestParts.push(
        `${formatPct(ctaCandidate.metrics.medianSaveRateByReach)} save rate`
      );
    }
    const interestClause =
      interestParts.length > 0 ? ` (${interestParts.join(", ")})` : "";
    const ctaClause =
      passiveLabelsUsed.length > 0
        ? ` Past posts used ${passiveLabelsUsed.join(", ")}.`
        : "";

    addExperiment({
      id: `exp-cta-${ctaCandidate.key}-${suggestedCta}`,
      kind: "test_enquiry_cta",
      badgeLabel: "Test an enquiry prompt",
      title: `Add a ${suggestedCtaLabel} to ${ctaCandidate.label}`,
      whatToCreate: `Publish a helpful Reel on ${ctaCandidate.label} that ends with one clear ${suggestedCtaLabel.toLowerCase()}.`,
      whySuggested: `${ctaCandidate.label} had solid viewer interest across ${ctaCandidate.reelCount} verified ${ctaCandidate.isAllReels ? "Reels" : "posts"}${interestClause} with ${formatEnquiryCount(ctaCandidate.metrics.totalEnquiries)} so far.${ctaClause}`,
      whatToChangeOrTest: `Keep the topic and visual style familiar, and change only the closing call-to-action to a direct ${suggestedCtaLabel.toLowerCase()}.`,
      whatToObserve:
        "Enquiries generated, comment rate, and whether high-intent followers reply after this change.",
      supportingPosts: ctaCandidate.supportingPosts.slice(0, 3),
      disclaimer: EXPERIMENT_DISCLAIMER,
      studioPrefill: {
        topic: `${ctaCandidate.label} with ${suggestedCtaLabel.toLowerCase()}`,
        pillar: ctaCandidate.key,
        objective: `Test whether a clear ${suggestedCtaLabel.toLowerCase()} turns viewer interest into genuine enquiries`,
        accountId: summary.activeAccountId,
      },
    });
  }

  return experiments.slice(0, MAX_EXPERIMENTS);
}

/**
 * Discovers verified-only content patterns across 6 dimensions and generates
 * practical experiment suggestions with strict null preservation, sample-size
 * guardrails, single-post outlier checks, and account isolation.
 */
export function discoverContentPatterns(
  data: PerformanceIntelligenceData,
  options: PatternDiscoveryOptions = {}
): ContentPatternDiscoveryResult {
  const requestedAccountId = cleanText(options.accountId);
  const effectiveAccountFilter =
    requestedAccountId && requestedAccountId !== "all"
      ? requestedAccountId
      : null;

  const scopedPosts = effectiveAccountFilter
    ? data.posts.filter((p) => p.accountId === effectiveAccountFilter)
    : data.posts;

  const verifiedPosts = scopedPosts.filter(
    (p) => p.classification.verified === true
  );
  const unverifiedPostCount = scopedPosts.length - verifiedPosts.length;

  const accountIds = [...new Set(scopedPosts.map((p) => p.accountId))].sort();
  const isMultiAccountScope = accountIds.length > 1;
  const activeAccountId = effectiveAccountFilter
    ? effectiveAccountFilter
    : accountIds.length === 1
      ? accountIds[0]
      : null;

  const baseline = resolveBaselineMetrics({
    accountIds,
    isMultiAccountScope,
    accountPeerBaselines: data.accountPeerBaselines,
    verifiedPosts,
  });

  const scopeLimitationNote = isMultiAccountScope
    ? "Multiple accounts are selected together, so comparisons use a combined median across verified posts. Filter to a single account for clean single-creator baselines."
    : null;

  const groups: Record<PatternDimensionKey, PatternDimensionSummary> = {
    topic: buildDimensionSummary("topic", verifiedPosts, baseline),
    openingStyle: buildDimensionSummary("openingStyle", verifiedPosts, baseline),
    viewerAction: buildDimensionSummary("viewerAction", verifiedPosts, baseline),
    videoStyle: buildDimensionSummary("videoStyle", verifiedPosts, baseline),
    spokenLanguage: buildDimensionSummary(
      "spokenLanguage",
      verifiedPosts,
      baseline
    ),
    contentLength: buildDimensionSummary("contentLength", verifiedPosts, baseline),
  };

  const summary: PatternSummaryStats = {
    totalPostsInScope: scopedPosts.length,
    verifiedPostCount: verifiedPosts.length,
    unverifiedPostCount,
    accountIds,
    activeAccountId,
    isMultiAccountScope,
    scopeLimitationNote,
    baseline,
    causationDisclosure: CAUSATION_DISCLOSURE,
    totalEnquiriesAcrossVerified: verifiedPosts.reduce(
      (acc, p) => acc + p.business.attributedLeadCount,
      0
    ),
    verifiedPostsWithEnquiries: verifiedPosts.filter(
      (p) => p.business.attributedLeadCount > 0
    ).length,
  };

  const whatsWorking = buildWhatsWorking(groups);
  const earlySignals = buildEarlySignals(groups);
  const whatCouldBeImproved = buildWhatCouldBeImproved(
    groups,
    verifiedPosts.length,
    unverifiedPostCount
  );
  const experiments = buildPatternExperiments(groups, summary, verifiedPosts);

  return {
    summary,
    groups,
    whatsWorking,
    earlySignals,
    whatCouldBeImproved,
    experiments,
    causationDisclosure: CAUSATION_DISCLOSURE,
  };
}
