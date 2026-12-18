import { db } from "@/lib/db";
import { isDemoAccount, isRealAccount } from "@/lib/accounts/account-mode";
import type { ScopedAccountSummary } from "@/lib/analytics/queries";
import { parseStagedAiSuggestion } from "@/lib/intelligence/classification-constants";
import {
  parseBriefJson,
  parsePublishingAssetsJson,
  parseScriptPackageJson,
} from "@/lib/studio/schema";
import {
  CANONICAL_FORMAT_LABELS,
  POST_AGE_BUCKET_LABELS,
  SAMPLE_CONFIDENCE_DISCLOSURE,
  compareMetricToPeerMedian,
  computeAverage,
  computeCommentRateByReach,
  computeEngagementRateByReach,
  computeMedianBaseline,
  computePostAgeInfo,
  computeSaveRateByReach,
  computeShareRateByReach,
  computeViewsPerReachedAccount,
  getSampleConfidenceTier,
  getTotalInteractionsDetails,
  normalizeCanonicalFormat,
  parseMetricStatusJson,
  type CanonicalFormat,
  type MetricPeerComparison,
  type MetricSourceKind,
  type MetricStatusCode,
  type PostAgeInfo,
  type SampleConfidenceTier,
} from "@/lib/intelligence/performance-metrics";

export type PerformanceDateRange = "7d" | "30d" | "90d" | "all";

export interface PerformanceIntelligenceFilters {
  range?: PerformanceDateRange;
  accountId?: string | null;
  verifiedPillar?: string | null;
  verifiedFormat?: string | null;
  verifiedLanguage?: string | null;
  now?: Date;
}

export type ClassificationResolutionSource =
  | "master_synced"
  | "manual"
  | "staged_ai"
  | "unverified_ai"
  | "unclassified";

export interface ResolvedPostClassification {
  verified: boolean;
  source: ClassificationResolutionSource;
  verifiedPillar: string | null;
  verifiedFormat: string | null;
  verifiedLanguage: string | null;
  verifiedTone: string | null;
  verifiedHookPattern: string | null;
  verifiedCtaType: string | null;
  hookText: string | null;
  ctaText: string | null;
  durationSec: number | null;
  hasStagedAiSuggestion: boolean;
  aiConfidence: number | null;
}

export interface PostDiscoveryIntelligence {
  views: number | null;
  reach: number | null;
  viewsPerReachedAccount: number | null;
  viewsComparison: MetricPeerComparison;
  reachComparison: MetricPeerComparison;
  viewsPerReachedAccountComparison: MetricPeerComparison;
  ageMatchedViews: MetricPeerComparison;
  ageMatchedReach: MetricPeerComparison;
  ageMatchedSampleCount: number;
  ageMatchedAvailable: boolean;
  ageLimitationNote: string | null;
}

export interface PostEngagementIntelligence {
  likes: number | null;
  comments: number | null;
  totalInteractions: number | null;
  totalInteractionsSource: MetricSourceKind | null;
  engagementRateByReach: number | null;
  commentRateByReach: number | null;
  engagementRateByReachComparison: MetricPeerComparison;
  totalInteractionsComparison: MetricPeerComparison;
  likesComparison: MetricPeerComparison;
  commentsComparison: MetricPeerComparison;
  commentRateByReachComparison: MetricPeerComparison;
}

export interface PostResonanceIntelligence {
  saves: number | null;
  shares: number | null;
  saveRateByReach: number | null;
  shareRateByReach: number | null;
  avgWatchTimeMs: number | null;
  totalWatchTimeMs: number | null;
  watchTimeSupported: boolean;
  completionRateSupported: false;
  saveRateByReachComparison: MetricPeerComparison;
  shareRateByReachComparison: MetricPeerComparison;
  savesComparison: MetricPeerComparison;
  sharesComparison: MetricPeerComparison;
  avgWatchTimeMsComparison: MetricPeerComparison;
}

export interface AttributedLeadSummary {
  id: string;
  contentId: string;
  interactionId: string | null;
  conversationId: string | null;
  platform: string;
  intent: string | null;
  stage: string;
  status: string;
  score: number;
  scoreFactors: string[];
  audienceMember: {
    id: string;
    username: string | null;
    displayName: string | null;
  } | null;
  createdAt: string;
}

export interface PostBusinessIntelligence {
  attributedLeadCount: number;
  highIntentLeadCount: number;
  avgLeadScore: number | null;
  maxLeadScore: number | null;
  leadStatusDistribution: Array<{ status: string; count: number }>;
  leadIntentDistribution: Array<{ intent: string; count: number }>;
  leads: AttributedLeadSummary[];
  leadCountComparison: MetricPeerComparison;
}

export interface PostPerformanceIntelligence {
  id: string;
  accountId: string;
  accountUsername: string;
  platform: string;
  platformContentId: string;
  contentType: string;
  mediaProductType: string | null;
  canonicalFormat: CanonicalFormat;
  canonicalFormatLabel: string;
  title: string | null;
  caption: string | null;
  url: string | null;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  isStandalone: boolean;
  masterContentId: string | null;
  masterContentTitle: string | null;
  snapshotStatus: string | null;
  snapshotCapturedAt: string | null;
  snapshotErrorMessage: string | null;
  metricStatus: Partial<Record<string, MetricStatusCode>>;
  ageInfo: PostAgeInfo;
  classification: ResolvedPostClassification;
  discovery: PostDiscoveryIntelligence;
  engagement: PostEngagementIntelligence;
  resonance: PostResonanceIntelligence;
  business: PostBusinessIntelligence;
  limitations: string[];
}

export interface FormatMetricBaseline {
  median: number | null;
  sampleCount: number;
  confidenceTier: SampleConfidenceTier;
}

export interface AccountFormatBaseline {
  accountId: string;
  accountUsername: string;
  canonicalFormat: CanonicalFormat;
  canonicalFormatLabel: string;
  totalPosts: number;
  metrics: {
    views: FormatMetricBaseline;
    reach: FormatMetricBaseline;
    viewsPerReachedAccount: FormatMetricBaseline;
    engagementRateByReach: FormatMetricBaseline;
    saveRateByReach: FormatMetricBaseline;
    shareRateByReach: FormatMetricBaseline;
    totalInteractions: FormatMetricBaseline;
    avgWatchTimeMs: FormatMetricBaseline;
    attributedLeadCount: FormatMetricBaseline;
  };
}

export interface ClassificationCoverage {
  totalPosts: number;
  verifiedCount: number;
  masterSyncedCount: number;
  manualVerifiedCount: number;
  unverifiedCount: number;
  stagedAiCount: number;
  unverifiedAiCount: number;
  unclassifiedCount: number;
  verifiedPct: number | null;
}

export interface VerifiedFilterOptions {
  pillars: string[];
  editorialFormats: string[];
  languages: string[];
}

export interface DimensionSummaryPanels {
  discovery: {
    postCount: number;
    viewsCoverage: { withData: number; total: number };
    reachCoverage: { withData: number; total: number };
    totalViews: number | null;
    medianViews: number | null;
    avgViews: number | null;
    medianReach: number | null;
    avgReach: number | null;
    medianViewsPerReachedAccount: number | null;
    confidenceTier: SampleConfidenceTier;
    disclosure: string;
  };
  engagement: {
    postCount: number;
    coverage: { withData: number; total: number };
    totalInteractions: number | null;
    medianTotalInteractions: number | null;
    medianEngagementRateByReach: number | null;
    avgEngagementRateByReach: number | null;
    medianCommentRateByReach: number | null;
    totalLikes: number | null;
    totalComments: number | null;
    confidenceTier: SampleConfidenceTier;
    disclosure: string;
  };
  resonance: {
    postCount: number;
    coverage: {
      withSaveRate: number;
      withShareRate: number;
      withWatchTime: number;
      total: number;
    };
    totalSaves: number | null;
    totalShares: number | null;
    medianSaveRateByReach: number | null;
    medianShareRateByReach: number | null;
    avgSaveRateByReach: number | null;
    avgShareRateByReach: number | null;
    medianAvgWatchTimeMs: number | null;
    confidenceTier: SampleConfidenceTier;
    disclosure: string;
  };
  business: {
    postCount: number;
    postsWithAttributedLeads: number;
    totalAttributedLeads: number;
    highIntentLeadCount: number;
    avgLeadScore: number | null;
    maxLeadScore: number | null;
    leadStatusDistribution: Array<{ status: string; count: number }>;
    leadIntentDistribution: Array<{ intent: string; count: number }>;
    disclosure: string;
  };
}

export interface AccountSnapshotSeparationDisclosure {
  accountDailySnapshotCount: number;
  accountPeriodSnapshotCount: number;
  combinedWithMediaMetrics: false;
  note: string;
}

export interface PerformanceIntelligenceData {
  range: PerformanceDateRange;
  activeAccountIds: string[];
  posts: PostPerformanceIntelligence[];
  dimensionSummaries: DimensionSummaryPanels;
  classificationCoverage: ClassificationCoverage;
  verifiedFilterOptions: VerifiedFilterOptions;
  accountPeerBaselines: AccountFormatBaseline[];
  accountSnapshotSeparation: AccountSnapshotSeparationDisclosure;
  globalLimitations: string[];
}

interface RawPostCandidate {
  id: string;
  accountId: string;
  accountUsername: string;
  platform: string;
  platformContentId: string;
  contentType: string;
  mediaProductType: string | null;
  canonicalFormat: CanonicalFormat;
  title: string | null;
  caption: string | null;
  url: string | null;
  thumbnailUrl: string | null;
  publishedAtDate: Date | null;
  publishedAt: string | null;
  isStandalone: boolean;
  masterContentId: string | null;
  masterContentTitle: string | null;
  snapshotStatus: string | null;
  snapshotCapturedAt: string | null;
  snapshotErrorMessage: string | null;
  hasLatestFallbackMismatch: boolean;
  metricStatus: Partial<Record<string, MetricStatusCode>>;
  effectiveStatusByMetric: {
    views: MetricStatusCode | null;
    reach: MetricStatusCode | null;
    likes: MetricStatusCode | null;
    comments: MetricStatusCode | null;
    saves: MetricStatusCode | null;
    shares: MetricStatusCode | null;
    totalInteractions: MetricStatusCode | null;
    avgWatchTimeMs: MetricStatusCode | null;
    viewsPerReachedAccount: MetricStatusCode | null;
    engagementRateByReach: MetricStatusCode | null;
    saveRateByReach: MetricStatusCode | null;
    shareRateByReach: MetricStatusCode | null;
    commentRateByReach: MetricStatusCode | null;
  };
  ageInfo: PostAgeInfo;
  classification: ResolvedPostClassification;
  views: number | null;
  reach: number | null;
  viewsPerReachedAccount: number | null;
  likes: number | null;
  comments: number | null;
  saves: number | null;
  shares: number | null;
  totalInteractions: number | null;
  totalInteractionsSource: MetricSourceKind | null;
  engagementRateByReach: number | null;
  commentRateByReach: number | null;
  saveRateByReach: number | null;
  shareRateByReach: number | null;
  avgWatchTimeMs: number | null;
  totalWatchTimeMs: number | null;
  attributedLeadCount: number;
  highIntentLeadCount: number;
  avgLeadScore: number | null;
  maxLeadScore: number | null;
  leadStatusDistribution: Array<{ status: string; count: number }>;
  leadIntentDistribution: Array<{ intent: string; count: number }>;
  leads: AttributedLeadSummary[];
  hasRetentionExpiredMetric: boolean;
  hasPermissionDeniedMetric: boolean;
  hasPendingMetric: boolean;
  hasErrorMetric: boolean;
  hasMissingSnapshot: boolean;
}

function cleanText(val: string | null | undefined): string | null {
  if (val === null || val === undefined) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseJsonObjectSafe(
  raw: string | null | undefined
): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function extractMasterBriefFields(briefJson: string | null): {
  language: string | null;
  tone: string | null;
  targetDurationSec: number | null;
} {
  const strict = parseBriefJson(briefJson);
  if (strict) {
    return {
      language: strict.language,
      tone: strict.tone,
      targetDurationSec: strict.targetDurationSec,
    };
  }
  const obj = parseJsonObjectSafe(briefJson);
  if (!obj) {
    return { language: null, tone: null, targetDurationSec: null };
  }
  const language =
    typeof obj.language === "string" ? cleanText(obj.language) : null;
  const tone = typeof obj.tone === "string" ? cleanText(obj.tone) : null;
  const targetDurationSec =
    typeof obj.targetDurationSec === "number" &&
    Number.isFinite(obj.targetDurationSec) &&
    obj.targetDurationSec > 0
      ? Math.round(obj.targetDurationSec)
      : null;
  return { language, tone, targetDurationSec };
}

function extractMasterHook(
  scriptPackageJson: string | null,
  fallbackHook: string | null
): string | null {
  const strict = parseScriptPackageJson(scriptPackageJson);
  const fromStrict = strict?.sections.find((s) => s.key === "hook")?.text;
  if (cleanText(fromStrict)) return cleanText(fromStrict);

  const obj = parseJsonObjectSafe(scriptPackageJson);
  if (obj && Array.isArray(obj.sections)) {
    const hookSection = obj.sections.find(
      (s): s is Record<string, unknown> =>
        Boolean(s) && typeof s === "object" && (s as { key?: unknown }).key === "hook"
    );
    if (hookSection && typeof hookSection.text === "string") {
      const text = cleanText(hookSection.text);
      if (text) return text;
    }
  }
  return cleanText(fallbackHook);
}

function extractMasterCta(
  publishingAssetsJson: string | null,
  fallbackCta: string | null
): string | null {
  const strict = parsePublishingAssetsJson(publishingAssetsJson);
  if (cleanText(strict?.primaryCta)) return cleanText(strict?.primaryCta);

  const obj = parseJsonObjectSafe(publishingAssetsJson);
  if (obj && typeof obj.primaryCta === "string") {
    const text = cleanText(obj.primaryCta);
    if (text) return text;
  }
  return cleanText(fallbackCta);
}

function parseScoreFactorsJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function getRangeStart(range: PerformanceDateRange, now: Date): Date | null {
  const days =
    range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;
  if (days === null) return null;
  return new Date(now.getTime() - days * 86_400_000);
}

function sumOptionalNumbers(
  values: ReadonlyArray<number | null>
): number | null {
  const valid = values.filter(
    (v): v is number => v !== null && Number.isFinite(v)
  );
  if (valid.length === 0) return null;
  return valid.reduce((acc, n) => acc + n, 0);
}

function buildCountDistribution<T extends string>(
  items: ReadonlyArray<string>,
  keyName: T
): Array<{ [K in T]: string } & { count: number }> {
  const counts = new Map<string, number>();
  for (const val of items) {
    counts.set(val, (counts.get(val) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(
      ([key, count]) =>
        ({ [keyName]: key, count }) as { [K in T]: string } & { count: number }
    );
}

function inferNullMetricStatus(
  explicitStatus: MetricStatusCode | undefined,
  snapshotStatus: string | null,
  isPresent: boolean,
  isWatchTimeOnNonReel = false
): MetricStatusCode | null {
  if (explicitStatus) return explicitStatus;
  if (isPresent) return "ok";
  if (isWatchTimeOnNonReel) return "unsupported";
  if (!snapshotStatus) return null;
  if (snapshotStatus === "pending_processing") return "null_pending";
  if (snapshotStatus === "permission_missing") return "permission_denied";
  if (snapshotStatus === "error") return "error";
  if (snapshotStatus === "unavailable") return "error";
  return null;
}

function combineRateMetricStatus(
  rateValue: number | null,
  numeratorStatus: MetricStatusCode | null,
  denominatorStatus: MetricStatusCode | null
): MetricStatusCode | null {
  if (rateValue !== null) return "ok";
  const priority: MetricStatusCode[] = [
    "permission_denied",
    "retention_expired",
    "unsupported",
    "null_pending",
    "threshold_unmet",
    "error",
  ];
  for (const code of priority) {
    if (numeratorStatus === code || denominatorStatus === code) {
      return code;
    }
  }
  return null;
}

/**
 * Resolves post classification strictly using verified-only precedence:
 * 1. Linked `MasterContent`
 * 2. Standalone `ContentClassification` with `manuallyVerified === true`
 * 3. Unverified / staged AI / unclassified -> all verified* fields strictly `null`.
 */
export function resolveVerifiedClassification(params: {
  contentDuration: number | null;
  masterContent: {
    contentPillar: string | null;
    format: string;
    hook: string | null;
    cta: string | null;
    briefJson: string | null;
    scriptPackageJson: string | null;
    publishingAssetsJson: string | null;
  } | null;
  classification: {
    pillar: string | null;
    editorialFormat: string | null;
    language: string | null;
    tone: string | null;
    hookText: string | null;
    hookPattern: string | null;
    ctaText: string | null;
    ctaType: string | null;
    aiConfidence: number | null;
    aiSuggestionJson: string | null;
    manuallyVerified: boolean;
  } | null;
}): ResolvedPostClassification {
  const { contentDuration, masterContent, classification } = params;
  const stagedAi = parseStagedAiSuggestion(classification?.aiSuggestionJson);

  if (masterContent) {
    const brief = extractMasterBriefFields(masterContent.briefJson);
    const masterHook = extractMasterHook(
      masterContent.scriptPackageJson,
      masterContent.hook
    );
    const masterCta = extractMasterCta(
      masterContent.publishingAssetsJson,
      masterContent.cta
    );
    const manualFallback = classification?.manuallyVerified
      ? classification
      : null;

    return {
      verified: true,
      source: "master_synced",
      verifiedPillar:
        cleanText(masterContent.contentPillar) ??
        cleanText(manualFallback?.pillar),
      verifiedFormat:
        cleanText(masterContent.format) ??
        cleanText(manualFallback?.editorialFormat),
      verifiedLanguage:
        brief.language ?? cleanText(manualFallback?.language),
      verifiedTone: brief.tone ?? cleanText(manualFallback?.tone),
      verifiedHookPattern: cleanText(manualFallback?.hookPattern),
      verifiedCtaType: cleanText(manualFallback?.ctaType),
      hookText: masterHook ?? cleanText(manualFallback?.hookText),
      ctaText: masterCta ?? cleanText(manualFallback?.ctaText),
      durationSec: brief.targetDurationSec ?? contentDuration ?? null,
      hasStagedAiSuggestion: Boolean(stagedAi && !classification?.manuallyVerified),
      aiConfidence: classification?.aiConfidence ?? null,
    };
  }

  if (classification?.manuallyVerified === true) {
    return {
      verified: true,
      source: "manual",
      verifiedPillar: cleanText(classification.pillar),
      verifiedFormat: cleanText(classification.editorialFormat),
      verifiedLanguage: cleanText(classification.language),
      verifiedTone: cleanText(classification.tone),
      verifiedHookPattern: cleanText(classification.hookPattern),
      verifiedCtaType: cleanText(classification.ctaType),
      hookText: cleanText(classification.hookText),
      ctaText: cleanText(classification.ctaText),
      durationSec: contentDuration ?? null,
      hasStagedAiSuggestion: false,
      aiConfidence: classification.aiConfidence ?? null,
    };
  }

  const clsHasAnyField = Boolean(
    classification &&
      (cleanText(classification.pillar) ||
        cleanText(classification.editorialFormat) ||
        cleanText(classification.language) ||
        cleanText(classification.tone) ||
        cleanText(classification.hookText) ||
        cleanText(classification.hookPattern) ||
        cleanText(classification.ctaText) ||
        cleanText(classification.ctaType))
  );

  return {
    verified: false,
    source: stagedAi
      ? "staged_ai"
      : clsHasAnyField
        ? "unverified_ai"
        : "unclassified",
    verifiedPillar: null,
    verifiedFormat: null,
    verifiedLanguage: null,
    verifiedTone: null,
    verifiedHookPattern: null,
    verifiedCtaType: null,
    hookText: null,
    ctaText: null,
    durationSec: contentDuration ?? null,
    hasStagedAiSuggestion: Boolean(stagedAi),
    aiConfidence: stagedAi?.confidence ?? classification?.aiConfidence ?? null,
  };
}

function isolateScopedAccounts(
  scopedAccounts: readonly ScopedAccountSummary[],
  requestedAccountId?: string | null
): {
  activeAccountIds: string[];
  accountById: Map<string, ScopedAccountSummary>;
  mixedModeFiltered: boolean;
} {
  const hasReal = scopedAccounts.some((a) => isRealAccount(a));
  const hasDemo = scopedAccounts.some((a) => isDemoAccount(a));
  const mixedModeFiltered = hasReal && hasDemo;

  // Never allow Demo accounts to mix with Real accounts inside one query scope.
  const modeSafeAccounts = mixedModeFiltered
    ? scopedAccounts.filter((a) => isRealAccount(a))
    : [...scopedAccounts];

  const accountById = new Map(modeSafeAccounts.map((a) => [a.id, a]));
  const requested = cleanText(requestedAccountId);

  let activeAccountIds: string[];
  if (requested && requested !== "all") {
    activeAccountIds = accountById.has(requested) ? [requested] : [];
  } else {
    activeAccountIds = modeSafeAccounts.map((a) => a.id);
  }

  return { activeAccountIds, accountById, mixedModeFiltered };
}

function computeBaselineEntry(
  values: ReadonlyArray<number | null | undefined>
): FormatMetricBaseline {
  const { median, sampleCount } = computeMedianBaseline(values, 3);
  return {
    median,
    sampleCount,
    confidenceTier: getSampleConfidenceTier(sampleCount),
  };
}

function buildEmptyResponse(
  range: PerformanceDateRange,
  activeAccountIds: string[],
  globalLimitations: string[]
): PerformanceIntelligenceData {
  return {
    range,
    activeAccountIds,
    posts: [],
    dimensionSummaries: {
      discovery: {
        postCount: 0,
        viewsCoverage: { withData: 0, total: 0 },
        reachCoverage: { withData: 0, total: 0 },
        totalViews: null,
        medianViews: null,
        avgViews: null,
        medianReach: null,
        avgReach: null,
        medianViewsPerReachedAccount: null,
        confidenceTier: "insufficient",
        disclosure:
          "Post-level reach is never summed into unique account reach. Cumulative post stats reflect snapshot capture age.",
      },
      engagement: {
        postCount: 0,
        coverage: { withData: 0, total: 0 },
        totalInteractions: null,
        medianTotalInteractions: null,
        medianEngagementRateByReach: null,
        avgEngagementRateByReach: null,
        medianCommentRateByReach: null,
        totalLikes: null,
        totalComments: null,
        confidenceTier: "insufficient",
        disclosure:
          "Engagement rates require positive post reach; missing or zero-reach posts are preserved as null.",
      },
      resonance: {
        postCount: 0,
        coverage: {
          withSaveRate: 0,
          withShareRate: 0,
          withWatchTime: 0,
          total: 0,
        },
        totalSaves: null,
        totalShares: null,
        medianSaveRateByReach: null,
        medianShareRateByReach: null,
        avgSaveRateByReach: null,
        avgShareRateByReach: null,
        medianAvgWatchTimeMs: null,
        confidenceTier: "insufficient",
        disclosure:
          "Watch time applies only to Reels; completion/retention percentage is omitted when duration is unavailable.",
      },
      business: {
        postCount: 0,
        postsWithAttributedLeads: 0,
        totalAttributedLeads: 0,
        highIntentLeadCount: 0,
        avgLeadScore: null,
        maxLeadScore: null,
        leadStatusDistribution: [],
        leadIntentDistribution: [],
        disclosure:
          "Business outcomes reflect Leads explicitly attributed via Lead.contentId, independent from general comments or likes.",
      },
    },
    classificationCoverage: {
      totalPosts: 0,
      verifiedCount: 0,
      masterSyncedCount: 0,
      manualVerifiedCount: 0,
      unverifiedCount: 0,
      stagedAiCount: 0,
      unverifiedAiCount: 0,
      unclassifiedCount: 0,
      verifiedPct: null,
    },
    verifiedFilterOptions: {
      pillars: [],
      editorialFormats: [],
      languages: [],
    },
    accountPeerBaselines: [],
    accountSnapshotSeparation: {
      accountDailySnapshotCount: 0,
      accountPeriodSnapshotCount: 0,
      combinedWithMediaMetrics: false,
      note: "Account-level snapshots are strictly separated from media-level analytics and never combined with post sums.",
    },
    globalLimitations,
  };
}

/**
 * Computes multi-dimensional Content Performance Intelligence across Discovery,
 * Engagement, Resonance, and Business Outcomes with leave-one-out same-account
 * same-format peer baselines, verified-only editorial dimensions, strict null
 * preservation, and explicit metric/age/sample limitations.
 */
export async function getPerformanceIntelligenceData(
  scopedAccounts: readonly ScopedAccountSummary[],
  filters: PerformanceIntelligenceFilters = {}
): Promise<PerformanceIntelligenceData> {
  const now = filters.now ?? new Date();
  const range: PerformanceDateRange = filters.range ?? "all";
  const rangeStart = getRangeStart(range, now);

  const { activeAccountIds, accountById, mixedModeFiltered } =
    isolateScopedAccounts(scopedAccounts, filters.accountId);

  if (activeAccountIds.length === 0) {
    const emptyLimitations = [
      filters.accountId && filters.accountId !== "all"
        ? "Requested accountId is outside the active workspace scope."
        : "No active accounts are scoped for performance intelligence.",
    ];
    if (mixedModeFiltered) {
      emptyLimitations.push(
        "Mixed Real and Demo accounts detected in scope; Demo accounts were excluded to preserve Real/Demo isolation."
      );
    }
    return buildEmptyResponse(range, [], emptyLimitations);
  }

  const [
    allContent,
    accountDailySnapshotCount,
    accountPeriodSnapshotCount,
  ] = await Promise.all([
    db.content.findMany({
      where: {
        accountId: { in: activeAccountIds },
      },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        accountId: true,
        platform: true,
        platformContentId: true,
        contentType: true,
        mediaProductType: true,
        title: true,
        caption: true,
        url: true,
        thumbnailUrl: true,
        publishedAt: true,
        duration: true,
        isStandalone: true,
        masterContent: {
          select: {
            id: true,
            title: true,
            topic: true,
            contentPillar: true,
            format: true,
            status: true,
            sourceKind: true,
            plannedFor: true,
            hook: true,
            cta: true,
            briefJson: true,
            scriptPackageJson: true,
            publishingAssetsJson: true,
          },
        },
        classification: {
          select: {
            id: true,
            accountId: true,
            pillar: true,
            editorialFormat: true,
            language: true,
            tone: true,
            hookText: true,
            hookTextOrigin: true,
            hookPattern: true,
            ctaText: true,
            ctaType: true,
            classificationSource: true,
            aiConfidence: true,
            aiSuggestionJson: true,
            manuallyVerified: true,
            notes: true,
            updatedAt: true,
          },
        },
        snapshots: {
          orderBy: { capturedAt: "desc" },
          take: 5,
        },
        leads: {
          select: {
            id: true,
            contentId: true,
            interactionId: true,
            conversationId: true,
            platform: true,
            intent: true,
            stage: true,
            status: true,
            score: true,
            scoreFactors: true,
            createdAt: true,
            audienceMember: {
              select: {
                id: true,
                username: true,
                displayName: true,
              },
            },
          },
          orderBy: [{ score: "desc" }, { createdAt: "desc" }],
        },
      },
    }),
    db.accountAnalyticsSnapshot.count({
      where: { accountId: { in: activeAccountIds } },
    }),
    db.accountAnalyticsPeriodSnapshot.count({
      where: { accountId: { in: activeAccountIds } },
    }),
  ]);

  // Step 1: Materialize raw metrics, classification, age, and leads for EVERY post
  // across the active accounts BEFORE UI subset filters are applied.
  const candidates: RawPostCandidate[] = allContent.map((item) => {
    const accountUsername =
      accountById.get(item.accountId)?.username ?? "unknown";
    const canonicalFormat = normalizeCanonicalFormat(
      item.mediaProductType,
      item.contentType
    );

    const latestSnap = item.snapshots[0] ?? null;
    const numericSnap =
      item.snapshots.find(
        (s) =>
          s.views !== null ||
          s.reach !== null ||
          s.likes !== null ||
          s.comments !== null ||
          s.saves !== null ||
          s.shares !== null ||
          s.totalInteractions !== null
      ) ?? latestSnap;

    const latestMetricStatus = parseMetricStatusJson(
      latestSnap?.metricStatusJson
    );
    const numericMetricStatus = parseMetricStatusJson(
      numericSnap?.metricStatusJson
    );
    const metricStatus =
      numericSnap && latestSnap && numericSnap.id !== latestSnap.id
        ? { ...numericMetricStatus, ...latestMetricStatus }
        : numericMetricStatus;

    const statusValues = Object.values(metricStatus);
    const hasMissingSnapshot = latestSnap === null;
    const hasPendingMetric =
      latestSnap?.status === "pending_processing" ||
      statusValues.includes("null_pending");
    const hasRetentionExpiredMetric =
      statusValues.includes("retention_expired");
    const hasPermissionDeniedMetric =
      latestSnap?.status === "permission_missing" ||
      statusValues.includes("permission_denied");
    const hasErrorMetric =
      latestSnap?.status === "error" || statusValues.includes("error");
    const hasLatestFallbackMismatch = Boolean(
      latestSnap && numericSnap && latestSnap.id !== numericSnap.id
    );

    const views = numericSnap?.views ?? null;
    const reach = numericSnap?.reach ?? null;
    const likes = numericSnap?.likes ?? null;
    const comments = numericSnap?.comments ?? null;
    const saves = numericSnap?.saves ?? null;
    const shares = numericSnap?.shares ?? null;

    const totalInteractionsInfo = getTotalInteractionsDetails(numericSnap);
    const totalInteractions = totalInteractionsInfo.value;
    const totalInteractionsSource = totalInteractionsInfo.source;

    const isNonReel = canonicalFormat !== "REEL";
    const avgWatchTimeMs = numericSnap?.avgWatchTimeMs ?? null;
    const totalWatchTimeMs = numericSnap?.totalWatchTimeMs ?? null;

    const viewsPerReachedAccount = computeViewsPerReachedAccount(views, reach);
    const engagementRateByReach = computeEngagementRateByReach(numericSnap);
    const commentRateByReach = computeCommentRateByReach(numericSnap);
    const saveRateByReach = computeSaveRateByReach(numericSnap);
    const shareRateByReach = computeShareRateByReach(numericSnap);

    const snapStatusForInference =
      numericSnap?.status ?? latestSnap?.status ?? null;
    const viewsStatus = inferNullMetricStatus(
      metricStatus.views,
      snapStatusForInference,
      views !== null
    );
    const reachStatus = inferNullMetricStatus(
      metricStatus.reach,
      snapStatusForInference,
      reach !== null
    );
    const likesStatus = inferNullMetricStatus(
      metricStatus.likes,
      snapStatusForInference,
      likes !== null
    );
    const commentsStatus = inferNullMetricStatus(
      metricStatus.comments,
      snapStatusForInference,
      comments !== null
    );
    const savesStatus = inferNullMetricStatus(
      metricStatus.saves,
      snapStatusForInference,
      saves !== null
    );
    const sharesStatus = inferNullMetricStatus(
      metricStatus.shares,
      snapStatusForInference,
      shares !== null
    );
    const totalInteractionsStatus = inferNullMetricStatus(
      metricStatus.totalInteractions,
      snapStatusForInference,
      totalInteractions !== null
    );
    const avgWatchTimeStatus = inferNullMetricStatus(
      metricStatus.avgWatchTimeMs,
      snapStatusForInference,
      avgWatchTimeMs !== null,
      isNonReel
    );

    const ageCaptureReference = numericSnap?.capturedAt ?? latestSnap?.capturedAt ?? null;
    const ageInfo = computePostAgeInfo(
      item.publishedAt,
      ageCaptureReference,
      now
    );

    // Guard classification accountId isolation even if DB were manually tampered.
    const safeClassification =
      item.classification && item.classification.accountId === item.accountId
        ? item.classification
        : null;

    const resolvedClassification = resolveVerifiedClassification({
      contentDuration: item.duration,
      masterContent: item.masterContent,
      classification: safeClassification,
    });

    // Strict Lead attribution: ONLY leads whose Lead.contentId === item.id.
    const directLeads = item.leads.filter((l) => l.contentId === item.id);
    const attributedLeads: AttributedLeadSummary[] = directLeads.map((l) => ({
      id: l.id,
      contentId: item.id,
      interactionId: l.interactionId,
      conversationId: l.conversationId,
      platform: l.platform,
      intent: l.intent,
      stage: l.stage,
      status: l.status,
      score: l.score,
      scoreFactors: parseScoreFactorsJson(l.scoreFactors),
      audienceMember: l.audienceMember
        ? {
            id: l.audienceMember.id,
            username: l.audienceMember.username,
            displayName: l.audienceMember.displayName,
          }
        : null,
      createdAt: l.createdAt.toISOString(),
    }));

    const attributedLeadCount = attributedLeads.length;
    const highIntentLeadCount = attributedLeads.filter(
      (l) => l.stage === "high_intent" || l.score >= 70
    ).length;
    const avgLeadScore = computeAverage(
      attributedLeads.map((l) => l.score)
    ).average;
    const maxLeadScore =
      attributedLeads.length > 0
        ? Math.max(...attributedLeads.map((l) => l.score))
        : null;
    const leadStatusDistribution = buildCountDistribution(
      attributedLeads.map((l) => l.status),
      "status"
    );
    const leadIntentDistribution = buildCountDistribution(
      attributedLeads.map((l) => l.intent ?? "UNSPECIFIED"),
      "intent"
    );

    return {
      id: item.id,
      accountId: item.accountId,
      accountUsername,
      platform: item.platform,
      platformContentId: item.platformContentId,
      contentType: item.contentType,
      mediaProductType: item.mediaProductType,
      canonicalFormat,
      title: item.title,
      caption: item.caption,
      url: item.url,
      thumbnailUrl: item.thumbnailUrl,
      publishedAtDate: item.publishedAt,
      publishedAt: item.publishedAt ? item.publishedAt.toISOString() : null,
      isStandalone: item.isStandalone,
      masterContentId: item.masterContent?.id ?? null,
      masterContentTitle: item.masterContent?.title ?? null,
      snapshotStatus: latestSnap?.status ?? null,
      snapshotCapturedAt: ageCaptureReference
        ? ageCaptureReference.toISOString()
        : null,
      snapshotErrorMessage: latestSnap?.errorMessage ?? null,
      hasLatestFallbackMismatch,
      metricStatus,
      effectiveStatusByMetric: {
        views: viewsStatus,
        reach: reachStatus,
        likes: likesStatus,
        comments: commentsStatus,
        saves: savesStatus,
        shares: sharesStatus,
        totalInteractions: totalInteractionsStatus,
        avgWatchTimeMs: avgWatchTimeStatus,
        viewsPerReachedAccount: combineRateMetricStatus(
          viewsPerReachedAccount,
          viewsStatus,
          reachStatus
        ),
        engagementRateByReach: combineRateMetricStatus(
          engagementRateByReach,
          totalInteractionsStatus,
          reachStatus
        ),
        saveRateByReach: combineRateMetricStatus(
          saveRateByReach,
          savesStatus,
          reachStatus
        ),
        shareRateByReach: combineRateMetricStatus(
          shareRateByReach,
          sharesStatus,
          reachStatus
        ),
        commentRateByReach: combineRateMetricStatus(
          commentRateByReach,
          commentsStatus,
          reachStatus
        ),
      },
      ageInfo,
      classification: resolvedClassification,
      views,
      reach,
      viewsPerReachedAccount,
      likes,
      comments,
      saves,
      shares,
      totalInteractions,
      totalInteractionsSource,
      engagementRateByReach,
      commentRateByReach,
      saveRateByReach,
      shareRateByReach,
      avgWatchTimeMs,
      totalWatchTimeMs,
      attributedLeadCount,
      highIntentLeadCount,
      avgLeadScore,
      maxLeadScore,
      leadStatusDistribution,
      leadIntentDistribution,
      leads: attributedLeads,
      hasRetentionExpiredMetric,
      hasPermissionDeniedMetric,
      hasPendingMetric,
      hasErrorMetric,
      hasMissingSnapshot,
    };
  });

  // Step 2: Build strict (accountId, canonicalFormat) peer pools across ALL posts
  // before applying any UI subset filters (range, pillar, editorialFormat, language).
  const peerPools = new Map<string, RawPostCandidate[]>();
  for (const candidate of candidates) {
    const bucketKey = `${candidate.accountId}::${candidate.canonicalFormat}`;
    const list = peerPools.get(bucketKey) ?? [];
    list.push(candidate);
    peerPools.set(bucketKey, list);
  }

  // Build full-format baselines per account & canonicalFormat.
  const accountPeerBaselines: AccountFormatBaseline[] = [...peerPools.entries()]
    .map(([bucketKey, items]) => {
      const [accountId, format] = bucketKey.split("::") as [
        string,
        CanonicalFormat,
      ];
      return {
        accountId,
        accountUsername: items[0]?.accountUsername ?? "unknown",
        canonicalFormat: format,
        canonicalFormatLabel: CANONICAL_FORMAT_LABELS[format],
        totalPosts: items.length,
        metrics: {
          views: computeBaselineEntry(items.map((i) => i.views)),
          reach: computeBaselineEntry(items.map((i) => i.reach)),
          viewsPerReachedAccount: computeBaselineEntry(
            items.map((i) => i.viewsPerReachedAccount)
          ),
          engagementRateByReach: computeBaselineEntry(
            items.map((i) => i.engagementRateByReach)
          ),
          saveRateByReach: computeBaselineEntry(
            items.map((i) => i.saveRateByReach)
          ),
          shareRateByReach: computeBaselineEntry(
            items.map((i) => i.shareRateByReach)
          ),
          totalInteractions: computeBaselineEntry(
            items.map((i) => i.totalInteractions)
          ),
          avgWatchTimeMs: computeBaselineEntry(
            items.map((i) => i.avgWatchTimeMs)
          ),
          attributedLeadCount: computeBaselineEntry(
            items.map((i) => i.attributedLeadCount)
          ),
        },
      };
    })
    .sort(
      (a, b) =>
        a.accountUsername.localeCompare(b.accountUsername) ||
        a.canonicalFormat.localeCompare(b.canonicalFormat)
    );

  // Step 3: Evaluate leave-one-out comparisons for every post against its
  // strictly isolated (accountId, canonicalFormat) peer pool.
  const evaluatedPosts: Array<{
    publishedAtDate: Date | null;
    post: PostPerformanceIntelligence;
  }> = candidates.map((p) => {
    const pool =
      peerPools.get(`${p.accountId}::${p.canonicalFormat}`) ?? [];
    const peers = pool.filter((candidate) => candidate.id !== p.id);

    // Discovery comparisons
    const viewsComparison = compareMetricToPeerMedian(
      p.views,
      peers.map((x) => x.views),
      {
        metricLabel: "Views",
        status: p.effectiveStatusByMetric.views,
      }
    );
    const reachComparison = compareMetricToPeerMedian(
      p.reach,
      peers.map((x) => x.reach),
      {
        metricLabel: "Reach",
        status: p.effectiveStatusByMetric.reach,
      }
    );
    const viewsPerReachedAccountComparison = compareMetricToPeerMedian(
      p.viewsPerReachedAccount,
      peers.map((x) => x.viewsPerReachedAccount),
      {
        metricLabel: "Views per Reached Account",
        status: p.effectiveStatusByMetric.viewsPerReachedAccount,
        interpretDirection: "neutral",
      }
    );

    const ageBucket = p.ageInfo.ageBucket;
    const ageBucketLabel = POST_AGE_BUCKET_LABELS[ageBucket];
    const ageMatchedPeers =
      ageBucket === "unknown"
        ? []
        : peers.filter((x) => x.ageInfo.ageBucket === ageBucket);

    const ageMatchedViews = compareMetricToPeerMedian(
      p.views,
      ageMatchedPeers.map((x) => x.views),
      {
        metricLabel: "Age-matched Views",
        status: p.effectiveStatusByMetric.views,
      }
    );
    const ageMatchedReach = compareMetricToPeerMedian(
      p.reach,
      ageMatchedPeers.map((x) => x.reach),
      {
        metricLabel: "Age-matched Reach",
        status: p.effectiveStatusByMetric.reach,
      }
    );

    const ageMatchedSampleCount = Math.max(
      ageMatchedViews.sampleCount,
      ageMatchedReach.sampleCount
    );
    const ageMatchedAvailable =
      ageMatchedViews.baselineMedian !== null ||
      ageMatchedReach.baselineMedian !== null;

    const hasAgeSpreadAcrossPeers =
      ageBucket !== "unknown" &&
      peers.some(
        (x) =>
          x.ageInfo.ageBucket !== "unknown" && x.ageInfo.ageBucket !== ageBucket
      );

    let ageLimitationNote: string | null = null;
    if (ageBucket === "unknown") {
      ageLimitationNote =
        "Post age bucket is unknown (missing publishedAt or capture timestamp), so an age-matched peer comparison is unavailable.";
    } else if (!ageMatchedAvailable) {
      ageLimitationNote = `Age-matched comparison (${ageBucketLabel}) unavailable: only ${ageMatchedSampleCount} peer post(s) with metrics in this age bucket (requires ≥ 3). Cumulative totals are never divided by days.`;
    } else if (hasAgeSpreadAcrossPeers) {
      ageLimitationNote = `Full peer pool includes posts of different ages; refer to the ${ageBucketLabel} age-matched subgroup (n = ${ageMatchedSampleCount}) for fairer cumulative comparison.`;
    }

    // Engagement comparisons
    const engagementRateByReachComparison = compareMetricToPeerMedian(
      p.engagementRateByReach,
      peers.map((x) => x.engagementRateByReach),
      {
        metricLabel: "Engagement Rate by Reach",
        status: p.effectiveStatusByMetric.engagementRateByReach,
      }
    );
    const totalInteractionsComparison = compareMetricToPeerMedian(
      p.totalInteractions,
      peers.map((x) => x.totalInteractions),
      {
        metricLabel: "Total Interactions",
        status: p.effectiveStatusByMetric.totalInteractions,
      }
    );
    const likesComparison = compareMetricToPeerMedian(
      p.likes,
      peers.map((x) => x.likes),
      {
        metricLabel: "Likes",
        status: p.effectiveStatusByMetric.likes,
      }
    );
    const commentsComparison = compareMetricToPeerMedian(
      p.comments,
      peers.map((x) => x.comments),
      {
        metricLabel: "Comments",
        status: p.effectiveStatusByMetric.comments,
      }
    );
    const commentRateByReachComparison = compareMetricToPeerMedian(
      p.commentRateByReach,
      peers.map((x) => x.commentRateByReach),
      {
        metricLabel: "Comment Rate by Reach",
        status: p.effectiveStatusByMetric.commentRateByReach,
      }
    );

    // Resonance comparisons
    const watchTimeSupported = p.canonicalFormat === "REEL";
    const saveRateByReachComparison = compareMetricToPeerMedian(
      p.saveRateByReach,
      peers.map((x) => x.saveRateByReach),
      {
        metricLabel: "Save Rate by Reach",
        status: p.effectiveStatusByMetric.saveRateByReach,
      }
    );
    const shareRateByReachComparison = compareMetricToPeerMedian(
      p.shareRateByReach,
      peers.map((x) => x.shareRateByReach),
      {
        metricLabel: "Share Rate by Reach",
        status: p.effectiveStatusByMetric.shareRateByReach,
      }
    );
    const savesComparison = compareMetricToPeerMedian(
      p.saves,
      peers.map((x) => x.saves),
      {
        metricLabel: "Saves",
        status: p.effectiveStatusByMetric.saves,
      }
    );
    const sharesComparison = compareMetricToPeerMedian(
      p.shares,
      peers.map((x) => x.shares),
      {
        metricLabel: "Shares",
        status: p.effectiveStatusByMetric.shares,
      }
    );
    const avgWatchTimeMsComparison = compareMetricToPeerMedian(
      watchTimeSupported ? p.avgWatchTimeMs : null,
      watchTimeSupported ? peers.map((x) => x.avgWatchTimeMs) : [],
      {
        metricLabel: "Avg Watch Time",
        status: p.effectiveStatusByMetric.avgWatchTimeMs,
      }
    );

    // Business comparison (Lead.contentId only)
    const leadCountComparison = compareMetricToPeerMedian(
      p.attributedLeadCount,
      peers.map((x) => x.attributedLeadCount),
      {
        metricLabel: "Attributed Leads",
        status: "ok",
      }
    );

    // Assemble honest post-level limitations
    const limitations: string[] = [];
    if (p.hasMissingSnapshot) {
      limitations.push("No analytics snapshot captured yet for this post.");
    }
    if (p.hasPendingMetric) {
      limitations.push(
        "One or more Insights metrics are pending processing (preserved as null, never 0)."
      );
    }
    if (p.hasRetentionExpiredMetric) {
      limitations.push(
        "One or more metrics are unavailable because Meta's Insights retention window expired."
      );
    }
    if (p.hasPermissionDeniedMetric) {
      limitations.push(
        "Insights permission (instagram_business_manage_insights) is missing or denied for one or more metrics."
      );
    }
    if (p.hasErrorMetric) {
      limitations.push(
        "Latest Insights sync encountered an error for one or more metrics."
      );
    }
    if (p.hasLatestFallbackMismatch) {
      limitations.push(
        "Most recent sync snapshot contained no numeric values; displaying the latest prior numeric snapshot."
      );
    }
    if (!watchTimeSupported || p.effectiveStatusByMetric.avgWatchTimeMs === "unsupported") {
      limitations.push(
        "Watch time metrics (avgWatchTimeMs / totalWatchTimeMs) are unsupported by Instagram for non-Reel formats."
      );
    }
    if (p.classification.durationSec === null) {
      limitations.push(
        "Post duration (durationSec) is unavailable, so video completion/retention percentage is omitted."
      );
    }
    if (p.classification.source === "staged_ai") {
      limitations.push(
        "Classification has an unapproved staged AI suggestion only; treated as unverified and excluded from verified dimensions."
      );
    } else if (p.classification.source === "unverified_ai") {
      limitations.push(
        "Classification is AI-inferred without manual verification; excluded from verified dimensions."
      );
    } else if (p.classification.source === "unclassified") {
      limitations.push(
        "Post has no verified classification metadata (no linked MasterContent or manually verified ContentClassification)."
      );
    }
    if (p.ageInfo.usedNowFallback && p.ageInfo.publishedAt !== null) {
      limitations.push(
        "Snapshot capture timestamp is missing; current evaluation time was used as the age reference."
      );
    }
    if (ageLimitationNote) {
      limitations.push(ageLimitationNote);
    }
    if (
      viewsComparison.confidenceTier === "insufficient" ||
      reachComparison.confidenceTier === "insufficient"
    ) {
      limitations.push(
        `Same-format peer sample has fewer than 3 posts with metrics for this account (${p.canonicalFormat}); peer median baseline is unavailable.`
      );
    }

    const post: PostPerformanceIntelligence = {
      id: p.id,
      accountId: p.accountId,
      accountUsername: p.accountUsername,
      platform: p.platform,
      platformContentId: p.platformContentId,
      contentType: p.contentType,
      mediaProductType: p.mediaProductType,
      canonicalFormat: p.canonicalFormat,
      canonicalFormatLabel: CANONICAL_FORMAT_LABELS[p.canonicalFormat],
      title: p.title,
      caption: p.caption,
      url: p.url,
      thumbnailUrl: p.thumbnailUrl,
      publishedAt: p.publishedAt,
      isStandalone: p.isStandalone,
      masterContentId: p.masterContentId,
      masterContentTitle: p.masterContentTitle,
      snapshotStatus: p.snapshotStatus,
      snapshotCapturedAt: p.snapshotCapturedAt,
      snapshotErrorMessage: p.snapshotErrorMessage,
      metricStatus: p.metricStatus,
      ageInfo: p.ageInfo,
      classification: p.classification,
      discovery: {
        views: p.views,
        reach: p.reach,
        viewsPerReachedAccount: p.viewsPerReachedAccount,
        viewsComparison,
        reachComparison,
        viewsPerReachedAccountComparison,
        ageMatchedViews,
        ageMatchedReach,
        ageMatchedSampleCount,
        ageMatchedAvailable,
        ageLimitationNote,
      },
      engagement: {
        likes: p.likes,
        comments: p.comments,
        totalInteractions: p.totalInteractions,
        totalInteractionsSource: p.totalInteractionsSource,
        engagementRateByReach: p.engagementRateByReach,
        commentRateByReach: p.commentRateByReach,
        engagementRateByReachComparison,
        totalInteractionsComparison,
        likesComparison,
        commentsComparison,
        commentRateByReachComparison,
      },
      resonance: {
        saves: p.saves,
        shares: p.shares,
        saveRateByReach: p.saveRateByReach,
        shareRateByReach: p.shareRateByReach,
        avgWatchTimeMs: watchTimeSupported ? p.avgWatchTimeMs : null,
        totalWatchTimeMs: watchTimeSupported ? p.totalWatchTimeMs : null,
        watchTimeSupported,
        completionRateSupported: false,
        saveRateByReachComparison,
        shareRateByReachComparison,
        savesComparison,
        sharesComparison,
        avgWatchTimeMsComparison,
      },
      business: {
        attributedLeadCount: p.attributedLeadCount,
        highIntentLeadCount: p.highIntentLeadCount,
        avgLeadScore: p.avgLeadScore,
        maxLeadScore: p.maxLeadScore,
        leadStatusDistribution: p.leadStatusDistribution,
        leadIntentDistribution: p.leadIntentDistribution,
        leads: p.leads,
        leadCountComparison,
      },
      limitations: [...new Set(limitations)],
    };

    return {
      publishedAtDate: p.publishedAtDate,
      post,
    };
  });

  // Step 4: Apply date range filter first, extract verifiedFilterOptions, then apply
  // verified-only editorial dimension filters (never shrinking peer baselines!).
  const rangeFiltered = rangeStart
    ? evaluatedPosts.filter(
        (item) =>
          item.publishedAtDate !== null && item.publishedAtDate >= rangeStart
      )
    : evaluatedPosts;

  const verifiedFilterOptions: VerifiedFilterOptions = {
    pillars: [
      ...new Set(
        rangeFiltered
          .map((item) =>
            item.post.classification.verified
              ? item.post.classification.verifiedPillar
              : null
          )
          .filter((v): v is string => Boolean(v))
      ),
    ].sort(),
    editorialFormats: [
      ...new Set(
        rangeFiltered
          .map((item) =>
            item.post.classification.verified
              ? item.post.classification.verifiedFormat
              : null
          )
          .filter((v): v is string => Boolean(v))
      ),
    ].sort(),
    languages: [
      ...new Set(
        rangeFiltered
          .map((item) =>
            item.post.classification.verified
              ? item.post.classification.verifiedLanguage
              : null
          )
          .filter((v): v is string => Boolean(v))
      ),
    ].sort(),
  };

  const pillarFilter = cleanText(filters.verifiedPillar);
  const formatFilter = cleanText(filters.verifiedFormat);
  const languageFilter = cleanText(filters.verifiedLanguage);

  const filteredPosts = rangeFiltered
    .filter(({ post }) => {
      if (pillarFilter && pillarFilter !== "all") {
        if (pillarFilter === "__unverified__") {
          if (post.classification.verified && post.classification.verifiedPillar) {
            return false;
          }
        } else if (
          !post.classification.verified ||
          post.classification.verifiedPillar !== pillarFilter
        ) {
          return false;
        }
      }
      if (formatFilter && formatFilter !== "all") {
        if (
          !post.classification.verified ||
          post.classification.verifiedFormat !== formatFilter
        ) {
          return false;
        }
      }
      if (languageFilter && languageFilter !== "all") {
        if (
          !post.classification.verified ||
          post.classification.verifiedLanguage !== languageFilter
        ) {
          return false;
        }
      }
      return true;
    })
    .map((item) => item.post);

  // Step 5: Build classificationCoverage & 4 independent dimension summary panels.
  let masterSyncedCount = 0;
  let manualVerifiedCount = 0;
  let stagedAiCount = 0;
  let unverifiedAiCount = 0;
  let unclassifiedCount = 0;

  for (const post of filteredPosts) {
    switch (post.classification.source) {
      case "master_synced":
        masterSyncedCount += 1;
        break;
      case "manual":
        manualVerifiedCount += 1;
        break;
      case "staged_ai":
        stagedAiCount += 1;
        break;
      case "unverified_ai":
        unverifiedAiCount += 1;
        break;
      case "unclassified":
        unclassifiedCount += 1;
        break;
    }
  }

  const verifiedCount = masterSyncedCount + manualVerifiedCount;
  const unverifiedCount = stagedAiCount + unverifiedAiCount + unclassifiedCount;
  const classificationCoverage: ClassificationCoverage = {
    totalPosts: filteredPosts.length,
    verifiedCount,
    masterSyncedCount,
    manualVerifiedCount,
    unverifiedCount,
    stagedAiCount,
    unverifiedAiCount,
    unclassifiedCount,
    verifiedPct:
      filteredPosts.length > 0
        ? Math.round((verifiedCount / filteredPosts.length) * 1000) / 10
        : null,
  };

  // Discovery summary
  const viewsValues = filteredPosts.map((p) => p.discovery.views);
  const reachValues = filteredPosts.map((p) => p.discovery.reach);
  const vprValues = filteredPosts.map(
    (p) => p.discovery.viewsPerReachedAccount
  );
  const nonNullViewsCount = viewsValues.filter((v) => v !== null).length;
  const nonNullReachCount = reachValues.filter((v) => v !== null).length;

  // Engagement summary
  const interactionsValues = filteredPosts.map(
    (p) => p.engagement.totalInteractions
  );
  const erValues = filteredPosts.map((p) => p.engagement.engagementRateByReach);
  const commentRateValues = filteredPosts.map(
    (p) => p.engagement.commentRateByReach
  );
  const likesValues = filteredPosts.map((p) => p.engagement.likes);
  const commentsValues = filteredPosts.map((p) => p.engagement.comments);
  const engagementWithDataCount = filteredPosts.filter(
    (p) =>
      p.engagement.engagementRateByReach !== null ||
      p.engagement.totalInteractions !== null
  ).length;

  // Resonance summary
  const savesValues = filteredPosts.map((p) => p.resonance.saves);
  const sharesValues = filteredPosts.map((p) => p.resonance.shares);
  const saveRateValues = filteredPosts.map((p) => p.resonance.saveRateByReach);
  const shareRateValues = filteredPosts.map(
    (p) => p.resonance.shareRateByReach
  );
  const watchTimeValues = filteredPosts.map((p) => p.resonance.avgWatchTimeMs);
  const withSaveRateCount = saveRateValues.filter((v) => v !== null).length;
  const withShareRateCount = shareRateValues.filter((v) => v !== null).length;
  const withWatchTimeCount = watchTimeValues.filter((v) => v !== null).length;

  // Business summary (strictly Lead.contentId)
  const allFilteredLeads = filteredPosts.flatMap((p) => p.business.leads);
  const postsWithAttributedLeads = filteredPosts.filter(
    (p) => p.business.attributedLeadCount > 0
  ).length;
  const highIntentLeadCount = allFilteredLeads.filter(
    (l) => l.stage === "high_intent" || l.score >= 70
  ).length;
  const avgLeadScore = computeAverage(
    allFilteredLeads.map((l) => l.score)
  ).average;
  const maxLeadScore =
    allFilteredLeads.length > 0
      ? Math.max(...allFilteredLeads.map((l) => l.score))
      : null;

  const dimensionSummaries: DimensionSummaryPanels = {
    discovery: {
      postCount: filteredPosts.length,
      viewsCoverage: { withData: nonNullViewsCount, total: filteredPosts.length },
      reachCoverage: { withData: nonNullReachCount, total: filteredPosts.length },
      totalViews: sumOptionalNumbers(viewsValues),
      medianViews: computeMedianBaseline(viewsValues, 1).median,
      avgViews: computeAverage(viewsValues).average,
      medianReach: computeMedianBaseline(reachValues, 1).median,
      avgReach: computeAverage(reachValues).average,
      medianViewsPerReachedAccount: computeMedianBaseline(vprValues, 1).median,
      confidenceTier: getSampleConfidenceTier(
        Math.min(nonNullViewsCount, nonNullReachCount)
      ),
      disclosure:
        "Per-post reach is never summed into unique account reach because viewers overlap across posts. Views/reach reflect cumulative snapshot totals at capture time.",
    },
    engagement: {
      postCount: filteredPosts.length,
      coverage: {
        withData: engagementWithDataCount,
        total: filteredPosts.length,
      },
      totalInteractions: sumOptionalNumbers(interactionsValues),
      medianTotalInteractions: computeMedianBaseline(interactionsValues, 1)
        .median,
      medianEngagementRateByReach: computeMedianBaseline(erValues, 1).median,
      avgEngagementRateByReach: computeAverage(erValues).average,
      medianCommentRateByReach: computeMedianBaseline(commentRateValues, 1)
        .median,
      totalLikes: sumOptionalNumbers(likesValues),
      totalComments: sumOptionalNumbers(commentsValues),
      confidenceTier: getSampleConfidenceTier(
        erValues.filter((v) => v !== null).length
      ),
      disclosure:
        "Engagement rates normalize interactions by post reach; posts missing reach or with zero reach preserve null.",
    },
    resonance: {
      postCount: filteredPosts.length,
      coverage: {
        withSaveRate: withSaveRateCount,
        withShareRate: withShareRateCount,
        withWatchTime: withWatchTimeCount,
        total: filteredPosts.length,
      },
      totalSaves: sumOptionalNumbers(savesValues),
      totalShares: sumOptionalNumbers(sharesValues),
      medianSaveRateByReach: computeMedianBaseline(saveRateValues, 1).median,
      medianShareRateByReach: computeMedianBaseline(shareRateValues, 1).median,
      avgSaveRateByReach: computeAverage(saveRateValues).average,
      avgShareRateByReach: computeAverage(shareRateValues).average,
      medianAvgWatchTimeMs: computeMedianBaseline(watchTimeValues, 1).median,
      confidenceTier: getSampleConfidenceTier(
        Math.max(withSaveRateCount, withShareRateCount)
      ),
      disclosure:
        "Watch time applies only to Reels; completion/retention percentage is omitted whenever durationSec is unavailable.",
    },
    business: {
      postCount: filteredPosts.length,
      postsWithAttributedLeads,
      totalAttributedLeads: allFilteredLeads.length,
      highIntentLeadCount,
      avgLeadScore,
      maxLeadScore,
      leadStatusDistribution: buildCountDistribution(
        allFilteredLeads.map((l) => l.status),
        "status"
      ),
      leadIntentDistribution: buildCountDistribution(
        allFilteredLeads.map((l) => l.intent ?? "UNSPECIFIED"),
        "intent"
      ),
      disclosure:
        "Business outcomes count only Leads with explicit Lead.contentId attribution, kept strictly separate from comment counts, likes, and engagement rates.",
    },
  };

  // Step 6: Build transparent global limitations & separation disclosure.
  const globalLimitations: string[] = [
    SAMPLE_CONFIDENCE_DISCLOSURE,
    "Account-level Insights snapshots (daily and period unique reach) remain separated from media-level metrics and are never summed or merged with post totals.",
    "Cumulative post Views and Reach are never divided by post age into daily rates; use age-matched peer subgroups when n >= 3.",
    "Verified dimensions (pillar, editorial format, language) include only MasterContent-linked posts and manually verified ContentClassification rows; unapproved AI suggestions are excluded.",
    "Performance patterns across dimensions are descriptive correlations and do not establish causal proof.",
  ];

  if (mixedModeFiltered) {
    globalLimitations.push(
      "Mixed Real and Demo accounts detected in scope; Demo accounts were excluded to preserve Real/Demo isolation."
    );
  }
  if (activeAccountIds.length > 1) {
    globalLimitations.push(
      "Multiple accounts are displayed in one view, but every peer baseline remains strictly partitioned per (accountId, canonicalFormat)."
    );
  }
  if (filteredPosts.length === 0) {
    globalLimitations.push(
      "No posts match the current workspace/filter selection."
    );
  }
  if (unverifiedCount > 0) {
    globalLimitations.push(
      `${unverifiedCount} post(s) in view lack verified editorial classification (${stagedAiCount} staged AI, ${unverifiedAiCount} unverified AI, ${unclassifiedCount} unclassified) and are excluded from verified filter dimensions.`
    );
  }
  if (filteredPosts.some((p) => p.snapshotStatus === null)) {
    globalLimitations.push(
      "Some posts have no captured analytics snapshot yet; missing metrics are preserved as null."
    );
  }
  if (
    filteredPosts.some(
      (p) =>
        p.snapshotStatus === "pending_processing" ||
        Object.values(p.metricStatus).includes("null_pending")
    )
  ) {
    globalLimitations.push(
      "Some metrics are marked null_pending by Instagram Insights and are preserved as null."
    );
  }
  if (
    filteredPosts.some((p) =>
      Object.values(p.metricStatus).includes("retention_expired")
    )
  ) {
    globalLimitations.push(
      "Some historical metrics are unavailable because Meta's Insights retention window expired."
    );
  }
  if (
    filteredPosts.some(
      (p) =>
        p.snapshotStatus === "permission_missing" ||
        Object.values(p.metricStatus).includes("permission_denied")
    )
  ) {
    globalLimitations.push(
      "Some metrics could not be synced due to missing Insights permissions."
    );
  }
  if (
    filteredPosts.some(
      (p) =>
        p.canonicalFormat === "REEL" && p.classification.durationSec === null
    )
  ) {
    globalLimitations.push(
      "Some Reels do not have durationSec populated; completion/retention percentage is omitted."
    );
  }

  return {
    range,
    activeAccountIds,
    posts: filteredPosts,
    dimensionSummaries,
    classificationCoverage,
    verifiedFilterOptions,
    accountPeerBaselines,
    accountSnapshotSeparation: {
      accountDailySnapshotCount,
      accountPeriodSnapshotCount,
      combinedWithMediaMetrics: false,
      note: "Account-level snapshots were counted only for separation verification and never combined with media-level sums.",
    },
    globalLimitations,
  };
}
