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
import {
  CTA_TYPE_LABELS,
  EDITORIAL_FORMAT_LABELS,
  HOOK_PATTERN_LABELS,
  type CtaType,
  type EditorialFormat,
  type HookPattern,
} from "@/lib/intelligence/classification-constants";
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
  views_vs_median: "Views vs peer median",
  er_vs_median: "ER by reach vs median",
  save_rate_vs_median: "Save rate vs median",
  leads: "Attributed leads",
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
    return `${diff > 0 ? "+" : ""}${diff.toFixed(2)} pp`;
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
  compact = false,
}: {
  tier: SampleConfidenceTier;
  sampleCount?: number;
  compact?: boolean;
}) {
  const label = compact
    ? tier === "insufficient"
      ? `n=${sampleCount ?? 0} (<3)`
      : tier === "low"
        ? `Low (n=${sampleCount ?? 3})`
        : tier === "moderate"
          ? `Mod (n=${sampleCount ?? 5})`
          : `Strong (n=${sampleCount ?? 10})`
    : SAMPLE_CONFIDENCE_LABELS[tier];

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
          ? `No peer median (n=${comparison.sampleCount})`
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
        Studio-Linked Verified
      </Badge>
    );
  }
  if (source === "manual") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 max-w-full whitespace-normal text-left h-auto"
      >
        Verified Manual
      </Badge>
    );
  }
  if (source === "staged_ai") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 max-w-full whitespace-normal text-left h-auto"
      >
        Staged AI (Unverified)
      </Badge>
    );
  }
  if (source === "unverified_ai") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 max-w-full whitespace-normal text-left h-auto"
      >
        Unverified AI
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="text-muted-foreground max-w-full whitespace-normal text-left h-auto"
    >
      Unclassified
    </Badge>
  );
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
  filters,
  activeAccountId,
  accounts,
  onFiltersChange,
  onResetFilters,
  onNavigateToReadiness,
}: {
  data: PerformanceIntelligenceData;
  filters: PerformanceIntelligenceFilterState;
  activeAccountId: string;
  accounts: Array<{ id: string; username: string }>;
  onFiltersChange: (patch: Partial<PerformanceIntelligenceFilterState>) => void;
  onResetFilters: () => void;
  onNavigateToReadiness?: () => void;
}) {
  const [sortBy, setSortBy] = useState<IntelligenceSortKey>("newest");
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);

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

  const hasActiveIntelligenceFilters =
    filters.intelRange !== "all" ||
    filters.vPillar !== "all" ||
    filters.vFormat !== "all" ||
    filters.vLanguage !== "all";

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
    <div className="flex flex-col gap-6 min-w-0">
      {/* 1. Header & Classification Coverage / Limitations Strip */}
      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>Multi-Dimensional Performance Intelligence</CardTitle>
                <Badge variant="outline">4 Independent Dimensions</Badge>
                {activeAccountLabel && (
                  <Badge variant="secondary">@{activeAccountLabel}</Badge>
                )}
              </div>
              <CardDescription>
                Evaluates Discovery, Engagement, Audience Resonance, and Business
                Outcomes separately against leave-one-out same-account,
                same-format peer medians.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Badge variant="secondary" className="font-mono">
                <ShieldCheck className="size-3" />
                {classificationCoverage.verifiedCount}/
                {classificationCoverage.totalPosts} Verified
                {classificationCoverage.verifiedPct !== null
                  ? ` (${classificationCoverage.verifiedPct}%)`
                  : ""}
              </Badge>
              {onNavigateToReadiness &&
                classificationCoverage.unverifiedCount > 0 && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={onNavigateToReadiness}
                  >
                    Verify in Readiness &amp; Tags
                  </Button>
                )}
            </div>
          </div>

          {/* Classification coverage breakdown */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge variant="outline" className="font-mono">
              Studio-Linked: {classificationCoverage.masterSyncedCount}
            </Badge>
            <Badge variant="outline" className="font-mono">
              Manual Verified: {classificationCoverage.manualVerifiedCount}
            </Badge>
            <Badge
              variant="outline"
              className="font-mono border-amber-300 bg-amber-50/70 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
            >
              Staged AI (Unverified): {classificationCoverage.stagedAiCount}
            </Badge>
            <Badge
              variant="outline"
              className="font-mono border-amber-300 bg-amber-50/70 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
            >
              Unverified AI: {classificationCoverage.unverifiedAiCount}
            </Badge>
            <Badge variant="outline" className="font-mono text-muted-foreground">
              Unclassified: {classificationCoverage.unclassifiedCount}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {/* Explicit verification & missing duration callout */}
          <div
            role="note"
            className="flex items-start gap-2 rounded-lg border border-amber-400/70 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            <div className="flex flex-col gap-1 min-w-0">
              <span className="font-medium">
                AI suggestions are NOT treated as verified until approved /
                manually verified (or linked to a Studio draft). Posts without{" "}
                <code className="font-mono">durationSec</code> omit video
                completion/retention percentage.
              </span>
              <span className="text-[11px] opacity-90">
                {SAMPLE_CONFIDENCE_DISCLOSURE}
              </span>
            </div>
          </div>

          {/* Account snapshot separation & global limitations */}
          <div className="rounded-lg border bg-muted/25 px-3 py-2.5 text-xs text-muted-foreground flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-foreground font-medium">
              <span className="inline-flex items-center gap-1.5">
                <Info className="size-3.5 shrink-0" />
                <span>Account Snapshot Separation &amp; Data Limitations</span>
              </span>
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
        </CardContent>
      </Card>

      {/* 2. Intelligence Filter Controls & Sort Bar */}
      <div className="rounded-xl border bg-card p-3 flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5">
          {/* Date range */}
          <div className="w-full sm:w-auto">
            <Select
              value={filters.intelRange}
              onValueChange={(v) => {
                if (v) {
                  onFiltersChange({ intelRange: v as PerformanceDateRange });
                }
              }}
            >
              <SelectTrigger
                className="w-full sm:w-36"
                size="sm"
                aria-label="Intelligence date range"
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

          {/* Verified Content Pillar */}
          <div className="w-full sm:w-auto">
            <Select
              value={filters.vPillar}
              onValueChange={(v) => {
                if (v) onFiltersChange({ vPillar: v });
              }}
            >
              <SelectTrigger
                className="w-full sm:w-48"
                size="sm"
                aria-label="Verified content pillar filter"
              >
                <SelectValue>
                  {(v: string | null) => {
                    if (!v || v === "all") return "All verified pillars";
                    if (v === UNVERIFIED_PILLAR_FILTER) {
                      return "Unverified / Unassigned";
                    }
                    return v;
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All verified pillars</SelectItem>
                {verifiedFilterOptions.pillars.map((pillar) => (
                  <SelectItem key={pillar} value={pillar}>
                    {pillar}
                  </SelectItem>
                ))}
                <SelectItem value={UNVERIFIED_PILLAR_FILTER}>
                  Unverified / Unassigned
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Verified Editorial Format */}
          <div className="w-full sm:w-auto">
            <Select
              value={filters.vFormat}
              onValueChange={(v) => {
                if (v) onFiltersChange({ vFormat: v });
              }}
            >
              <SelectTrigger
                className="w-full sm:w-48"
                size="sm"
                aria-label="Verified editorial format filter"
              >
                <SelectValue>
                  {(v: string | null) =>
                    !v || v === "all"
                      ? "All verified formats"
                      : formatEditorialFormatLabel(v)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All verified formats</SelectItem>
                {verifiedFilterOptions.editorialFormats.map((fmt) => (
                  <SelectItem key={fmt} value={fmt}>
                    {formatEditorialFormatLabel(fmt)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Verified Language */}
          <div className="w-full sm:w-auto">
            <Select
              value={filters.vLanguage}
              onValueChange={(v) => {
                if (v) onFiltersChange({ vLanguage: v });
              }}
            >
              <SelectTrigger
                className="w-full sm:w-44"
                size="sm"
                aria-label="Verified language filter"
              >
                <SelectValue>
                  {(v: string | null) =>
                    !v || v === "all"
                      ? "All verified languages"
                      : formatLanguageLabel(v)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All verified languages</SelectItem>
                {verifiedFilterOptions.languages.map((lang) => (
                  <SelectItem key={lang} value={lang}>
                    {formatLanguageLabel(lang)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Sort control */}
          <div className="w-full sm:w-auto sm:ml-auto">
            <Select
              value={sortBy}
              onValueChange={(v) => {
                if (v) setSortBy(v as IntelligenceSortKey);
              }}
            >
              <SelectTrigger
                className="w-full sm:w-52"
                size="sm"
                aria-label="Sort performance intelligence posts"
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
              className="w-full sm:w-auto"
            >
              Clear filters
            </Button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-muted-foreground">
          <span>
            Showing {sortedPosts.length} post
            {sortedPosts.length === 1 ? "" : "s"} · Peer baselines stay fixed
            per (account, format) · Timestamps in IST (Asia/Kolkata)
          </span>
          {verifiedFilterOptions.pillars.length === 0 && (
            <span className="text-amber-800 dark:text-amber-300">
              0 verified pillars yet in this window — unapproved AI suggestions
              never populate verified filters.
            </span>
          )}
        </div>
      </div>

      {/* 3. Four Independent Performance Dimension Panels (2x2 on lg, 1 col on mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Dimension 1: Discovery */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>1. Discovery</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="font-mono text-[11px]">
                  Views {discovery.viewsCoverage.withData}/
                  {discovery.viewsCoverage.total} · Reach{" "}
                  {discovery.reachCoverage.withData}/
                  {discovery.reachCoverage.total}
                </Badge>
                <ConfidenceTierBadge tier={discovery.confidenceTier} />
              </div>
            </div>
            <CardDescription>
              Cumulative reach &amp; view distribution and descriptive replay depth.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <DimensionStatTile
                label="Total Views"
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
                label="Median Views / Reached Account"
                value={formatViewsPerReach(
                  discovery.medianViewsPerReachedAccount
                )}
                neutralTag="Replay depth · neutral"
              />
            </div>

            {/* Account-level Format Peer Baselines */}
            <div className="rounded-lg border bg-muted/15 p-2.5 flex flex-col gap-2">
              <div className="text-[11px] font-medium text-foreground">
                Account &amp; Format Peer Baselines (Leave-One-Out Pool)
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
                          @{baseline.accountUsername} ·{" "}
                          {baseline.canonicalFormatLabel} ({baseline.totalPosts}{" "}
                          post{baseline.totalPosts === 1 ? "" : "s"})
                        </span>
                        <ConfidenceTierBadge
                          tier={baseline.metrics.views.confidenceTier}
                          sampleCount={baseline.metrics.views.sampleCount}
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
                          (n={baseline.metrics.views.sampleCount})
                        </span>
                        <span>
                          Reach med:{" "}
                          <strong className="text-foreground">
                            {formatNullableInteger(
                              baseline.metrics.reach.median
                            )}
                          </strong>{" "}
                          (n={baseline.metrics.reach.sampleCount})
                        </span>
                        <span>
                          Replay med:{" "}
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

        {/* Dimension 2: Engagement */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>2. Engagement</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="font-mono text-[11px]">
                  n={erSampleCount} ER · {engagement.coverage.withData}/
                  {engagement.coverage.total} posts
                </Badge>
                <ConfidenceTierBadge tier={engagement.confidenceTier} />
              </div>
            </div>
            <CardDescription>
              Interaction components shown separately alongside reach-normalized
              engagement rates.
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
                label="Median ER by Reach"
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
                label="Median Comment Rate / Reach"
                value={formatNullablePercent(
                  engagement.medianCommentRateByReach,
                  { decimals: 2 }
                )}
              />
            </div>

            <div className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground mt-auto">
              {engagement.disclosure}
            </div>
          </CardContent>
        </Card>

        {/* Dimension 3: Audience Resonance */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>3. Audience Resonance</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="font-mono text-[11px]">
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
              High-signal saves, shares, and Reels watch time (nulls preserved
              honestly).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <DimensionStatTile
                label="Total Saves"
                value={formatNullableInteger(resonance.totalSaves)}
              />
              <DimensionStatTile
                label="Median Save Rate / Reach"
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
                label="Median Share Rate / Reach"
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
                subtext="Completion % omitted when durationSec unavailable"
              />
            </div>

            <div className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground mt-auto">
              {resonance.disclosure}
            </div>
          </CardContent>
        </Card>

        {/* Dimension 4: Business Outcomes */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>4. Business Outcomes</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="font-mono text-[11px]">
                  {business.postsWithAttributedLeads}/{business.postCount} posts
                  w/ leads
                </Badge>
                <Badge variant="secondary">Lead.contentId Only</Badge>
              </div>
            </div>
            <CardDescription>
              Direct DB Lead attributions strictly via{" "}
              <code className="font-mono">Lead.contentId</code> (never inferred
              from comments, likes, or saves).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <DimensionStatTile
                label="Attributed Leads"
                value={formatNullableInteger(business.totalAttributedLeads)}
              />
              <DimensionStatTile
                label="Posts w/ Leads"
                value={formatNullableInteger(business.postsWithAttributedLeads)}
              />
              <DimensionStatTile
                label="High-Intent Leads"
                value={formatNullableInteger(business.highIntentLeadCount)}
              />
              <DimensionStatTile
                label="Avg Lead Score"
                value={
                  business.avgLeadScore !== null
                    ? business.avgLeadScore.toFixed(1)
                    : "—"
                }
              />
              <DimensionStatTile
                label="Max Lead Score"
                value={formatNullableInteger(business.maxLeadScore)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg border p-2.5 flex flex-col gap-1.5">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Lead Status Distribution
                </div>
                {business.leadStatusDistribution.length === 0 ? (
                  <span className="text-[11px] text-muted-foreground">
                    No attributed leads in current view.
                  </span>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {business.leadStatusDistribution.map((item) => (
                      <Badge
                        key={item.status}
                        variant="outline"
                        className="font-mono capitalize text-[11px]"
                      >
                        {item.status} · {item.count}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border p-2.5 flex flex-col gap-1.5">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Lead Intent Distribution
                </div>
                {business.leadIntentDistribution.length === 0 ? (
                  <span className="text-[11px] text-muted-foreground">
                    No attributed lead intents in current view.
                  </span>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {business.leadIntentDistribution.map((item) => (
                      <Badge
                        key={item.intent}
                        variant="secondary"
                        className="font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
                      >
                        {item.intent} · {item.count}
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

      {/* 4. Per-Reel / Per-Post Comparison View */}
      {sortedPosts.length === 0 ? (
        <Card>
          <CardContent className="py-8 flex flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-muted-foreground">
              No posts match the selected Performance Intelligence filters.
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
                  <TableHead className="w-[26%]">
                    Post, Age &amp; Verified Status
                  </TableHead>
                  <TableHead className="w-[15%]">Discovery</TableHead>
                  <TableHead className="w-[15%]">Engagement</TableHead>
                  <TableHead className="w-[16%]">Resonance</TableHead>
                  <TableHead className="w-[16%]">Business</TableHead>
                  <TableHead className="w-[12%] text-right">Actions</TableHead>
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
                Replay depth:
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
                (n={post.discovery.viewsComparison.sampleCount})
              </div>
              <PeerDeltaPill
                comparison={post.discovery.viewsComparison}
                kind="integer"
              />
              <ConfidenceTierBadge
                tier={post.discovery.viewsComparison.confidenceTier}
                sampleCount={post.discovery.viewsComparison.sampleCount}
                compact
              />
            </div>
          </div>
        </TableCell>

        {/* Column 3: Engagement */}
        <TableCell className="whitespace-normal">
          <div className="flex flex-col gap-1.5 text-xs">
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono tabular-nums">
              <span className="text-muted-foreground font-sans">
                ER (Reach):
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
                ER med:{" "}
                {formatNullablePercent(
                  post.engagement.engagementRateByReachComparison
                    .baselineMedian,
                  { decimals: 2 }
                )}{" "}
                (n={post.engagement.engagementRateByReachComparison.sampleCount})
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
                compact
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
                (n={post.resonance.saveRateByReachComparison.sampleCount})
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
                compact
              />
            </div>
          </div>
        </TableCell>

        {/* Column 5: Business */}
        <TableCell className="whitespace-normal">
          <div className="flex flex-col gap-1.5 text-xs">
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono tabular-nums">
              <span className="text-muted-foreground font-sans">Leads:</span>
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
                Leads med:{" "}
                {formatNullableInteger(
                  post.business.leadCountComparison.baselineMedian
                )}{" "}
                (n={post.business.leadCountComparison.sampleCount})
              </div>
              <PeerDeltaPill
                comparison={post.business.leadCountComparison}
                kind="integer"
              />
              <ConfidenceTierBadge
                tier={post.business.leadCountComparison.confidenceTier}
                sampleCount={post.business.leadCountComparison.sampleCount}
                compact
              />
            </div>
          </div>
        </TableCell>

        {/* Column 6: Actions */}
        <TableCell className="text-right">
          <div className="flex flex-col items-end gap-1.5">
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
            <div className="flex items-center justify-between gap-1">
              <span className="font-medium text-foreground">Discovery</span>
              <ConfidenceTierBadge
                tier={post.discovery.viewsComparison.confidenceTier}
                sampleCount={post.discovery.viewsComparison.sampleCount}
                compact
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
                  Replay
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
            <div className="flex items-center justify-between gap-1">
              <span className="font-medium text-foreground">Engagement</span>
              <ConfidenceTierBadge
                tier={
                  post.engagement.engagementRateByReachComparison.confidenceTier
                }
                sampleCount={
                  post.engagement.engagementRateByReachComparison.sampleCount
                }
                compact
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums">
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  ER (Reach)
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
            <div className="flex items-center justify-between gap-1">
              <span className="font-medium text-foreground">Resonance</span>
              <ConfidenceTierBadge
                tier={post.resonance.saveRateByReachComparison.confidenceTier}
                sampleCount={
                  post.resonance.saveRateByReachComparison.sampleCount
                }
                compact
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
            <div className="flex items-center justify-between gap-1">
              <span className="font-medium text-foreground">Business</span>
              <ConfidenceTierBadge
                tier={post.business.leadCountComparison.confidenceTier}
                sampleCount={post.business.leadCountComparison.sampleCount}
                compact
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums">
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-sans">
                  Leads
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
}: {
  label: string;
  comparison: MetricPeerComparison;
  kind: MetricFormattingKind;
  snapshotStatus: string | null;
  neutralNote?: string;
  extraMeta?: ReactNode;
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
          (n={comparison.sampleCount})
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <PeerDeltaPill comparison={comparison} kind={kind} />
          <ConfidenceTierBadge
            tier={comparison.confidenceTier}
            sampleCount={comparison.sampleCount}
            compact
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

  return (
    <div className="flex flex-col gap-4 min-w-0">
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
                , n={discovery.ageMatchedSampleCount})
              </div>
              <ComparisonMetricRow
                label="Age-Matched Views"
                comparison={discovery.ageMatchedViews}
                kind="integer"
                snapshotStatus={post.snapshotStatus}
              />
              <ComparisonMetricRow
                label="Age-Matched Reach"
                comparison={discovery.ageMatchedReach}
                kind="integer"
                snapshotStatus={post.snapshotStatus}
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
              Verified Classification &amp; Editorial Context
            </span>
            <ClassificationStatusBadge source={classification.source} />
          </div>

          {classification.verified ? (
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <span className="text-muted-foreground block">
                  Verified Pillar
                </span>
                <span className="font-medium text-foreground">
                  {classification.verifiedPillar ?? "Unassigned"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Editorial Format
                </span>
                <span className="font-medium text-foreground">
                  {formatEditorialFormatLabel(classification.verifiedFormat)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Language</span>
                <span className="font-medium text-foreground">
                  {formatLanguageLabel(classification.verifiedLanguage)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Tone</span>
                <span className="font-medium text-foreground">
                  {formatToneLabel(classification.verifiedTone)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Hook Pattern
                </span>
                <span className="font-medium text-foreground">
                  {formatHookPatternLabel(classification.verifiedHookPattern)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">CTA Type</span>
                <span className="font-medium text-foreground">
                  {formatCtaTypeLabel(classification.verifiedCtaType)}
                </span>
              </div>
              {classification.hookText && (
                <div className="col-span-2">
                  <span className="text-muted-foreground block">
                    Verified Hook Text
                  </span>
                  <span className="text-foreground break-words">
                    &ldquo;{classification.hookText}&rdquo;
                  </span>
                </div>
              )}
              {classification.ctaText && (
                <div className="col-span-2">
                  <span className="text-muted-foreground block">
                    Verified CTA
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
                ? "This post has an unapproved staged AI suggestion only. Per Creator OS safety rules, unverified AI fields are hidden from verified performance dimensions until manually reviewed."
                : classification.source === "unverified_ai"
                  ? "This post has unverified AI-inferred tags (`manuallyVerified: false`) and is excluded from verified dimensions until approved."
                  : "No verified classification exists yet. Link to a Studio draft or classify in Readiness & Tags."}
            </div>
          )}
        </div>
      </div>

      {/* 4D Metric Peer Comparisons */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Discovery Breakdown */}
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 min-w-0">
          <div className="text-xs font-medium text-foreground">
            Discovery vs Same-Format Peers ({post.canonicalFormatLabel})
          </div>
          <ComparisonMetricRow
            label="Views"
            comparison={discovery.viewsComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
          />
          <ComparisonMetricRow
            label="Reach"
            comparison={discovery.reachComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
          />
          <ComparisonMetricRow
            label="Views / Reached Account"
            comparison={discovery.viewsPerReachedAccountComparison}
            kind="ratio"
            snapshotStatus={post.snapshotStatus}
            neutralNote="Replay depth · neutral"
          />
        </div>

        {/* Engagement Breakdown */}
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 min-w-0">
          <div className="text-xs font-medium text-foreground">
            Engagement Components vs Same-Format Peers
          </div>
          <ComparisonMetricRow
            label="ER by Reach"
            comparison={engagement.engagementRateByReachComparison}
            kind="percent"
            snapshotStatus={post.snapshotStatus}
          />
          <ComparisonMetricRow
            label="Total Interactions"
            comparison={engagement.totalInteractionsComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
            extraMeta={
              <MetricSourceLabel source={engagement.totalInteractionsSource} />
            }
          />
          <ComparisonMetricRow
            label="Likes"
            comparison={engagement.likesComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
          />
          <ComparisonMetricRow
            label="Comments"
            comparison={engagement.commentsComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
          />
          <ComparisonMetricRow
            label="Comment Rate by Reach"
            comparison={engagement.commentRateByReachComparison}
            kind="percent"
            snapshotStatus={post.snapshotStatus}
          />
        </div>

        {/* Resonance Breakdown */}
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 min-w-0">
          <div className="text-xs font-medium text-foreground">
            Audience Resonance vs Same-Format Peers
          </div>
          <ComparisonMetricRow
            label="Save Rate by Reach"
            comparison={resonance.saveRateByReachComparison}
            kind="percent"
            snapshotStatus={post.snapshotStatus}
          />
          <ComparisonMetricRow
            label="Share Rate by Reach"
            comparison={resonance.shareRateByReachComparison}
            kind="percent"
            snapshotStatus={post.snapshotStatus}
          />
          <ComparisonMetricRow
            label="Saves"
            comparison={resonance.savesComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
          />
          <ComparisonMetricRow
            label="Shares"
            comparison={resonance.sharesComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
          />
          <ComparisonMetricRow
            label="Avg Watch Time"
            comparison={resonance.avgWatchTimeMsComparison}
            kind="watch_time"
            snapshotStatus={post.snapshotStatus}
            neutralNote={
              !resonance.watchTimeSupported
                ? "Reels only"
                : classification.durationSec === null
                  ? "Completion % omitted"
                  : undefined
            }
          />
        </div>

        {/* Business Breakdown + Attributed Leads */}
        <div className="rounded-lg border bg-background p-3 flex flex-col gap-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              Business Outcomes (Strict Lead.contentId)
            </span>
            <Badge variant="outline" className="font-mono text-[11px]">
              {business.attributedLeadCount} attributed
            </Badge>
          </div>

          <ComparisonMetricRow
            label="Attributed Leads"
            comparison={business.leadCountComparison}
            kind="integer"
            snapshotStatus={post.snapshotStatus}
          />

          {business.leads.length === 0 ? (
            <div className="rounded-md border border-dashed p-2.5 text-[11px] text-muted-foreground">
              No Leads explicitly attributed to this post via{" "}
              <code className="font-mono">Lead.contentId</code>.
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
                          {lead.intent}
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className="capitalize text-[10px]"
                      >
                        {lead.stage} · {lead.status}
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
