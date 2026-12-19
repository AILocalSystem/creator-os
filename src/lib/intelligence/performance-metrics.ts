// Strictly client-safe Phase 7B performance comparison & maturity helpers.
// Never import `@/lib/db`, `@/lib/env`, `@prisma/client`, or `node:*` modules here.

import {
  computeAverage,
  computeBaselineDeltaPct,
  computeCommentRateByReach,
  computeEngagementRateByReach,
  computeMedianBaseline,
  computeSaveRateByReach,
  computeShareRateByReach,
  getTotalInteractionsDetails,
  parseMetricStatusJson,
  type InteractionSnapshotLike,
  type MetricSourceKind,
  type MetricStatusCode,
} from "@/lib/analytics/metrics";

export {
  computeAverage,
  computeBaselineDeltaPct,
  computeCommentRateByReach,
  computeEngagementRateByReach,
  computeMedianBaseline,
  computeSaveRateByReach,
  computeShareRateByReach,
  getTotalInteractionsDetails,
  parseMetricStatusJson,
  type InteractionSnapshotLike,
  type MetricSourceKind,
  type MetricStatusCode,
};

export type SampleConfidenceTier =
  | "insufficient"
  | "low"
  | "moderate"
  | "strong";

export const SAMPLE_CONFIDENCE_LABELS: Record<SampleConfidenceTier, string> = {
  insufficient: "Too Few Posts Yet (< 3)",
  low: "Early History (3–4 Posts)",
  moderate: "Steady History (5–9 Posts)",
  strong: "Compared with 10+ Other Posts",
};

export const SAMPLE_CONFIDENCE_DISCLOSURE =
  "History labels (Too Few <3, Early 3–4, Steady 5–9, Compared with 10+) only show how many other posts exist for comparison — they are not statistical guarantees.";

export type PeerComparisonDirection =
  | "above"
  | "near"
  | "below"
  | "neutral"
  | "unavailable";

export interface MetricPeerComparison {
  actual: number | null;
  baselineMedian: number | null;
  absoluteDiff: number | null;
  pctDiff: number | null;
  sampleCount: number;
  confidenceTier: SampleConfidenceTier;
  direction: PeerComparisonDirection;
  status: MetricStatusCode | null;
  limitations: string[];
}

export interface CompareMetricOptions {
  metricLabel?: string;
  status?: MetricStatusCode | null;
  interpretDirection?: "standard" | "neutral";
}

export type CanonicalFormat =
  | "REEL"
  | "CAROUSEL"
  | "POST"
  | "STORY"
  | "OTHER";

export const CANONICAL_FORMAT_LABELS: Record<CanonicalFormat, string> = {
  REEL: "Reel",
  CAROUSEL: "Carousel",
  POST: "Post / Image",
  STORY: "Story",
  OTHER: "Other",
};

export type PostAgeBucket =
  | "early_0_7d"
  | "establishing_7_30d"
  | "mature_30d_plus"
  | "unknown";

export const POST_AGE_BUCKET_LABELS: Record<PostAgeBucket, string> = {
  early_0_7d: "Early (0–7d)",
  establishing_7_30d: "Establishing (7–30d)",
  mature_30d_plus: "Mature (30d+)",
  unknown: "Age Unknown",
};

export interface PostAgeInfo {
  publishedAt: string | null;
  snapshotCapturedAt: string | null;
  referenceCapturedAt: string | null;
  usedNowFallback: boolean;
  postAgeAtCaptureDays: number | null;
  postAgeCurrentDays: number | null;
  ageBucket: PostAgeBucket;
}

const MS_PER_DAY = 86_400_000;
const DIRECTION_THRESHOLD_PCT = 20;

export function getSampleConfidenceTier(
  sampleCount: number
): SampleConfidenceTier {
  if (!Number.isFinite(sampleCount) || sampleCount < 3) {
    return "insufficient";
  }
  if (sampleCount <= 4) {
    return "low";
  }
  if (sampleCount <= 9) {
    return "moderate";
  }
  return "strong";
}

/**
 * Formats a creator-friendly sample comparison label using an explicit peer
 * count and unit (e.g., "Reels"), falling back to SAMPLE_CONFIDENCE_LABELS
 * when sampleCount is omitted or non-finite.
 */
export function formatSampleComparisonLabel(
  tier: SampleConfidenceTier,
  sampleCount?: number,
  unitLabel = "Posts"
): string {
  if (typeof sampleCount === "number" && Number.isFinite(sampleCount)) {
    const cleanUnit = unitLabel.trim() || "Posts";
    switch (tier) {
      case "insufficient":
        return `Too Few ${cleanUnit} Yet (< 3)`;
      case "low":
        return `Early History (${sampleCount} Other ${cleanUnit})`;
      case "moderate":
        return `Steady History (${sampleCount} Other ${cleanUnit})`;
      case "strong":
        return `Compared with ${sampleCount} Other ${cleanUnit}`;
    }
  }
  return SAMPLE_CONFIDENCE_LABELS[tier];
}

function describeMetricStatusLimitation(
  status: MetricStatusCode,
  metricLabel: string
): string | null {
  switch (status) {
    case "ok":
      return null;
    case "null_pending":
      return `${metricLabel}: Instagram didn't provide this metric yet (still pending).`;
    case "unsupported":
      return `${metricLabel}: Not provided by Instagram for this post style.`;
    case "permission_denied":
      return `${metricLabel} couldn't be loaded because an Instagram Insights permission is missing.`;
    case "threshold_unmet":
      return `${metricLabel} didn't reach Instagram's minimum reporting threshold.`;
    case "retention_expired":
      return `${metricLabel} is no longer available because Instagram's history retention window expired.`;
    case "error":
      return `${metricLabel} couldn't be loaded due to a temporary Instagram sync error.`;
  }
}

/**
 * Compares a post's numeric metric against same-account, same-format peer values
 * using a minimum sample threshold of 3. Strictly preserves null/missing metrics
 * without coercing to 0, surfaces valid absoluteDiff even when baselineMedian === 0,
 * and leaves pctDiff null when baselineMedian <= 0.
 */
export function compareMetricToPeerMedian(
  actual: number | null | undefined,
  peerValues: ReadonlyArray<number | null | undefined>,
  options: CompareMetricOptions = {}
): MetricPeerComparison {
  const metricLabel = options.metricLabel?.trim() || "Metric";
  const status = options.status ?? null;
  const interpretDirection = options.interpretDirection ?? "standard";

  const cleanActual =
    actual !== null && actual !== undefined && Number.isFinite(actual)
      ? actual
      : null;

  const { median: baselineMedian, sampleCount } = computeMedianBaseline(
    peerValues,
    3
  );
  const confidenceTier = getSampleConfidenceTier(sampleCount);

  const limitations: string[] = [];

  if (status && status !== "ok") {
    const statusNote = describeMetricStatusLimitation(status, metricLabel);
    if (statusNote) limitations.push(statusNote);
  } else if (cleanActual === null) {
    limitations.push(
      `${metricLabel}: Instagram didn't provide this metric yet (kept blank instead of 0).`
    );
  }

  if (confidenceTier === "insufficient") {
    limitations.push(
      `Too few similar posts yet (${sampleCount} of 3 needed) to show your usual benchmark.`
    );
  } else if (confidenceTier === "low") {
    limitations.push(
      `Early history (${sampleCount} similar posts) — history labels only show post count, not guarantees.`
    );
  }

  const absoluteDiff =
    cleanActual !== null &&
    baselineMedian !== null &&
    Number.isFinite(baselineMedian)
      ? cleanActual - baselineMedian
      : null;

  const pctDiff = computeBaselineDeltaPct(cleanActual, baselineMedian);

  if (cleanActual !== null && baselineMedian !== null) {
    if (baselineMedian === 0) {
      limitations.push(
        "Percentage change hidden because your usual post is 0."
      );
    } else if (baselineMedian < 0) {
      limitations.push(
        "Percentage change hidden because your usual post is below 0."
      );
    }
  }

  let direction: PeerComparisonDirection;
  if (cleanActual === null || baselineMedian === null) {
    direction = "unavailable";
  } else if (interpretDirection === "neutral") {
    direction = "neutral";
  } else if (pctDiff === null) {
    direction = "neutral";
  } else if (pctDiff >= DIRECTION_THRESHOLD_PCT) {
    direction = "above";
  } else if (pctDiff <= -DIRECTION_THRESHOLD_PCT) {
    direction = "below";
  } else {
    direction = "near";
  }

  return {
    actual: cleanActual,
    baselineMedian,
    absoluteDiff,
    pctDiff,
    sampleCount,
    confidenceTier,
    direction,
    status,
    limitations,
  };
}

/**
 * Normalizes platform `mediaProductType` and `contentType` into canonical
 * format buckets so peer baselines stay comparable without mixing Reels,
 * Carousels, Static Feed Posts, and Stories.
 */
export function normalizeCanonicalFormat(
  mediaProductType?: string | null,
  contentType?: string | null
): CanonicalFormat {
  const mpt = mediaProductType?.trim().toUpperCase() ?? "";
  const ct = contentType?.trim().toUpperCase() ?? "";

  if (mpt === "REELS" || mpt === "REEL") return "REEL";
  if (mpt === "CAROUSEL_ALBUM" || mpt === "CAROUSEL") return "CAROUSEL";
  if (mpt === "STORY") return "STORY";
  if (mpt === "IMAGE" || mpt === "POST") return "POST";

  // Instagram Graph API returns media_product_type="FEED" for both single posts
  // and CAROUSEL_ALBUMs; check contentType before collapsing FEED to POST.
  if (ct === "CAROUSEL" || ct === "CAROUSEL_ALBUM") return "CAROUSEL";
  if (ct === "REEL" || ct === "REELS") return "REEL";
  if (ct === "STORY") return "STORY";

  if (mpt === "FEED") return "POST";
  if (ct === "IMAGE" || ct === "FEED" || ct === "POST") return "POST";

  return "OTHER";
}

/**
 * Descriptive ratio of repeat/total views per unique reached account.
 * Returns null when views or reach are missing or reach <= 0.
 * Intentionally descriptive (neutral direction), never scored as good/bad.
 */
export function computeViewsPerReachedAccount(
  views: number | null | undefined,
  reach: number | null | undefined
): number | null {
  if (
    views === null ||
    views === undefined ||
    !Number.isFinite(views) ||
    reach === null ||
    reach === undefined ||
    !Number.isFinite(reach) ||
    reach <= 0
  ) {
    return null;
  }
  return views / reach;
}

function parseOptionalDate(
  value: string | Date | null | undefined
): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Computes post age at snapshot capture (`snapshotCapturedAt ?? now`) and current age,
 * placing the snapshot into an honest maturity bucket. Never divides cumulative lifetime
 * stats by days to synthesize a daily rate.
 */
export function computePostAgeInfo(
  publishedAtIso: string | Date | null | undefined,
  snapshotCapturedAtIso: string | Date | null | undefined,
  nowIso?: string | Date | null
): PostAgeInfo {
  const publishedDate = parseOptionalDate(publishedAtIso);
  const snapshotDate = parseOptionalDate(snapshotCapturedAtIso);
  const nowDate =
    nowIso === null
      ? null
      : nowIso === undefined
        ? new Date()
        : parseOptionalDate(nowIso);

  const usedNowFallback = !snapshotDate && Boolean(nowDate);
  const refDate = snapshotDate ?? nowDate;

  const postAgeAtCaptureDays =
    publishedDate && refDate
      ? roundToOneDecimal(
          Math.max(0, (refDate.getTime() - publishedDate.getTime()) / MS_PER_DAY)
        )
      : null;

  const postAgeCurrentDays =
    publishedDate && nowDate
      ? roundToOneDecimal(
          Math.max(0, (nowDate.getTime() - publishedDate.getTime()) / MS_PER_DAY)
        )
      : null;

  let ageBucket: PostAgeBucket;
  if (postAgeAtCaptureDays === null) {
    ageBucket = "unknown";
  } else if (postAgeAtCaptureDays < 7) {
    ageBucket = "early_0_7d";
  } else if (postAgeAtCaptureDays < 30) {
    ageBucket = "establishing_7_30d";
  } else {
    ageBucket = "mature_30d_plus";
  }

  return {
    publishedAt: publishedDate ? publishedDate.toISOString() : null,
    snapshotCapturedAt: snapshotDate ? snapshotDate.toISOString() : null,
    referenceCapturedAt: refDate ? refDate.toISOString() : null,
    usedNowFallback,
    postAgeAtCaptureDays,
    postAgeCurrentDays,
    ageBucket,
  };
}
