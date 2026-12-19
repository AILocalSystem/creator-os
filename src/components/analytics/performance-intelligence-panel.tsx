"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatIstShortDate,
  formatIstTimestamp,
  formatNullableInteger,
  formatNullablePercent,
  formatWatchTimeMs,
  MetricSourceLabel,
  resolveMissingMetricLabel,
  SnapshotStatusBadge,
} from "@/components/analytics/analytics-badges";
import { WhatCanILearnPanel } from "@/components/analytics/what-can-i-learn-panel";
import {
  formatLeadIntentLabel,
  formatLeadStageLabel,
  formatLeadStatusLabel,
} from "@/lib/display";
import {
  CTA_TYPE_LABELS,
  EDITORIAL_FORMAT_LABELS,
  HOOK_PATTERN_LABELS,
  type CtaType,
  type EditorialFormat,
  type HookPattern,
} from "@/lib/intelligence/classification-constants";
import type { ContentPatternDiscoveryResult } from "@/lib/intelligence/pattern-discovery";
import type {
  ClassificationResolutionSource,
  PerformanceDateRange,
  PerformanceIntelligenceData,
  PostPerformanceIntelligence,
} from "@/lib/intelligence/performance-intelligence";
import {
  POST_AGE_BUCKET_LABELS,
  SAMPLE_CONFIDENCE_DISCLOSURE,
  SAMPLE_CONFIDENCE_LABELS,
  formatSampleComparisonLabel,
  type MetricPeerComparison,
  type MetricStatusCode,
  type SampleConfidenceTier,
} from "@/lib/intelligence/performance-metrics";
import {
  STUDIO_LANGUAGE_LABELS,
  STUDIO_TONE_LABELS,
  type StudioLanguage,
  type StudioTone,
} from "@/lib/studio/constants";

export const UNVERIFIED_PILLAR_FILTER = "__unverified__";

export interface PerformanceIntelligenceFilterState {
  intelRange: PerformanceDateRange;
  vPillar: string;
  vFormat: string;
  vLanguage: string;
}

export type IntelligenceSortKey =
  | "newest"
  | "views_vs_median"
  | "er_vs_median"
  | "save_rate_vs_median"
  | "leads";

const INTEL_RANGE_LABELS: Record<PerformanceDateRange, string> = {
  all: "All time",
  "90d": "Last 90 days",
  "30d": "Last 30 days",
  "7d": "Last 7 days",
};

const INTEL_SORT_LABELS: Record<IntelligenceSortKey, string> = {
  newest: "Newest published",
  views_vs_median: "Top reach & views",
  er_vs_median: "Top engagement rate",
  save_rate_vs_median: "Top save rate",
  leads: "Most enquiries",
};

const INT_FORMATTER = new Intl.NumberFormat("en-US");

type MetricFormattingKind = "integer" | "percent" | "ratio" | "watch_time";

function formatEditorialFormatLabel(value: string | null | undefined): string {
  if (!value) return "Unassigned";
  return EDITORIAL_FORMAT_LABELS[value as EditorialFormat] ?? value;
}

function formatLanguageLabel(value: string | null | undefined): string {
  if (!value) return "Unassigned";
  return STUDIO_LANGUAGE_LABELS[value as StudioLanguage] ?? value;
}

function formatToneLabel(value: string | null | undefined): string {
  if (!value) return "Unassigned";
  return STUDIO_TONE_LABELS[value as StudioTone] ?? value;
}

function formatHookPatternLabel(value: string | null | undefined): string {
  if (!value) return "Unassigned";
  return HOOK_PATTERN_LABELS[value as HookPattern] ?? value;
}

function formatCtaTypeLabel(value: string | null | undefined): string {
  if (!value) return "Unassigned";
  return CTA_TYPE_LABELS[value as CtaType] ?? value;
}

function formatViewsPerReach(
  value: number | null | undefined,
  options?: { metricStatus?: MetricStatusCode | null; snapshotStatus?: string | null }
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return resolveMissingMetricLabel({
      metricStatus: options?.metricStatus ?? undefined,
      snapshotStatus: options?.snapshotStatus ?? null,
    });
  }
  return `${value.toFixed(2)}×`;
}

function formatMetricValue(
  value: number | null | undefined,
  kind: MetricFormattingKind,
  options?: { metricStatus?: MetricStatusCode | null; snapshotStatus?: string | null }
): string {
  if (kind === "integer") {
    return formatNullableInteger(value, {
      metricStatus: options?.metricStatus ?? undefined,
      snapshotStatus: options?.snapshotStatus ?? null,
    });
  }
  if (kind === "percent") {
    return formatNullablePercent(value, {
      decimals: 2,
      metricStatus: options?.metricStatus ?? undefined,
      snapshotStatus: options?.snapshotStatus ?? null,
    });
  }
  if (kind === "watch_time") {
    return formatWatchTimeMs(value, {
      metricStatus: options?.metricStatus ?? undefined,
      snapshotStatus: options?.snapshotStatus ?? null,
    });
  }
  return formatViewsPerReach(value, options);
}

function formatSignedAbsoluteDiff(
  diff: number | null | undefined,
  kind: MetricFormattingKind
): string {
  if (diff === null || diff === undefined || !Number.isFinite(diff)) {
    return "—";
  }
  if (kind === "integer") {
    const rounded = Math.round(diff);
    return `${rounded > 0 ? "+" : ""}${INT_FORMATTER.format(rounded)}`;
  }
  if (kind === "percent") {
    return `${diff > 0 ? "+" : ""}${diff.toFixed(2)} pts`;
  }
  if (kind === "watch_time") {
    if (diff === 0) return "0s";
    const sign = diff > 0 ? "+" : "-";
    return `${sign}${formatWatchTimeMs(Math.abs(diff))}`;
  }
  return `${diff > 0 ? "+" : ""}${diff.toFixed(2)}×`;
}

function formatPctDiffLabel(comparison: MetricPeerComparison): string {
  if (comparison.actual === null || comparison.baselineMedian === null) {
    return "Unavailable";
  }
  if (comparison.baselineMedian === 0) {
    return "N/A (median 0)";
  }
  if (comparison.baselineMedian < 0) {
    return "N/A (median < 0)";
  }
  if (comparison.pctDiff === null || !Number.isFinite(comparison.pctDiff)) {
    return "Unavailable";
  }
  const rounded = Math.round(comparison.pctDiff * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}%`;
}

function compareByMetricComparison(
  aComp: MetricPeerComparison,
  bComp: MetricPeerComparison,
  aPublishedAt: string | null,
  bPublishedAt: string | null
): number {
  const aHasPct = aComp.pctDiff !== null && Number.isFinite(aComp.pctDiff);
  const bHasPct = bComp.pctDiff !== null && Number.isFinite(bComp.pctDiff);
  if (aHasPct && bHasPct) {
    return (bComp.pctDiff as number) - (aComp.pctDiff as number);
  }
  if (aHasPct !== bHasPct) return aHasPct ? -1 : 1;

  const aHasAbs =
    aComp.absoluteDiff !== null && Number.isFinite(aComp.absoluteDiff);
  const bHasAbs =
    bComp.absoluteDiff !== null && Number.isFinite(bComp.absoluteDiff);
  if (aHasAbs && bHasAbs) {
    return (bComp.absoluteDiff as number) - (aComp.absoluteDiff as number);
  }
  if (aHasAbs !== bHasAbs) return aHasAbs ? -1 : 1;

  const aHasActual = aComp.actual !== null && Number.isFinite(aComp.actual);
  const bHasActual = bComp.actual !== null && Number.isFinite(bComp.actual);
  if (aHasActual && bHasActual) {
    return (bComp.actual as number) - (aComp.actual as number);
  }
  if (aHasActual !== bHasActual) return aHasActual ? -1 : 1;

  const aTime = aPublishedAt ? new Date(aPublishedAt).getTime() : 0;
  const bTime = bPublishedAt ? new Date(bPublishedAt).getTime() : 0;
  return bTime - aTime;
}

function resolveSummaryWatchTimeFallback(
  posts: readonly PostPerformanceIntelligence[]
): string {
  if (posts.length === 0) return "—";
  const allNonReel = posts.every((p) => !p.resonance.watchTimeSupported);
  if (allNonReel) return "N/A (Format)";
  const hasPending = posts.some(
    (p) =>
      p.resonance.avgWatchTimeMsComparison.status === "null_pending" ||
      p.snapshotStatus === "pending_processing"
  );
  if (hasPending) return "Pending (< 48h)";
  return "Unavailable";
}

function ConfidenceTierBadge({
  tier,
  sampleCount,
  unitLabel = "Posts",
}: {
  tier: SampleConfidenceTier;
  sampleCount?: number;
  unitLabel?: string;
}) {
  const label = formatSampleComparisonLabel(tier, sampleCount, unitLabel);

  if (tier === "insufficient") {
    return (
      <Badge
        variant="outline"
        className="text-muted-foreground font-normal max-w-full whitespace-normal text-left h-auto"
        title={SAMPLE_CONFIDENCE_LABELS[tier]}
      >
        {label}
      </Badge>
    );
  }
  if (tier === "low") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 font-normal max-w-full whitespace-normal text-left h-auto"
        title={SAMPLE_CONFIDENCE_LABELS[tier]}
      >
        {label}
      </Badge>
    );
  }
  if (tier === "moderate") {
    return (
      <Badge
        variant="secondary"
        className="font-normal max-w-full whitespace-normal text-left h-auto"
        title={SAMPLE_CONFIDENCE_LABELS[tier]}
      >
        {label}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="border-foreground/30 bg-background text-foreground font-medium max-w-full whitespace-normal text-left h-auto"
      title={SAMPLE_CONFIDENCE_LABELS[tier]}
    >
      {label}
    </Badge>
  );
}

function PeerDeltaPill({
  comparison,
  kind,
}: {
  comparison: MetricPeerComparison;
  kind: MetricFormattingKind;
}) {
  if (comparison.actual === null || comparison.baselineMedian === null) {
    return (
      <Badge
        variant="outline"
        className="text-muted-foreground font-mono text-[11px] font-normal max-w-full whitespace-normal text-left h-auto"
      >
        {comparison.confidenceTier === "insufficient"
          ? `No peer median (${comparison.sampleCount} ${comparison.sampleCount === 1 ? "post" : "posts"})`
          : "Delta unavailable"}
      </Badge>
    );
  }

  const absLabel = formatSignedAbsoluteDiff(comparison.absoluteDiff, kind);
  const pctLabel = formatPctDiffLabel(comparison);
  const text = `${absLabel} · ${pctLabel}`;

  // Neutral interpretation (e.g. replay depth or zero peer median) NEVER gets good/bad styling.
  if (comparison.direction === "neutral") {
    return (
      <Badge
        variant="outline"
        className="font-mono text-[11px] font-normal text-foreground max-w-full whitespace-normal text-left h-auto"
      >
        {text}
      </Badge>
    );
  }
  if (comparison.direction === "above") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
      >
        {text}
      </Badge>
    );
  }
  if (comparison.direction === "below") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
      >
        {text}
      </Badge>
    );
  }
  if (comparison.direction === "near") {
    return (
      <Badge
        variant="secondary"
        className="font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
      >
        {text}
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className="text-muted-foreground font-mono text-[11px] font-normal max-w-full whitespace-normal text-left h-auto"
    >
      Unavailable
    </Badge>
  );
}

function ClassificationStatusBadge({
  source,
}: {
  source: ClassificationResolutionSource;
}) {
  if (source === "master_synced") {
    return (
      <Badge variant="secondary" className="max-w-full whitespace-normal text-left h-auto">
        From Studio Draft
      </Badge>
    );
  }
  if (source === "manual") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 max-w-full whitespace-normal text-left h-auto"
      >
        Confirmed
      </Badge>
    );
  }
  if (source === "staged_ai") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 max-w-full whitespace-normal text-left h-auto"
      >
        AI Suggestion Ready
      </Badge>
    );
  }
  if (source === "unverified_ai") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 max-w-full whitespace-normal text-left h-auto"
      >
        AI Suggestion (Unconfirmed)
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="text-muted-foreground max-w-full whitespace-normal text-left h-auto"
    >
      Needs Organizing
    </Badge>
  );
}

function buildPostPlainSummary(post: PostPerformanceIntelligence): string {
  const parts: string[] = [];

  if (post.discovery.views !== null) {
    parts.push(`${INT_FORMATTER.format(Math.round(post.discovery.views))} views`);
  } else if (post.snapshotStatus === "pending_processing") {
    parts.push("Stats pending (< 48h)");
  } else if (post.snapshotStatus === null) {
    parts.push("Stats not synced yet");
  } else {
    parts.push("Views unavailable");
  }

  const vc = post.discovery.viewsComparison;
  if (vc.actual !== null && vc.baselineMedian !== null) {
    if (vc.pctDiff !== null && Number.isFinite(vc.pctDiff)) {
      const roundedPct = Math.round(vc.pctDiff);
      parts.push(
        `${roundedPct >= 0 ? "+" : ""}${roundedPct}% vs your usual ${post.canonicalFormatLabel} (${INT_FORMATTER.format(Math.round(vc.baselineMedian))})`
      );
    } else if (vc.baselineMedian === 0 && vc.absoluteDiff !== null) {
      const roundedAbs = Math.round(vc.absoluteDiff);
      parts.push(
        `${roundedAbs >= 0 ? "+" : ""}${INT_FORMATTER.format(roundedAbs)} vs your usual ${post.canonicalFormatLabel} (0)`
      );
    }
  }

  if (post.business.attributedLeadCount > 0) {
    parts.push(
      `${post.business.attributedLeadCount} enquir${post.business.attributedLeadCount === 1 ? "y" : "ies"}`
    );
  }

  if (!post.classification.verified) {
    parts.push("Waiting for confirmed topic/opening");
  }

  return parts.join(" · ");
}

function buildTrySimilarStudioHref(post: PostPerformanceIntelligence): string {
  const params = new URLSearchParams();
  const rawTopicSource =
    post.masterContentTitle?.trim() ||
    post.title?.trim() ||
    post.caption?.trim() ||
    (post.classification.verified ? post.classification.verifiedPillar?.trim() : "") ||
    "";
  const cleanedTopic = rawTopicSource.replace(/\s+/g, " ").trim().slice(0, 120);
  if (cleanedTopic) {
    params.set("topic", cleanedTopic);
  }
  if (post.classification.verified && post.classification.verifiedPillar) {
    params.set("pillar", post.classification.verifiedPillar);
  }
  params.set("sourcePostId", post.id);
  params.set("accountId", post.accountId);
  const qs = params.toString();
  return qs ? `/studio/new?${qs}` : "/studio/new";
}

function buildReachTakeaway(
  discovery: PerformanceIntelligenceData["dimensionSummaries"]["discovery"]
): string {
  if (discovery.postCount === 0) {
    return "No posts match the current view yet.";
  }
  if (discovery.medianViews !== null && discovery.medianReach !== null) {
    const replayText =
      discovery.medianViewsPerReachedAccount !== null
        ? ` (${discovery.medianViewsPerReachedAccount.toFixed(2)}× average views per person reached)`
        : "";
    const base = `Your typical post gets ${formatNullableInteger(discovery.medianViews)} views across ${formatNullableInteger(discovery.medianReach)} people reached${replayText}.`;
    return discovery.confidenceTier === "insufficient"
      ? `${base} Fewer than 3 posts so far — keep syncing to establish your usual benchmark.`
      : base;
  }
  return "Views or reach haven't finished syncing for enough posts in this view yet.";
}

function buildReactionsTakeaway(
  engagement: PerformanceIntelligenceData["dimensionSummaries"]["engagement"]
): string {
  if (engagement.postCount === 0) {
    return "No posts match the current view yet.";
  }
  if (engagement.medianEngagementRateByReach !== null) {
    const commentPart =
      engagement.medianCommentRateByReach !== null
        ? ` (median comment rate ${formatNullablePercent(engagement.medianCommentRateByReach, { decimals: 2 })})`
        : "";
    return `About ${formatNullablePercent(engagement.medianEngagementRateByReach, { decimals: 2 })} of reached viewers reacted or commented${commentPart}.`;
  }
  return "Engagement rate stays blank until post reach is available.";
}

function buildResonanceTakeaway(
  resonance: PerformanceIntelligenceData["dimensionSummaries"]["resonance"]
): string {
  if (resonance.postCount === 0) {
    return "No posts match the current view yet.";
  }
  if (
    resonance.medianSaveRateByReach !== null ||
    resonance.medianShareRateByReach !== null
  ) {
    const watchPart =
      resonance.medianAvgWatchTimeMs !== null
        ? `, with ${formatWatchTimeMs(resonance.medianAvgWatchTimeMs)} average Reel watch time`
        : "";
    return `Typical save rate is ${formatNullablePercent(resonance.medianSaveRateByReach, { decimals: 2 })} and share rate is ${formatNullablePercent(resonance.medianShareRateByReach, { decimals: 2 })}${watchPart}.`;
  }
  return "Saves and shares appear once post reach and interactions finish syncing.";
}

function buildEnquiriesTakeaway(
  business: PerformanceIntelligenceData["dimensionSummaries"]["business"]
): string {
  if (business.postCount === 0) {
    return "No posts match the current view yet.";
  }
  if (business.totalAttributedLeads > 0) {
    const highIntentPart =
      business.highIntentLeadCount > 0
        ? ` (${business.highIntentLeadCount} high-intent)`
        : "";
    return `${business.totalAttributedLeads} direct comment enquir${business.totalAttributedLeads === 1 ? "y" : "ies"} came from ${business.postsWithAttributedLeads} post${business.postsWithAttributedLeads === 1 ? "" : "s"}${highIntentPart}.`;
  }
  return "No enquiries linked to posts in this view yet.";
}

function DimensionStatTile({
  label,
  value,
  subtext,
  neutralTag,
}: {
  label: string;
  value: string;
  subtext?: string;
  neutralTag?: string;
}) {
  return (
    <div className="rounded-lg border bg-muted/20 p-2.5 min-w-0 flex flex-col gap-0.5">
      <div className="text-[11px] text-muted-foreground leading-snug break-words">
        {label}
      </div>
      <div className="text-sm sm:text-base font-semibold font-mono tabular-nums text-foreground break-words">
        {value}
      </div>
      {neutralTag && (
        <span className="inline-flex w-fit rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground bg-background">
          {neutralTag}
        </span>
      )}
      {subtext && (
        <div className="text-[11px] text-muted-foreground leading-tight break-words">
          {subtext}
        </div>
      )}
    </div>
  );
}

export function PerformanceIntelligencePanel({
  data,
  patternDiscovery,
  filters,
  activeAccountId,
  accounts,
  onFiltersChange,
  onResetFilters,
  onNavigateToReadiness,
}: {
  data: PerformanceIntelligenceData;
  patternDiscovery: ContentPatternDiscoveryResult;
  filters: PerformanceIntelligenceFilterState;
  activeAccountId: string;
  accounts: Array<{ id: string; username: string }>;
  onFiltersChange: (patch: Partial<PerformanceIntelligenceFilterState>) => void;
  onResetFilters: () => void;
  onNavigateToReadiness?: () => void;
}) {
  const [sortBy, setSortBy] = useState<IntelligenceSortKey>("newest");
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [showMethodology, setShowMethodology] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const sortedPosts = useMemo(() => {
    const copy = [...data.posts];
    copy.sort((a, b) => {
      if (sortBy === "views_vs_median") {
        return compareByMetricComparison(
          a.discovery.viewsComparison,
          b.discovery.viewsComparison,
          a.publishedAt,
          b.publishedAt
        );
      }
      if (sortBy === "er_vs_median") {
        return compareByMetricComparison(
          a.engagement.engagementRateByReachComparison,
          b.engagement.engagementRateByReachComparison,
          a.publishedAt,
          b.publishedAt
        );
      }
      if (sortBy === "save_rate_vs_median") {
        return compareByMetricComparison(
          a.resonance.saveRateByReachComparison,
          b.resonance.saveRateByReachComparison,
          a.publishedAt,
          b.publishedAt
        );
      }
      if (sortBy === "leads") {
        const countDiff =
          b.business.attributedLeadCount - a.business.attributedLeadCount;
        if (countDiff !== 0) return countDiff;
        const scoreDiff =
          (b.business.maxLeadScore ?? -1) - (a.business.maxLeadScore ?? -1);
        if (scoreDiff !== 0) return scoreDiff;
      }
      const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
      const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
      if (bTime !== aTime) return bTime - aTime;
      return a.id.localeCompare(b.id);
    });
    return copy;
  }, [data.posts, sortBy]);

  const activeIntelligenceFilterCount = [
    filters.intelRange !== "all",
    filters.vPillar !== "all",
    filters.vFormat !== "all",
    filters.vLanguage !== "all",
  ].filter(Boolean).length;
  const hasActiveIntelligenceFilters = activeIntelligenceFilterCount > 0;

  const activeAccountLabel =
    activeAccountId !== "all"
      ? accounts.find((a) => a.id === activeAccountId)?.username ?? null
      : null;

  const {
    classificationCoverage,
    dimensionSummaries,
    verifiedFilterOptions,
    accountPeerBaselines,
    accountSnapshotSeparation,
    globalLimitations,
  } = data;

  const { discovery, engagement, resonance, business } = dimensionSummaries;

  const erSampleCount = useMemo(
    () =>
      data.posts.filter((p) => p.engagement.engagementRateByReach !== null).length,
    [data.posts]
  );

  const watchTimeMissingFallback = useMemo(
    () => resolveSummaryWatchTimeFallback(data.posts),
    [data.posts]
  );

  const additionalGlobalLimitations = useMemo(
    () =>
      globalLimitations.filter(
        (note) => note !== SAMPLE_CONFIDENCE_DISCLOSURE
      ),
    [globalLimitations]
  );

  return (
    <div className="flex flex-col gap-5 min-w-0">
      {/* 1. Header & Compact Collapsible Methodology Strip */}
      <Card>
        <CardHeader className="gap-3 pb-3">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>What&apos;s Working?</CardTitle>
                <Badge variant="outline">4 Key Outcomes</Badge>
                {activeAccountLabel && (
                  <Badge variant="secondary">@{activeAccountLabel}</Badge>
                )}
              </div>
              <CardDescription>
                Compares each post against your usual Reel across reach,
                reactions, saves/shares, and direct enquiries.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Badge variant="secondary" className="font-mono">
                <ShieldCheck className="size-3" />
                {classificationCoverage.verifiedCount}/
                {classificationCoverage.totalPosts} Organized
                {classificationCoverage.verifiedPct !== null
                  ? ` (${classificationCoverage.verifiedPct}%)`
                  : ""}
              </Badge>
              <a
                href="#what-can-i-learn"
                className={buttonVariants({ size: "xs", variant: "ghost" })}
              >
                What Can I Learn?
              </a>
              {onNavigateToReadiness && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={onNavigateToReadiness}
                >
                  Organize Past Posts
                </Button>
              )}
            </div>
          </div>

          {/* Compact single-strip summary + collapsible Notes & methodology */}
          <div className="rounded-lg border bg-muted/20 px-3 py-2 flex flex-col gap-2 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-muted-foreground break-words">
                <strong className="text-foreground font-medium">
                  {classificationCoverage.verifiedCount}/
                  {classificationCoverage.totalPosts} posts organized
                </strong>{" "}
                · Comparing against your usual Reel · Correlations show trends,
                not proof
              </span>
              <button
                type="button"
                aria-expanded={showMethodology}
                onClick={() => setShowMethodology((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:text-muted-foreground shrink-0 self-start sm:self-auto"
              >
                <Info className="size-3.5" />
                <span>Notes &amp; methodology</span>
                {showMethodology ? (
                  <ChevronUp className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
              </button>
            </div>

            {showMethodology && (
              <div className="border-t pt-2.5 flex flex-col gap-2.5">
                {/* Classification coverage breakdown */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge variant="outline" className="font-mono">
                    From Studio: {classificationCoverage.masterSyncedCount}
                  </Badge>
                  <Badge variant="outline" className="font-mono">
                    Confirmed: {classificationCoverage.manualVerifiedCount}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="font-mono border-amber-300 bg-amber-50/70 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                  >
                    AI Ready for Review: {classificationCoverage.stagedAiCount}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="font-mono border-amber-300 bg-amber-50/70 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                  >
                    Unconfirmed AI: {classificationCoverage.unverifiedAiCount}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="font-mono text-muted-foreground"
                  >
                    Needs Organizing: {classificationCoverage.unclassifiedCount}
                  </Badge>
                </div>

                {/* Explicit verification & missing duration callout */}
                <div
                  role="note"
                  className="flex items-start gap-2 rounded-lg border border-amber-400/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="font-medium">
                      AI suggestions are NOT treated as confirmed until you review
                      and confirm them (or link a Studio draft). Video completion
                      % is hidden when Instagram doesn&apos;t share video length.
                    </span>
                    <span className="text-[11px] opacity-90">
                      {SAMPLE_CONFIDENCE_DISCLOSURE}
                    </span>
                  </div>
                </div>

                {/* Account snapshot separation & global limitations */}
                <div className="rounded-lg border bg-background px-3 py-2 text-xs text-muted-foreground flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-foreground font-medium">
                    <span>Whole-Account Totals &amp; Data Limitations</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      Account snapshots kept separate:{" "}
                      {accountSnapshotSeparation.accountDailySnapshotCount} daily ·{" "}
                      {accountSnapshotSeparation.accountPeriodSnapshotCount} period
                    </span>
                  </div>
                  <p className="text-[11px] text-foreground/90">
                    {accountSnapshotSeparation.note}
                  </p>
                  {additionalGlobalLimitations.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {additionalGlobalLimitations.map((item) => (
                        <li key={item} className="break-words">
                          {item}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        </CardHeader>
      </Card>

      {/* 2. Filter Controls & Sort Bar */}
      <div className="rounded-xl border bg-card p-3 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2 md:hidden">
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-expanded={showMobileFilters}
            onClick={() => setShowMobileFilters((prev) => !prev)}
            className="gap-1.5 shrink-0"
          >
            <SlidersHorizontal className="size-3.5" />
            <span>Filters</span>
            {activeIntelligenceFilterCount > 0 && (
              <Badge variant="secondary" className="h-4 px-1.5 font-mono text-[10px]">
                {activeIntelligenceFilterCount}
              </Badge>
            )}
            {showMobileFilters ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
          </Button>

          <div className="flex-1 min-w-0">
            <Select
              value={sortBy}
              onValueChange={(v) => {
                if (v) setSortBy(v as IntelligenceSortKey);
              }}
            >
              <SelectTrigger
                className="w-full"
                size="sm"
                aria-label="Sort posts"
              >
                <SelectValue>
                  {(v: string | null) =>
                    v && v in INTEL_SORT_LABELS
                      ? INTEL_SORT_LABELS[v as IntelligenceSortKey]
                      : "Newest published"
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(INTEL_SORT_LABELS) as IntelligenceSortKey[]).map(
                  (key) => (
                    <SelectItem key={key} value={key}>
                      {INTEL_SORT_LABELS[key]}
                    </SelectItem>
                  )
                )}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div
          className={`${
            showMobileFilters ? "grid" : "hidden"
          } grid-cols-2 md:flex md:flex-row md:flex-wrap items-stretch md:items-center gap-2.5`}
        >
          {/* Date range */}
          <div className="w-full md:w-auto">
            <Select
              value={filters.intelRange}
              onValueChange={(v) => {
                if (v) {
                  onFiltersChange({ intelRange: v as PerformanceDateRange });
                }
              }}
            >
              <SelectTrigger
                className="w-full md:w-36"
                size="sm"
                aria-label="Date range"
              >
                <SelectValue>
                  {(v: string | null) =>
                    v && v in INTEL_RANGE_LABELS
                      ? INTEL_RANGE_LABELS[v as PerformanceDateRange]
                      : "All time"
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(
                  ["all", "90d", "30d", "7d"] as PerformanceDateRange[]
                ).map((key) => (
                  <SelectItem key={key} value={key}>
                    {INTEL_RANGE_LABELS[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Verified Content Pillar / Topic */}
          <div className="w-full md:w-auto">
            <Select
              value={filters.vPillar}
              onValueChange={(v) => {
                if (v) onFiltersChange({ vPillar: v });
              }}
            >
              <SelectTrigger
                className="w-full md:w-48"
                size="sm"
                aria-label="Confirmed topic filter"
              >
                <SelectValue>
                  {(v: string | null) => {
                    if (!v || v === "all") return "All confirmed topics";
                    if (v === UNVERIFIED_PILLAR_FILTER) {
                      return "Needs topic / unverified";
                    }
                    return v;
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All confirmed topics</SelectItem>
                {verifiedFilterOptions.pillars.map((pillar) => (
                  <SelectItem key={pillar} value={pillar}>
                    {pillar}
                  </SelectItem>
                ))}
                <SelectItem value={UNVERIFIED_PILLAR_FILTER}>
                  Needs topic / unverified
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Verified Editorial Format / Style */}
          <div className="w-full md:w-auto">
            <Select
              value={filters.vFormat}
              onValueChange={(v) => {
                if (v) onFiltersChange({ vFormat: v });
              }}
            >
              <SelectTrigger
                className="w-full md:w-48"
                size="sm"
                aria-label="Confirmed video style filter"
              >
                <SelectValue>
                  {(v: string | null) =>
                    !v || v === "all"
                      ? "All confirmed styles"
                      : formatEditorialFormatLabel(v)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All confirmed styles</SelectItem>
                {verifiedFilterOptions.editorialFormats.map((fmt) => (
                  <SelectItem key={fmt} value={fmt}>
                    {formatEditorialFormatLabel(fmt)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Verified Language */}
          <div className="w-full md:w-auto">
            <Select
              value={filters.vLanguage}
              onValueChange={(v) => {
                if (v) onFiltersChange({ vLanguage: v });
              }}
            >
              <SelectTrigger
                className="w-full md:w-44"
                size="sm"
                aria-label="Confirmed language filter"
              >
                <SelectValue>
                  {(v: string | null) =>
                    !v || v === "all"
                      ? "All confirmed languages"
                      : formatLanguageLabel(v)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All confirmed languages</SelectItem>
                {verifiedFilterOptions.languages.map((lang) => (
                  <SelectItem key={lang} value={lang}>
                    {formatLanguageLabel(lang)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Sort control (desktop) */}
          <div className="hidden md:block md:ml-auto">
            <Select
              value={sortBy}
              onValueChange={(v) => {
                if (v) setSortBy(v as IntelligenceSortKey);
              }}
            >
              <SelectTrigger
                className="w-52"
                size="sm"
                aria-label="Sort posts"
              >
                <SelectValue>
                  {(v: string | null) =>
                    v && v in INTEL_SORT_LABELS
                      ? INTEL_SORT_LABELS[v as IntelligenceSortKey]
                      : "Newest published"
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(INTEL_SORT_LABELS) as IntelligenceSortKey[]).map(
                  (key) => (
                    <SelectItem key={key} value={key}>
                      {INTEL_SORT_LABELS[key]}
                    </SelectItem>
                  )
                )}
              </SelectContent>
            </Select>
          </div>

          {hasActiveIntelligenceFilters && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onResetFilters}
              className="col-span-2 md:col-span-1 w-full md:w-auto"
            >
              Clear filters
            </Button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-muted-foreground">
          <span>
            Showing {sortedPosts.length} post
            {sortedPosts.length === 1 ? "" : "s"} · Benchmarks stay isolated
            per account &amp; format · Times in IST
          </span>
          {verifiedFilterOptions.pillars.length === 0 && (
            <span className="text-amber-800 dark:text-amber-300">
              No confirmed topics in this window yet — AI suggestions appear
              here only after you confirm them.
            </span>
          )}
        </div>
      </div>

      {/* 3. Four Independent Outcome Cards (2x2 on lg, 1 col on mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Outcome 1: Reach & Views */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>1. Reach &amp; Views</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className="font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
                >
                  Views {discovery.viewsCoverage.withData}/
                  {discovery.viewsCoverage.total} · Reach{" "}
                  {discovery.reachCoverage.withData}/
                  {discovery.reachCoverage.total}
                </Badge>
                <ConfidenceTierBadge tier={discovery.confidenceTier} />
              </div>
            </div>
            <CardDescription>
              How far your posts travelled and whether viewers rewatched.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <DimensionStatTile
                label="Views"
                value={formatNullableInteger(discovery.totalViews)}
              />
              <DimensionStatTile
                label="Median Views"
                value={formatNullableInteger(discovery.medianViews)}
              />
              <DimensionStatTile
                label="Avg Views"
                value={formatNullableInteger(discovery.avgViews)}
              />
              <DimensionStatTile
                label="Median Reach"
                value={formatNullableInteger(discovery.medianReach)}
                subtext={`Avg: ${formatNullableInteger(discovery.avgReach)}`}
              />
              <DimensionStatTile
                label="Average Views per Person Reached"
                value={formatViewsPerReach(
                  discovery.medianViewsPerReachedAccount
                )}
                neutralTag="Informational · neutral"
              />
            </div>

            <p className="text-xs text-foreground/90 bg-muted/25 rounded-md px-2.5 py-2 border-l-2 border-foreground/30">
              {buildReachTakeaway(discovery)}
            </p>

            {/* Your Usual Reel Peer Baselines */}
            <div className="rounded-lg border bg-muted/15 p-2.5 flex flex-col gap-2">
              <div className="text-[11px] font-medium text-foreground">
                Your Usual Reel (Peer Benchmarks)
              </div>
              {accountPeerBaselines.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  No peer baseline pools available in the active account scope.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {accountPeerBaselines.map((baseline) => (
                    <div
                      key={`${baseline.accountId}-${baseline.canonicalFormat}`}
                      className="rounded-md border bg-background p-2 text-[11px] flex flex-col gap-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-medium text-foreground">
                          @{baseline.accountUsername} · Your Usual{" "}
                          {baseline.canonicalFormatLabel} ({baseline.totalPosts}{" "}
                          post{baseline.totalPosts === 1 ? "" : "s"})
                        </span>
                        <ConfidenceTierBadge
                          tier={baseline.metrics.views.confidenceTier}
                        />
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground font-mono">
                        <span>
                          Views med:{" "}
                          <strong className="text-foreground">
                            {formatNullableInteger(
                              baseline.metrics.views.median
                            )}
                          </strong>{" "}
                          ({baseline.metrics.views.sampleCount}{" "}
                          {baseline.metrics.views.sampleCount === 1
                            ? "post"
                            : "posts"}
                          )
                        </span>
                        <span>
                          Reach med:{" "}
                          <strong className="text-foreground">
                            {formatNullableInteger(
                              baseline.metrics.reach.median
                            )}
                          </strong>{" "}
                          ({baseline.metrics.reach.sampleCount}{" "}
                          {baseline.metrics.reach.sampleCount === 1
                            ? "post"
                            : "posts"}
                          )
                        </span>
                        <span>
                          Avg views / person:{" "}
                          <strong className="text-foreground">
                            {formatViewsPerReach(
                              baseline.metrics.viewsPerReachedAccount.median
                            )}
                          </strong>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
              {discovery.disclosure}
            </div>
          </CardContent>
        </Card>

        {/* Outcome 2: Reactions & Comments */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>2. Reactions &amp; Comments</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className="font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
                >
                  {erSampleCount} {erSampleCount === 1 ? "post" : "posts"} ·{" "}
                  {engagement.coverage.withData}/{engagement.coverage.total}{" "}
                  posts
                </Badge>
                <ConfidenceTierBadge tier={engagement.confidenceTier} />
              </div>
            </div>
            <CardDescription>
              Likes and comments measured against how many people saw each post.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <DimensionStatTile
                label="Total Interactions"
                value={formatNullableInteger(engagement.totalInteractions)}
                subtext={`Median: ${formatNullableInteger(engagement.medianTotalInteractions)}`}
              />
              <DimensionStatTile
                label="Median Engagement Rate"
                value={formatNullablePercent(
                  engagement.medianEngagementRateByReach,
                  { decimals: 2 }
                )}
                subtext={`Avg: ${formatNullablePercent(engagement.avgEngagementRateByReach, { decimals: 2 })}`}
              />
              <DimensionStatTile
                label="Likes Total"
                value={formatNullableInteger(engagement.totalLikes)}
              />
              <DimensionStatTile
                label="Comments Total"
                value={formatNullableInteger(engagement.totalComments)}
              />
              <DimensionStatTile
                label="Comment Rate"
                value={formatNullablePercent(
                  engagement.medianCommentRateByReach,
                  { decimals: 2 }
                )}
              />
            </div>

            <p className="text-xs text-foreground/90 bg-muted/25 rounded-md px-2.5 py-2 border-l-2 border-foreground/30">
              {buildReactionsTakeaway(engagement)}
            </p>

            <div className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground mt-auto">
              {engagement.disclosure}
            </div>
          </CardContent>
        </Card>

        {/* Outcome 3: What People Found Valuable */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>3. What People Found Valuable</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className="font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
                >
                  Saves {resonance.coverage.withSaveRate}/
                  {resonance.coverage.total} · Shares{" "}
                  {resonance.coverage.withShareRate}/
                  {resonance.coverage.total} · Watch{" "}
                  {resonance.coverage.withWatchTime}/
                  {resonance.coverage.total}
                </Badge>
                <ConfidenceTierBadge tier={resonance.confidenceTier} />
              </div>
            </div>
            <CardDescription>
              Saves, shares, and Reel watch time — kept blank whenever
              Instagram doesn&apos;t return a number.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <DimensionStatTile
                label="Total Saves"
                value={formatNullableInteger(resonance.totalSaves)}
              />
              <DimensionStatTile
                label="Median Save Rate"
                value={formatNullablePercent(resonance.medianSaveRateByReach, {
                  decimals: 2,
                })}
                subtext={`Avg: ${formatNullablePercent(resonance.avgSaveRateByReach, { decimals: 2 })}`}
              />
              <DimensionStatTile
                label="Total Shares"
                value={formatNullableInteger(resonance.totalShares)}
              />
              <DimensionStatTile
                label="Median Share Rate"
                value={formatNullablePercent(
                  resonance.medianShareRateByReach,
                  { decimals: 2 }
                )}
                subtext={`Avg: ${formatNullablePercent(resonance.avgShareRateByReach, { decimals: 2 })}`}
              />
              <DimensionStatTile
                label="Median Avg Watch Time"
                value={formatWatchTimeMs(resonance.medianAvgWatchTimeMs, {
                  fallback: watchTimeMissingFallback,
                })}
                subtext={
                  data.posts.some(
                    (p) =>
                      p.canonicalFormat === "REEL" &&
                      p.classification.durationSec === null
                  )
                    ? "Video length unavailable from Instagram"
                    : undefined
                }
              />
            </div>

            <p className="text-xs text-foreground/90 bg-muted/25 rounded-md px-2.5 py-2 border-l-2 border-foreground/30">
              {buildResonanceTakeaway(resonance)}
            </p>

            <div className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground mt-auto">
              {resonance.disclosure}
            </div>
          </CardContent>
        </Card>

        {/* Outcome 4: Enquiries Generated */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>4. Enquiries Generated</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className="font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
                >
                  {business.postsWithAttributedLeads}/{business.postCount} posts
                  w/ enquiries
                </Badge>
                <Badge
                  variant="secondary"
                  className="max-w-full whitespace-normal text-left h-auto"
                >
                  Enquiries Linked to This Post
                </Badge>
              </div>
            </div>
            <CardDescription>
              Real followers who asked for help in comments on each post — never
              guessed from likes or views.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <DimensionStatTile
                label="Enquiries Linked to This Post"
                value={formatNullableInteger(business.totalAttributedLeads)}
              />
              <DimensionStatTile
                label="Posts w/ Enquiries"
                value={formatNullableInteger(business.postsWithAttributedLeads)}
              />
              <DimensionStatTile
                label="High-Intent Enquiries"
                value={formatNullableInteger(business.highIntentLeadCount)}
              />
              <DimensionStatTile
                label="Avg Enquiry Score"
                value={
                  business.avgLeadScore !== null
                    ? business.avgLeadScore.toFixed(1)
                    : "—"
                }
              />
              <DimensionStatTile
                label="Best Enquiry Score"
                value={formatNullableInteger(business.maxLeadScore)}
              />
            </div>

            <p className="text-xs text-foreground/90 bg-muted/25 rounded-md px-2.5 py-2 border-l-2 border-foreground/30">
              {buildEnquiriesTakeaway(business)}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg border p-2.5 flex flex-col gap-1.5">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Enquiry Status
                </div>
                {business.leadStatusDistribution.length === 0 ? (
                  <span className="text-[11px] text-muted-foreground">
                    No enquiries in current view.
                  </span>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {business.leadStatusDistribution.map((item) => (
                      <Badge
                        key={item.status}
                        variant="outline"
                        className="text-[11px]"
                      >
                        {formatLeadStatusLabel(item.status)} · {item.count}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border p-2.5 flex flex-col gap-1.5">
                <div className="text-[11px] font-medium text-muted-foreground">
                  What They Asked For
                </div>
                {business.leadIntentDistribution.length === 0 ? (
                  <span className="text-[11px] text-muted-foreground">
                    No enquiry topics in current view.
                  </span>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {business.leadIntentDistribution.map((item) => (
                      <Badge
                        key={item.intent}
                        variant="secondary"
                        className="text-[11px] max-w-full whitespace-normal text-left h-auto"
                      >
                        {formatLeadIntentLabel(item.intent)} · {item.count}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground mt-auto">
              {business.disclosure}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 3.5 What Can I Learn? (Phase 7C-1 & 7C-3) */}
      <WhatCanILearnPanel
        data={patternDiscovery}
        onNavigateToReadiness={onNavigateToReadiness}
      />

      {/* 4. Per-Reel / Per-Post Comparison View */}
      {sortedPosts.length === 0 ? (
        <Card>
          <CardContent className="py-8 flex flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-muted-foreground">
              No posts match the selected filters.
            </p>
            {hasActiveIntelligenceFilters && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onResetFilters}
              >
                Clear filters
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile Cards (< lg) */}
          <div className="flex flex-col gap-3 lg:hidden">
            {sortedPosts.map((post) => (
              <MobilePostIntelligenceCard
                key={post.id}
                post={post}
                isExpanded={expandedPostId === post.id}
                onToggleExpand={() =>
                  setExpandedPostId((prev) =>
                    prev === post.id ? null : post.id
                  )
                }
              />
            ))}
          </div>

          {/* Desktop Table (lg+) */}
          <div className="hidden lg:block rounded-xl border bg-card">
            <Table className="table-fixed w-full">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[24%]">
                    Post, Age &amp; Status
                  </TableHead>
                  <TableHead className="w-[14%]">Reach &amp; Views</TableHead>
                  <TableHead className="w-[14%]">Reactions</TableHead>
                  <TableHead className="w-[15%]">Valuable</TableHead>
                  <TableHead className="w-[15%]">Enquiries</TableHead>
                  <TableHead className="w-[18%] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedPosts.map((post) => {
                  const isExpanded = expandedPostId === post.id;
                  const snippet =
                    post.caption?.trim() ||
                    post.title?.trim() ||
                    post.masterContentTitle?.trim() ||
                    "Untitled post";
                  const watchStatus = !post.resonance.watchTimeSupported
                    ? "unsupported"
                    : post.resonance.avgWatchTimeMsComparison.status ??
                      undefined;

                  return (
                    <FragmentRow
                      key={post.id}
                      post={post}
                      snippet={snippet}
                      watchStatus={watchStatus}
                      isExpanded={isExpanded}
                      onToggleExpand={() =>
                        setExpandedPostId((prev) =>
                          prev === post.id ? null : post.id
                        )
                      }
                    />
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}

function FragmentRow({
  post,
  snippet,
  watchStatus,
  isExpanded,
  onToggleExpand,
}: {
  post: PostPerformanceIntelligence;
  snippet: string;
  watchStatus: MetricStatusCode | undefined;
  isExpanded: boolean;
  onToggleExpand: () => void;
}) {
  return (
    <>
      <TableRow className="align-top">
        {/* Column 1: Post, Age & Verified Classification */}
        <TableCell className="whitespace-normal max-w-[300px]">
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="outline">{post.canonicalFormatLabel}</Badge>
              <Badge variant="secondary">@{post.accountUsername}</Badge>
              {post.snapshotStatus !== "ok" && (
                <SnapshotStatusBadge status={post.snapshotStatus} />
              )}
            </div>

            <p className="text-xs font-medium text-foreground line-clamp-2 break-words">
              {snippet}
            </p>

            <p className="text-[11px] text-muted-foreground break-words leading-snug">
              {buildPostPlainSummary(post)}
            </p>

            <div className="text-[11px] text-muted-foreground font-mono space-y-0.5">
              <div>
                Published: {formatIstShortDate(post.publishedAt)} · Age:{" "}
                <span className="text-foreground">
                  {post.ageInfo.postAgeAtCaptureDays !== null
                    ? `${post.ageInfo.postAgeAtCaptureDays}d`
                    : "—"}{" "}
                  ({POST_AGE_BUCKET_LABELS[post.ageInfo.ageBucket]})
                </span>
              </div>
              <div>
                Snapshot: {formatIstTimestamp(post.snapshotCapturedAt)}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <ClassificationStatusBadge source={post.classification.source} />
              {post.classification.verified &&
                post.classification.verifiedPillar && (
                  <Badge variant="outline" className="text-[11px]">
                    {post.classification.verifiedPillar}
                  </Badge>
                )}
              {post.classification.verified &&
                post.classification.verifiedFormat && (
                  <Badge variant="outline" className="text-[11px]">
                    {formatEditorialFormatLabel(
                      post.classification.verifiedFormat
                    )}
                  </Badge>
                )}
              {post.classification.verified &&
                post.classification.verifiedLanguage && (
                  <Badge variant="outline" className="text-[11px]">
                    {formatLanguageLabel(post.classification.verifiedLanguage)}
                  </Badge>
                )}
            </div>
          </div>
        </TableCell>

        {/* Column 2: Discovery */}
        <TableCell className="whitespace-normal">
          <div className="flex flex-col gap-1.5 text-xs">
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono tabular-nums">
              <span className="text-muted-foreground font-sans">Views:</span>
              <span className="font-semibold text-right">
                {formatNullableInteger(post.discovery.views, {
                  metricStatus:
                    post.discovery.viewsComparison.status ?? undefined,
                  snapshotStatus: post.snapshotStatus,
                })}
              </span>
              <span className="text-muted-foreground font-sans">Reach:</span>
              <span className="font-semibold text-right">
                {formatNullableInteger(post.discovery.reach, {
                  metricStatus:
                    post.discovery.reachComparison.status ?? undefined,
                  snapshotStatus: post.snapshotStatus,
                })}
              </span>
              <span className="text-muted-foreground font-sans">
                Avg views/person:
              </span>
              <span className="text-right">
                {formatViewsPerReach(post.discovery.viewsPerReachedAccount, {
                  metricStatus:
                    post.discovery.viewsPerReachedAccountComparison.status,
                  snapshotStatus: post.snapshotStatus,
                })}
              </span>
            </div>
            <div className="flex flex-col gap-1 pt-0.5 border-t">
              <div className="text-[11px] text-muted-foreground font-mono">
                Views med:{" "}
                {formatNullableInteger(
                  post.discovery.viewsComparison.baselineMedian
                )}{" "}
                ({post.discovery.viewsComparison.sampleCount}{" "}
                {post.discovery.viewsComparison.sampleCount === 1
                  ? "post"
                  : "posts"}
                )
              </div>
              <PeerDeltaPill
                comparison={post.discovery.viewsComparison}
                kind="integer"
              />
              <ConfidenceTierBadge
                tier={post.discovery.viewsComparison.confidenceTier}
                sampleCount={post.discovery.viewsComparison.sampleCount}
                unitLabel={post.canonicalFormat === "REEL" ? "Reels" : "Posts"}
              />
            </div>
          </div>
        </TableCell>

        {/* Column 3: Engagement */}
        <TableCell className="whitespace-normal">
          <div className="flex flex-col gap-1.5 text-xs">
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono tabular-nums">
              <span className="text-muted-foreground font-sans">
                Engagement Rate:
              </span>
              <span className="font-semibold text-right">
                {formatNullablePercent(post.engagement.engagementRateByReach, {
                  decimals: 2,
                  metricStatus:
                    post.engagement.engagementRateByReachComparison.status ??
                    undefined,
                  snapshotStatus: post.snapshotStatus,
                })}
              </span>
              <span className="text-muted-foreground font-sans">
                Interactions:
              </span>
              <span className="font-semibold text-right">
                {formatNullableInteger(post.engagement.totalInteractions, {
                  metricStatus:
                    post.engagement.totalInteractionsComparison.status ??
                    undefined,
                  snapshotStatus: post.snapshotStatus,
                })}
              </span>
            </div>
            <div className="text-[11px] text-muted-foreground font-mono">
              Likes{" "}
              {formatNullableInteger(post.engagement.likes, {
                metricStatus:
                  post.engagement.likesComparison.status ?? undefined,
                snapshotStatus: post.snapshotStatus,
              })}{" "}
              · Comments{" "}
              {formatNullableInteger(post.engagement.comments, {
                metricStatus:
                  post.engagement.commentsComparison.status ?? undefined,
                snapshotStatus: post.snapshotStatus,
              })}
            </div>
            <div className="flex flex-col gap-1 pt-0.5 border-t">
              <div className="text-[11px] text-muted-foreground font-mono">
                Engagement Rate med:{" "}
                {formatNullablePercent(
                  post.engagement.engagementRateByReachComparison
                    .baselineMedian,
                  { decimals: 2 }
                )}{" "}
                ({post.engagement.engagementRateByReachComparison.sampleCount}{" "}
                {post.engagement.engagementRateByReachComparison.sampleCount === 1
                  ? "post"
                  : "posts"}
                )
              </div>
              <PeerDeltaPill
                comparison={post.engagement.engagementRateByReachComparison}
                kind="percent"
              />
              <ConfidenceTierBadge
                tier={
                  post.engagement.engagementRateByReachComparison.confidenceTier
                }
                sampleCount={
                  post.engagement.engagementRateByReachComparison.sampleCount
                }
                unitLabel={post.canonicalFormat === "REEL" ? "Reels" : "Posts"}
              />
            </div>
          </div>
        </TableCell>

        {/* Column 4: Resonance */}
        <TableCell className="whitespace-normal">
          <div className="flex flex-col gap-1.5 text-xs">
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono tabular-nums">
              <span className="text-muted-foreground font-sans">
                Save Rate:
              </span>
              <span className="font-semibold text-right">
                {formatNullablePercent(post.resonance.saveRateByReach, {
                  decimals: 2,
                  metricStatus:
                    post.resonance.saveRateByReachComparison.status ??
                    undefined,
                  snapshotStatus: post.snapshotStatus,
                })}
              </span>
              <span className="text-muted-foreground font-sans">
                Share Rate:
              </span>
              <span className="font-semibold text-right">
                {formatNullablePercent(post.resonance.shareRateByReach, {
                  decimals: 2,
                  metricStatus:
                    post.resonance.shareRateByReachComparison.status ??
                    undefined,
                  snapshotStatus: post.snapshotStatus,
                })}
              </span>
              <span className="text-muted-foreground font-sans">
                Avg Watch:
              </span>
              <span className="text-right">
                {formatWatchTimeMs(post.resonance.avgWatchTimeMs, {
                  metricStatus: watchStatus,
                  snapshotStatus: post.snapshotStatus,
                })}
              </span>
            </div>
            <div className="flex flex-col gap-1 pt-0.5 border-t">
              <div className="text-[11px] text-muted-foreground font-mono">
                Save med:{" "}
                {formatNullablePercent(
                  post.resonance.saveRateByReachComparison.baselineMedian,
                  { decimals: 2 }
                )}{" "}
                ({post.resonance.saveRateByReachComparison.sampleCount}{" "}
                {post.resonance.saveRateByReachComparison.sampleCount === 1
                  ? "post"
                  : "posts"}
                )
              </div>
              <PeerDeltaPill
                comparison={post.resonance.saveRateByReachComparison}
                kind="percent"
              />
              <ConfidenceTierBadge
                tier={post.resonance.saveRateByReachComparison.confidenceTier}
                sampleCount={
                  post.resonance.saveRateByReachComparison.sampleCount
                }
                unitLabel={post.canonicalFormat === "REEL" ? "Reels" : "Posts"}
              />
            </div>
          </div>
        </TableCell>

        {/* Column 5: Business */}
        <TableCell className="whitespace-normal">
          <div className="flex flex-col gap-1.5 text-xs">
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono tabular-nums">
              <span className="text-muted-foreground font-sans">Enquiries:</span>
              <span className="font-semibold text-right">
                {post.business.attributedLeadCount}
              </span>
              <span className="text-muted-foreground font-sans">
                High-intent:
              </span>
              <span className="text-right">
                {post.business.highIntentLeadCount}
              </span>
            </div>
            <div className="text-[11px] text-muted-foreground font-mono">
              Max {formatNullableInteger(post.business.maxLeadScore)} · Avg{" "}
              {post.business.avgLeadScore !== null
                ? post.business.avgLeadScore.toFixed(1)
                : "—"}
            </div>
            <div className="flex flex-col gap-1 pt-0.5 border-t">
              <div className="text-[11px] text-muted-foreground font-mono">
                Enq. med:{" "}
                {formatNullableInteger(
                  post.business.leadCountComparison.baselineMedian
                )}{" "}
                ({post.business.leadCountComparison.sampleCount}{" "}
                {post.business.leadCountComparison.sampleCount === 1
                  ? "post"
                  : "posts"}
                )
              </div>
              <PeerDeltaPill
                comparison={post.business.leadCountComparison}
                kind="integer"
              />
              <ConfidenceTierBadge
                tier={post.business.leadCountComparison.confidenceTier}
                sampleCount={post.business.leadCountComparison.sampleCount}
                unitLabel={post.canonicalFormat === "REEL" ? "Reels" : "Posts"}
              />
            </div>
          </div>
        </TableCell>

        {/* Column 6: Actions */}
        <TableCell className="text-right whitespace-normal">
          <div className="flex flex-col items-end gap-1.5 min-w-0">
            <Button
              type="button"
              size="xs"
              variant={isExpanded ? "secondary" : "outline"}
              aria-expanded={isExpanded}
              onClick={onToggleExpand}
            >
              Breakdown
              {isExpanded ? (
                <ChevronUp className="size-3" />
              ) : (
                <ChevronDown className="size-3" />
              )}
            </Button>
            <Link
              href={`/analytics/${post.id}`}
              className={buttonVariants({ size: "xs", variant: "ghost" })}
            >
              Post Detail
              <ArrowUpRight className="size-3" />
            </Link>
            <Link
              href={buildTrySimilarStudioHref(post)}
              className={`${buttonVariants({ size: "xs", variant: "outline" })} max-w-full whitespace-normal text-right h-auto py-1 leading-tight`}
            >
              <Sparkles className="size-3 shrink-0" />
              <span>Try Similar Idea in Studio</span>
            </Link>
          </div>
        </TableCell>
      </TableRow>

      {isExpanded && (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={6} className="bg-muted/20 p-4 whitespace-normal">
            <PostFourDimensionalBreakdown post={post} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function MobilePostIntelligenceCard({
  post,
  isExpanded,
  onToggleExpand,
}: {
  post: PostPerformanceIntelligence;
  isExpanded: boolean;
  onToggleExpand: () => void;
}) {
  const snippet =
    post.caption?.trim() ||
    post.title?.trim() ||
    post.masterContentTitle?.trim() ||
    "Untitled post";
  const watchStatus = !post.resonance.watchTimeSupported
    ? "unsupported"
    : post.resonance.avgWatchTimeMsComparison.status ?? undefined;

  return (
    <Card size="sm" className="min-w-0 overflow-hidden">
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="outline">{post.canonicalFormatLabel}</Badge>
          <Badge variant="secondary">@{post.accountUsername}</Badge>
          <ClassificationStatusBadge source={post.classification.source} />
          {post.snapshotStatus !== "ok" && (
            <SnapshotStatusBadge status={post.snapshotStatus} />
          )}
        </div>

        <p className="text-sm font-medium text-foreground line-clamp-2 break-words">
          {snippet}
        </p>

        <p className="text-xs text-muted-foreground break-words">
          {buildPostPlainSummary(post)}
        </p>

        <div className="text-[11px] text-muted-foreground font-mono space-y-0.5">
          <div>
            Published: {formatIstShortDate(post.publishedAt)} · Age at snapshot:{" "}
            <strong className="text-foreground font-medium">
              {post.ageInfo.postAgeAtCaptureDays !== null
                ? `${post.ageInfo.postAgeAtCaptureDays}d`
                : "—"}{" "}
              ({POST_AGE_BUCKET_LABELS[post.ageInfo.ageBucket]})
            </strong>
          </div>
          <div className="break-words">
            Captured: {formatIstTimestamp(post.snapshotCapturedAt)}
          </div>
        </div>

        {post.classification.verified && (
          <div className="flex flex-wrap items-center gap-1">
            {post.classification.verifiedPillar && (
              <Badge variant="outline" className="text-[11px]">
                {post.classification.verifiedPillar}
              </Badge>
            )}
            {post.classification.verifiedFormat && (
              <Badge variant="outline" className="text-[11px]">
                {formatEditorialFormatLabel(post.classification.verifiedFormat)}
              </Badge>
            )}
            {post.classification.verifiedLanguage && (
              <Badge variant="outline" className="text-[11px]">
                {formatLanguageLabel(post.classification.verifiedLanguage)}
              </Badge>
            )}
          </div>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          {/* Discovery */}
          <div className="rounded-lg border bg-muted/20 p-2.5 flex flex-col gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-medium text-foreground">Reach &amp; Views</span>
              <ConfidenceTierBadge
                tier={post.discovery.viewsComparison.confidenceTier}
                sampleCount={post.discovery.viewsComparison.sampleCount}
                unitLabel={post.canonicalFormat === "REEL" ? "Reels" : "Posts"}
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums">
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Views
                </div>
                <div className="font-semibold break-words">
                  {formatNullableInteger(post.discovery.views, {
                    metricStatus:
                      post.discovery.viewsComparison.status ?? undefined,
                    snapshotStatus: post.snapshotStatus,
                  })}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Reach
                </div>
                <div className="font-semibold break-words">
                  {formatNullableInteger(post.discovery.reach, {
                    metricStatus:
                      post.discovery.reachComparison.status ?? undefined,
                    snapshotStatus: post.snapshotStatus,
                  })}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Avg views/person
                </div>
                <div className="break-words">
                  {formatViewsPerReach(post.discovery.viewsPerReachedAccount, {
                    metricStatus:
                      post.discovery.viewsPerReachedAccountComparison.status,
                    snapshotStatus: post.snapshotStatus,
                  })}
                </div>
              </div>
            </div>
            <PeerDeltaPill
              comparison={post.discovery.viewsComparison}
              kind="integer"
            />
          </div>

          {/* Engagement */}
          <div className="rounded-lg border bg-muted/20 p-2.5 flex flex-col gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-medium text-foreground">Reactions</span>
              <ConfidenceTierBadge
                tier={
                  post.engagement.engagementRateByReachComparison.confidenceTier
                }
                sampleCount={
                  post.engagement.engagementRateByReachComparison.sampleCount
                }
                unitLabel={post.canonicalFormat === "REEL" ? "Reels" : "Posts"}
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums">
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Engagement Rate
                </div>
                <div className="font-semibold break-words">
                  {formatNullablePercent(
                    post.engagement.engagementRateByReach,
                    {
                      decimals: 2,
                      metricStatus:
                        post.engagement.engagementRateByReachComparison
                          .status ?? undefined,
                      snapshotStatus: post.snapshotStatus,
                    }
                  )}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Likes
                </div>
                <div className="break-words">
                  {formatNullableInteger(post.engagement.likes, {
                    metricStatus:
                      post.engagement.likesComparison.status ?? undefined,
                    snapshotStatus: post.snapshotStatus,
                  })}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Comments
                </div>
                <div className="break-words">
                  {formatNullableInteger(post.engagement.comments, {
                    metricStatus:
                      post.engagement.commentsComparison.status ?? undefined,
                    snapshotStatus: post.snapshotStatus,
                  })}
                </div>
              </div>
            </div>
            <PeerDeltaPill
              comparison={post.engagement.engagementRateByReachComparison}
              kind="percent"
            />
          </div>

          {/* Resonance */}
          <div className="rounded-lg border bg-muted/20 p-2.5 flex flex-col gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-medium text-foreground">Valuable</span>
              <ConfidenceTierBadge
                tier={post.resonance.saveRateByReachComparison.confidenceTier}
                sampleCount={
                  post.resonance.saveRateByReachComparison.sampleCount
                }
                unitLabel={post.canonicalFormat === "REEL" ? "Reels" : "Posts"}
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums">
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Save Rate
                </div>
                <div className="font-semibold break-words">
                  {formatNullablePercent(post.resonance.saveRateByReach, {
                    decimals: 2,
                    metricStatus:
                      post.resonance.saveRateByReachComparison.status ??
                      undefined,
                    snapshotStatus: post.snapshotStatus,
                  })}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Share Rate
                </div>
                <div className="font-semibold break-words">
                  {formatNullablePercent(post.resonance.shareRateByReach, {
                    decimals: 2,
                    metricStatus:
                      post.resonance.shareRateByReachComparison.status ??
                      undefined,
                    snapshotStatus: post.snapshotStatus,
                  })}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Avg Watch
                </div>
                <div className="break-words">
                  {formatWatchTimeMs(post.resonance.avgWatchTimeMs, {
                    metricStatus: watchStatus,
                    snapshotStatus: post.snapshotStatus,
                  })}
                </div>
              </div>
            </div>
            <PeerDeltaPill
              comparison={post.resonance.saveRateByReachComparison}
              kind="percent"
            />
          </div>

          {/* Business */}
          <div className="rounded-lg border bg-muted/20 p-2.5 flex flex-col gap-1.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-medium text-foreground">Enquiries</span>
              <ConfidenceTierBadge
                tier={post.business.leadCountComparison.confidenceTier}
                sampleCount={post.business.leadCountComparison.sampleCount}
                unitLabel={post.canonicalFormat === "REEL" ? "Reels" : "Posts"}
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums">
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Enquiries
                </div>
                <div className="font-semibold">
                  {post.business.attributedLeadCount}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  High-Int
                </div>
                <div>{post.business.highIntentLeadCount}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Max Score
                </div>
                <div>{formatNullableInteger(post.business.maxLeadScore)}</div>
              </div>
            </div>
            <PeerDeltaPill
              comparison={post.business.leadCountComparison}
              kind="integer"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            variant={isExpanded ? "secondary" : "outline"}
            aria-expanded={isExpanded}
            onClick={onToggleExpand}
            className="flex-1 sm:flex-initial"
          >
            Breakdown
            {isExpanded ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
          </Button>
          <Link
            href={`/analytics/${post.id}`}
            className={`${buttonVariants({ size: "sm", variant: "outline" })} flex-1 sm:flex-initial`}
          >
            Post Detail
            <ArrowUpRight className="size-3.5" />
          </Link>
          <Link
            href={buildTrySimilarStudioHref(post)}
            className={`${buttonVariants({ size: "sm", variant: "outline" })} w-full sm:w-auto justify-center whitespace-normal text-center h-auto py-1.5`}
          >
            <Sparkles className="size-3.5 shrink-0" />
            <span>Try Similar Idea in Studio</span>
          </Link>
        </div>

        {isExpanded && (
          <div className="border-t pt-3">
            <PostFourDimensionalBreakdown post={post} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ComparisonMetricRow({
  label,
  comparison,
  kind,
  snapshotStatus,
  neutralNote,
  extraMeta,
  unitLabel = "Posts",
}: {
  label: string;
  comparison: MetricPeerComparison;
  kind: MetricFormattingKind;
  snapshotStatus: string | null;
  neutralNote?: string;
  extraMeta?: ReactNode;
  unitLabel?: string;
}) {
  return (
    <div className="rounded-md border bg-background p-2 text-xs flex flex-col gap-1 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-medium text-foreground">{label}</span>
          {extraMeta}
          {neutralNote && (
            <span className="text-[10px] rounded border px-1 py-0.5 text-muted-foreground">
              {neutralNote}
            </span>
          )}
        </div>
        <span className="font-mono font-semibold tabular-nums text-foreground">
          {formatMetricValue(comparison.actual, kind, {
            metricStatus: comparison.status,
            snapshotStatus,
          })}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-muted-foreground">
        <span className="font-mono">
          Peer median:{" "}
          {comparison.baselineMedian !== null
            ? formatMetricValue(comparison.baselineMedian, kind)
            : "Unavailable"}{" "}
          ({comparison.sampleCount}{" "}
          {comparison.sampleCount === 1 ? "post" : "posts"})
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <PeerDeltaPill comparison={comparison} kind={kind} />
          <ConfidenceTierBadge
            tier={comparison.confidenceTier}
            sampleCount={comparison.sampleCount}
            unitLabel={unitLabel}
          />
        </div>
      </div>

      {comparison.limitations.length > 0 && (
        <div className="text-[11px] text-muted-foreground break-words">
          {comparison.limitations[0]}
        </div>
      )}
    </div>
  );
}

function PostFourDimensionalBreakdown({
  post,
}: {
  post: PostPerformanceIntelligence;
}) {
  const { ageInfo, classification, discovery, engagement, resonance, business } =
    post;
  const peerUnitLabel = post.canonicalFormat === "REEL" ? "Reels" : "Posts";

  return (
    <div className="flex flex-col gap-4 min-w-0">
      {/* Plain-language summary + Studio shortcut */}
      <div className="rounded-lg border bg-background px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <span className="text-foreground font-medium break-words">
          {buildPostPlainSummary(post)}
        </span>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href={`/analytics/${post.id}`}
            className={buttonVariants({ size: "xs", variant: "ghost" })}
          >
            Post Detail
            <ArrowUpRight className="size-3" />
          </Link>
          <Link
            href={buildTrySimilarStudioHref(post)}
            className={buttonVariants({ size: "xs", variant: "outline" })}
          >
            <Sparkles className="size-3" />
            <span>Try Similar Idea in Studio</span>
          </Link>
        </div>
      </div>

      {/* Top row: Snapshot Maturity & Age-Matched Discovery Subgroup */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 text-xs min-w-0">
          <div className="font-medium text-foreground">
            Post Maturity &amp; Age-Matched Peer Comparison
          </div>
          <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
            <div>
              <span className="text-muted-foreground font-sans block">
                Published (IST)
              </span>
              <span>{formatIstTimestamp(ageInfo.publishedAt)}</span>
            </div>
            <div>
              <span className="text-muted-foreground font-sans block">
                Snapshot Captured (IST)
              </span>
              <span>{formatIstTimestamp(ageInfo.snapshotCapturedAt)}</span>
            </div>
            <div>
              <span className="text-muted-foreground font-sans block">
                Post Age at Capture
              </span>
              <span>
                {ageInfo.postAgeAtCaptureDays !== null
                  ? `${ageInfo.postAgeAtCaptureDays}d`
                  : "—"}{" "}
                · {POST_AGE_BUCKET_LABELS[ageInfo.ageBucket]}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground font-sans block">
                Current Age / Duration
              </span>
              <span>
                {ageInfo.postAgeCurrentDays !== null
                  ? `${ageInfo.postAgeCurrentDays}d`
                  : "—"}{" "}
                ·{" "}
                {classification.durationSec !== null
                  ? `${classification.durationSec}s`
                  : "Duration missing"}
              </span>
            </div>
          </div>

          {discovery.ageMatchedAvailable ? (
            <div className="flex flex-col gap-1.5 pt-1 border-t">
              <div className="text-[11px] font-medium text-foreground">
                Age-Matched Subgroup ({POST_AGE_BUCKET_LABELS[ageInfo.ageBucket]}
                , {discovery.ageMatchedSampleCount}{" "}
                {discovery.ageMatchedSampleCount === 1 ? "post" : "posts"})
              </div>
              <ComparisonMetricRow
                label="Age-Matched Views"
                comparison={discovery.ageMatchedViews}
                kind="integer"
                snapshotStatus={post.snapshotStatus}
                unitLabel={peerUnitLabel}
              />
              <ComparisonMetricRow
                label="Age-Matched Reach"
                comparison={discovery.ageMatchedReach}
                kind="integer"
                snapshotStatus={post.snapshotStatus}
                unitLabel={peerUnitLabel}
              />
            </div>
          ) : null}

          {discovery.ageLimitationNote && (
            <div className="rounded-md border border-amber-300/70 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 break-words">
              {discovery.ageLimitationNote}
            </div>
          )}
        </div>

        {/* Verified Editorial Classification Metadata */}
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 text-xs min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground">
              Confirmed Tags &amp; Post Context
            </span>
            <ClassificationStatusBadge source={classification.source} />
          </div>

          {classification.verified ? (
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <span className="text-muted-foreground block">
                  Main Topic
                </span>
                <span className="font-medium text-foreground">
                  {classification.verifiedPillar ?? "Not set"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Video Style
                </span>
                <span className="font-medium text-foreground">
                  {classification.verifiedFormat
                    ? formatEditorialFormatLabel(classification.verifiedFormat)
                    : "Not checked / Optional"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Spoken Language
                </span>
                <span className="font-medium text-foreground">
                  {classification.verifiedLanguage
                    ? formatLanguageLabel(classification.verifiedLanguage)
                    : "Not checked / Optional"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Tone</span>
                <span className="font-medium text-foreground">
                  {classification.verifiedTone
                    ? formatToneLabel(classification.verifiedTone)
                    : "Not checked / Optional"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Opening Style
                </span>
                <span className="font-medium text-foreground">
                  {formatHookPatternLabel(classification.verifiedHookPattern)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Viewer Action
                </span>
                <span className="font-medium text-foreground">
                  {formatCtaTypeLabel(classification.verifiedCtaType)}
                </span>
              </div>
              {classification.hookText && (
                <div className="col-span-2">
                  <span className="text-muted-foreground block">
                    Opening Line
                  </span>
                  <span className="text-foreground break-words">
                    &ldquo;{classification.hookText}&rdquo;
                  </span>
                </div>
              )}
              {classification.ctaText && (
                <div className="col-span-2">
                  <span className="text-muted-foreground block">
                    Action Prompt
                  </span>
                  <span className="text-foreground break-words">
                    {classification.ctaText}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-md border border-dashed p-2.5 text-[11px] text-muted-foreground">
              {classification.source === "staged_ai"
                ? "This post has an unconfirmed AI suggestion only. Unconfirmed AI fields stay hidden from verified analytics until you review and confirm them."
                : classification.source === "unverified_ai"
                  ? "This post has unconfirmed AI tags and stays hidden from verified analytics until you confirm them."
                  : "Not organized yet. Link to a Studio draft or organize in Organize Past Posts."}
            </div>
          )}
        </div>
      </div>

      {/* 4D Metric Peer Comparisons */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Discovery Breakdown */}
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 min-w-0">
          <div className="text-xs font-medium text-foreground">
            Reach &amp; Views vs Same-Format Peers ({post.canonicalFormatLabel})
          </div>
          <ComparisonMetricRow
            label="Views"
            comparison={discovery.viewsComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Reach"
            comparison={discovery.reachComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Average Views per Person Reached"
            comparison={discovery.viewsPerReachedAccountComparison}
            kind="ratio"
            snapshotStatus={post.snapshotStatus}
            neutralNote="Informational · neutral"
            unitLabel={peerUnitLabel}
          />
        </div>

        {/* Reactions Breakdown */}
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 min-w-0">
          <div className="text-xs font-medium text-foreground">
            Reactions &amp; Comments vs Same-Format Peers
          </div>
          <ComparisonMetricRow
            label="Engagement Rate"
            comparison={engagement.engagementRateByReachComparison}
            kind="percent"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Total Interactions"
            comparison={engagement.totalInteractionsComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
            extraMeta={
              <MetricSourceLabel source={engagement.totalInteractionsSource} />
            }
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Likes"
            comparison={engagement.likesComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Comments"
            comparison={engagement.commentsComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Comment Rate by Reach"
            comparison={engagement.commentRateByReachComparison}
            kind="percent"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
        </div>

        {/* Resonance Breakdown */}
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 min-w-0">
          <div className="text-xs font-medium text-foreground">
            What People Found Valuable vs Same-Format Peers
          </div>
          <ComparisonMetricRow
            label="Save Rate"
            comparison={resonance.saveRateByReachComparison}
            kind="percent"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Share Rate"
            comparison={resonance.shareRateByReachComparison}
            kind="percent"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Saves"
            comparison={resonance.savesComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Shares"
            comparison={resonance.sharesComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />
          <ComparisonMetricRow
            label="Avg Watch Time"
            comparison={resonance.avgWatchTimeMsComparison}
            kind="watch_time"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
            neutralNote={
              !resonance.watchTimeSupported
                ? "Reels only"
                : classification.durationSec === null
                  ? "Video length unavailable from IG"
                  : undefined
            }
          />
        </div>

        {/* Business Breakdown + Attributed Leads */}
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              Enquiries Linked to This Post
            </span>
            <Badge variant="outline" className="font-mono text-[11px]">
              {business.attributedLeadCount} attributed
            </Badge>
          </div>

          <ComparisonMetricRow
            label="Enquiries Linked to This Post"
            comparison={business.leadCountComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
            unitLabel={peerUnitLabel}
          />

          {business.leads.length === 0 ? (
            <div className="rounded-md border border-dashed p-2.5 text-[11px] text-muted-foreground">
              No comment enquiries attributed to this post yet.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-0.5">
              {business.leads.map((lead) => (
                <div
                  key={lead.id}
                  className="rounded-md border bg-muted/20 p-2 text-xs flex flex-col gap-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-medium text-foreground">
                      {lead.audienceMember?.displayName ||
                        (lead.audienceMember?.username
                          ? `@${lead.audienceMember.username}`
                          : "Unknown Audience Member")}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {lead.intent && (
                        <Badge variant="secondary" className="text-[10px]">
                          {formatLeadIntentLabel(lead.intent)}
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className="text-[10px]"
                      >
                        {formatLeadStageLabel(lead.stage)} · {formatLeadStatusLabel(lead.status)}
                      </Badge>
                      <Badge
                        variant="outline"
                        className="font-mono text-[10px]"
                      >
                        Score {lead.score}
                      </Badge>
                    </div>
                  </div>
                  {lead.scoreFactors.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {lead.scoreFactors.map((factor) => (
                        <Badge
                          key={factor}
                          variant="outline"
                          className="text-[10px] text-muted-foreground font-normal max-w-full whitespace-normal text-left h-auto"
                        >
                          {factor}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <div className="text-[10px] font-mono text-muted-foreground">
                    {formatIstTimestamp(lead.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Explicit Post Limitations */}
      {post.limitations.length > 0 && (
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-1.5 text-xs">
          <div className="font-medium text-foreground">
            Post Data &amp; Comparison Limitations ({post.limitations.length})
          </div>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-muted-foreground">
            {post.limitations.map((lim) => (
              <li key={lim} className="break-words">
                {lim}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
