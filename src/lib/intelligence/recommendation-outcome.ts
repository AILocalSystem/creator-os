// Strictly client-safe Milestone 7E.4 recommendation & experiment outcome evaluator.
// Never import `@/lib/db`, `@/lib/env`, `@prisma/client`, `@/lib/ai/*`, `node:*`,
// or perform runtime imports from server-only modules.

import { computeBaselineDeltaPct } from "@/lib/analytics/metrics";
import type { SourceRecommendationContext } from "@/lib/studio/schema";

export type OutcomeMetricVerdict =
  | "improved"
  | "declined"
  | "similar"
  | "inconclusive";

export interface OutcomeMetricComparison {
  key: "views" | "reach" | "er" | "saveRate" | "enquiries";
  label: string;
  actualDisplay: string;
  actualValue: number | null;
  baselineDisplay: string;
  baselineValue: number | null;
  baselineSourceLabel: string;
  deltaDisplay: string | null;
  verdict: OutcomeMetricVerdict;
}

export interface RecommendationOutcomeComparison {
  contentId: string;
  hasRecommendationContext: boolean;
  headline: string;
  improvedCount: number;
  declinedCount: number;
  similarCount: number;
  inconclusiveCount: number;
  metrics: OutcomeMetricComparison[];
  experimentReview: {
    whatToChangeOrTest: string;
    whatToObserve: string;
    disclaimer: string;
  } | null;
  causationNote: string;
}

const CAUSATION_NOTE =
  "Outcomes compare this post against earlier baseline numbers — they show what changed, not that the idea or experiment caused it.";

const RELATIVE_CHANGE_THRESHOLD_PCT = 15;
const RATE_CHANGE_THRESHOLD_PP = 0.2;

function isFiniteNumber(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isFinite(value);
}

function formatCount(value: number | null | undefined): string {
  if (!isFiniteNumber(value)) return "—";
  return Math.round(value).toLocaleString("en-US");
}

function formatPct(value: number | null | undefined): string {
  if (!isFiniteNumber(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function formatPctDelta(deltaPct: number | null): string | null {
  if (!isFiniteNumber(deltaPct)) return null;
  const rounded = Math.round(deltaPct);
  if (rounded === 0) return "0% vs baseline";
  return `${rounded > 0 ? "+" : ""}${rounded}% vs baseline`;
}

function formatPpDelta(ppDiff: number | null): string | null {
  if (!isFiniteNumber(ppDiff)) return null;
  if (Math.abs(ppDiff) < 0.05) return "0.0 pts vs baseline";
  return `${ppDiff > 0 ? "+" : ""}${ppDiff.toFixed(1)} pts vs baseline`;
}

function evaluateVolumeMetric(params: {
  key: "views" | "reach";
  label: string;
  actualValue: number | null;
  baselineValue: number | null;
  baselineSourceLabel: string;
  isSnapshotUnavailable: boolean;
}): OutcomeMetricComparison {
  const actual = isFiniteNumber(params.actualValue) ? params.actualValue : null;
  const baseline = isFiniteNumber(params.baselineValue)
    ? params.baselineValue
    : null;

  const pctDiff = params.isSnapshotUnavailable
    ? null
    : computeBaselineDeltaPct(actual, baseline);

  let verdict: OutcomeMetricVerdict = "inconclusive";
  if (!params.isSnapshotUnavailable && pctDiff !== null) {
    if (pctDiff >= RELATIVE_CHANGE_THRESHOLD_PCT) {
      verdict = "improved";
    } else if (pctDiff <= -RELATIVE_CHANGE_THRESHOLD_PCT) {
      verdict = "declined";
    } else {
      verdict = "similar";
    }
  }

  return {
    key: params.key,
    label: params.label,
    actualDisplay: formatCount(actual),
    actualValue: actual,
    baselineDisplay: formatCount(baseline),
    baselineValue: baseline,
    baselineSourceLabel: params.baselineSourceLabel,
    deltaDisplay: formatPctDelta(pctDiff),
    verdict,
  };
}

function evaluateRateMetric(params: {
  key: "er" | "saveRate";
  label: string;
  actualValue: number | null;
  baselineValue: number | null;
  baselineSourceLabel: string;
  isSnapshotUnavailable: boolean;
}): OutcomeMetricComparison {
  const actual = isFiniteNumber(params.actualValue) ? params.actualValue : null;
  const baseline = isFiniteNumber(params.baselineValue)
    ? params.baselineValue
    : null;

  let verdict: OutcomeMetricVerdict = "inconclusive";
  let deltaDisplay: string | null = null;

  if (
    !params.isSnapshotUnavailable &&
    actual !== null &&
    baseline !== null &&
    baseline > 0
  ) {
    const ppDiff = actual - baseline;
    const pctDiff = computeBaselineDeltaPct(actual, baseline);
    deltaDisplay = formatPpDelta(ppDiff);

    if (
      (pctDiff !== null && pctDiff >= RELATIVE_CHANGE_THRESHOLD_PCT) ||
      ppDiff >= RATE_CHANGE_THRESHOLD_PP
    ) {
      verdict = "improved";
    } else if (
      (pctDiff !== null && pctDiff <= -RELATIVE_CHANGE_THRESHOLD_PCT) ||
      ppDiff <= -RATE_CHANGE_THRESHOLD_PP
    ) {
      verdict = "declined";
    } else {
      verdict = "similar";
    }
  }

  return {
    key: params.key,
    label: params.label,
    actualDisplay: formatPct(actual),
    actualValue: actual,
    baselineDisplay: formatPct(baseline),
    baselineValue: baseline,
    baselineSourceLabel: params.baselineSourceLabel,
    deltaDisplay,
    verdict,
  };
}

function evaluateEnquiriesMetric(params: {
  actualCount: number;
  sourceContext: SourceRecommendationContext | null;
  isSnapshotUnavailable: boolean;
}): OutcomeMetricComparison {
  const perf = params.sourceContext?.performanceEvidence ?? null;
  const biz = params.sourceContext?.businessEvidence ?? null;
  const actual = isFiniteNumber(params.actualCount) ? params.actualCount : 0;

  const topicPostDenominator =
    perf && isFiniteNumber(perf.matchedPostCount) && perf.matchedPostCount > 0
      ? perf.matchedPostCount
      : biz && biz.matchedTopicPostsWithEnquiries > 0
        ? biz.matchedTopicPostsWithEnquiries
        : 0;

  const matchedTopicAvgEnquiries =
    biz && topicPostDenominator > 0 && biz.matchedTopicEnquiries > 0
      ? biz.matchedTopicEnquiries / topicPostDenominator
      : null;

  const hasPriorTopicEnquiries = Boolean(biz && biz.matchedTopicEnquiries > 0);

  let baselineValue: number | null = matchedTopicAvgEnquiries;
  let baselineDisplay = "No prior enquiries";
  let baselineSourceLabel = params.sourceContext
    ? "Saved enquiry baseline"
    : "No baseline available";
  let deltaDisplay: string | null = null;
  let verdict: OutcomeMetricVerdict = "inconclusive";

  if (matchedTopicAvgEnquiries !== null) {
    baselineDisplay = `${matchedTopicAvgEnquiries.toFixed(1)} / post`;
    baselineSourceLabel = "Matched topic enquiry avg";
  } else if (hasPriorTopicEnquiries && biz) {
    baselineValue = biz.matchedTopicEnquiries;
    baselineDisplay = `${biz.matchedTopicEnquiries} total`;
    baselineSourceLabel = "Matched topic enquiries";
  }

  if (!params.isSnapshotUnavailable) {
    if (matchedTopicAvgEnquiries !== null) {
      const diff = actual - matchedTopicAvgEnquiries;
      if (Math.abs(diff) < 0.05) {
        verdict = "similar";
        deltaDisplay = "Matches topic avg";
      } else if (diff > 0) {
        verdict = "improved";
        deltaDisplay = `+${diff.toFixed(1)} vs topic avg`;
      } else {
        verdict = "declined";
        deltaDisplay =
          actual === 0
            ? "0 vs prior topic avg"
            : `${diff.toFixed(1)} vs topic avg`;
      }
    } else if (hasPriorTopicEnquiries) {
      if (actual > 0) {
        verdict = "improved";
        deltaDisplay = `+${actual} attributed ${actual === 1 ? "enquiry" : "enquiries"}`;
      } else {
        verdict = "declined";
        deltaDisplay = "0 vs prior topic enquiries";
      }
    } else if (actual > 0) {
      verdict = "improved";
      deltaDisplay = `+${actual} attributed ${actual === 1 ? "enquiry" : "enquiries"}`;
    } else {
      verdict = "inconclusive";
      deltaDisplay = null;
    }
  }

  return {
    key: "enquiries",
    label: "Enquiries",
    actualDisplay: formatCount(actual),
    actualValue: actual,
    baselineDisplay,
    baselineValue,
    baselineSourceLabel,
    deltaDisplay,
    verdict,
  };
}

function buildHeadline(params: {
  isSnapshotUnavailable: boolean;
  improvedCount: number;
  declinedCount: number;
  similarCount: number;
}): string {
  if (params.isSnapshotUnavailable) {
    return "Post stats are still processing or unavailable — check back after the next sync.";
  }
  if (params.improvedCount > 0 && params.declinedCount === 0) {
    return `Improved on ${params.improvedCount} ${params.improvedCount === 1 ? "metric" : "metrics"} vs baseline.`;
  }
  if (params.declinedCount > 0 && params.improvedCount === 0) {
    return `Below baseline on ${params.declinedCount} ${params.declinedCount === 1 ? "metric" : "metrics"}.`;
  }
  if (params.improvedCount > 0 && params.declinedCount > 0) {
    return `Mixed result: ${params.improvedCount} improved and ${params.declinedCount} below baseline.`;
  }
  if (params.similarCount > 0) {
    return "Tracking similar to earlier baseline metrics.";
  }
  return "Not enough baseline data yet to evaluate this post.";
}

/**
 * Compares a linked Instagram post's actual metrics against the saved
 * recommendation/baseline evidence without ever claiming causation.
 */
export function evaluateRecommendationOutcome(input: {
  contentId: string;
  actual: {
    views: number | null;
    reach: number | null;
    engagementRateByReach: number | null;
    saveRateByReach: number | null;
    attributedLeadCount: number;
    snapshotStatus?: string | null;
  };
  currentPeerBaseline?: {
    medianViews?: number | null;
  };
  sourceContext: SourceRecommendationContext | null;
}): RecommendationOutcomeComparison {
  const isSnapshotUnavailable =
    input.actual.snapshotStatus == null ||
    input.actual.snapshotStatus === "pending_processing" ||
    input.actual.snapshotStatus === "error" ||
    input.actual.snapshotStatus === "permission_missing" ||
    input.actual.snapshotStatus === "unavailable";

  const perf = input.sourceContext?.performanceEvidence ?? null;
  const savedBaselineLabel = perf?.matchedMainTopic
    ? "Saved topic baseline"
    : "Saved recommendation baseline";

  let viewsBaselineValue: number | null = null;
  let viewsBaselineSourceLabel = "No baseline available";
  if (isFiniteNumber(perf?.medianViews)) {
    viewsBaselineValue = perf!.medianViews;
    viewsBaselineSourceLabel = savedBaselineLabel;
  } else if (isFiniteNumber(perf?.usualMedianViews)) {
    viewsBaselineValue = perf!.usualMedianViews;
    viewsBaselineSourceLabel = "Saved account median";
  } else if (isFiniteNumber(input.currentPeerBaseline?.medianViews)) {
    viewsBaselineValue = input.currentPeerBaseline!.medianViews ?? null;
    viewsBaselineSourceLabel = "Current peer median";
  }

  const reachBaselineValue = isFiniteNumber(perf?.medianReach)
    ? perf!.medianReach
    : null;
  const reachBaselineSourceLabel =
    reachBaselineValue !== null ? savedBaselineLabel : "No baseline available";

  const erBaselineValue = isFiniteNumber(perf?.medianEngagementRateByReach)
    ? perf!.medianEngagementRateByReach
    : null;
  const erBaselineSourceLabel =
    erBaselineValue !== null ? savedBaselineLabel : "No baseline available";

  let saveRateBaselineValue: number | null = null;
  let saveRateBaselineSourceLabel = "No baseline available";
  if (isFiniteNumber(perf?.medianSaveRateByReach)) {
    saveRateBaselineValue = perf!.medianSaveRateByReach;
    saveRateBaselineSourceLabel = savedBaselineLabel;
  } else if (isFiniteNumber(perf?.usualMedianSaveRateByReach)) {
    saveRateBaselineValue = perf!.usualMedianSaveRateByReach;
    saveRateBaselineSourceLabel = "Saved account median";
  }

  const metrics: OutcomeMetricComparison[] = [
    evaluateVolumeMetric({
      key: "views",
      label: "Views",
      actualValue: input.actual.views,
      baselineValue: viewsBaselineValue,
      baselineSourceLabel: viewsBaselineSourceLabel,
      isSnapshotUnavailable,
    }),
    evaluateVolumeMetric({
      key: "reach",
      label: "Reach",
      actualValue: input.actual.reach,
      baselineValue: reachBaselineValue,
      baselineSourceLabel: reachBaselineSourceLabel,
      isSnapshotUnavailable,
    }),
    evaluateRateMetric({
      key: "er",
      label: "Engagement Rate",
      actualValue: input.actual.engagementRateByReach,
      baselineValue: erBaselineValue,
      baselineSourceLabel: erBaselineSourceLabel,
      isSnapshotUnavailable,
    }),
    evaluateRateMetric({
      key: "saveRate",
      label: "Save Rate",
      actualValue: input.actual.saveRateByReach,
      baselineValue: saveRateBaselineValue,
      baselineSourceLabel: saveRateBaselineSourceLabel,
      isSnapshotUnavailable,
    }),
    evaluateEnquiriesMetric({
      actualCount: input.actual.attributedLeadCount,
      sourceContext: input.sourceContext,
      isSnapshotUnavailable,
    }),
  ];

  let improvedCount = 0;
  let declinedCount = 0;
  let similarCount = 0;
  let inconclusiveCount = 0;

  for (const metric of metrics) {
    switch (metric.verdict) {
      case "improved":
        improvedCount += 1;
        break;
      case "declined":
        declinedCount += 1;
        break;
      case "similar":
        similarCount += 1;
        break;
      case "inconclusive":
        inconclusiveCount += 1;
        break;
    }
  }

  const experiment = input.sourceContext?.experiment ?? null;

  return {
    contentId: input.contentId,
    hasRecommendationContext: input.sourceContext !== null,
    headline: buildHeadline({
      isSnapshotUnavailable,
      improvedCount,
      declinedCount,
      similarCount,
    }),
    improvedCount,
    declinedCount,
    similarCount,
    inconclusiveCount,
    metrics,
    experimentReview: experiment
      ? {
          whatToChangeOrTest: experiment.whatToChangeOrTest,
          whatToObserve: experiment.whatToObserve,
          disclaimer: experiment.disclaimer,
        }
      : null,
    causationNote: CAUSATION_NOTE,
  };
}
