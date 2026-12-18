"use client";

import { Badge } from "@/components/ui/badge";
import { formatZonedDateTime } from "@/lib/calendar/timezone";
import type {
  MetricSourceKind,
  MetricStatusCode,
  PerformanceTier,
} from "@/lib/analytics/metrics";

const INT_FORMATTER = new Intl.NumberFormat("en-US");

export function formatIstTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return formatZonedDateTime(iso, "Asia/Kolkata");
  } catch {
    return iso;
  }
}

export function formatIstShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    const full = formatZonedDateTime(iso, "Asia/Kolkata");
    return full.split(",")[0] ?? full;
  } catch {
    return iso.slice(0, 10);
  }
}

export function resolveMissingMetricLabel(options: {
  metricStatus?: MetricStatusCode;
  snapshotStatus?: string | null;
  context?: "account" | "post";
  fallback?: string;
}): string {
  const { metricStatus, snapshotStatus, context = "post", fallback = "—" } = options;
  if (metricStatus === "unsupported") {
    return context === "account" ? "Unsupported (API)" : "N/A (Format)";
  }
  if (metricStatus === "null_pending" || snapshotStatus === "pending_processing") {
    return context === "account" ? "Missing (Not Returned)" : "Pending (< 48h)";
  }
  if (metricStatus === "permission_denied" || snapshotStatus === "permission_missing") {
    return "Permission Required";
  }
  if (metricStatus === "threshold_unmet") {
    return "Unavailable (< 100 followers)";
  }
  if (metricStatus === "retention_expired") {
    return "Expired (> 2y)";
  }
  if (metricStatus === "error" || snapshotStatus === "error") {
    return "Unavailable (Error)";
  }
  return fallback;
}

export function formatNullableInteger(
  value: number | null | undefined,
  options?: {
    metricStatus?: MetricStatusCode;
    snapshotStatus?: string | null;
    context?: "account" | "post";
    fallback?: string;
  }
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return resolveMissingMetricLabel(options ?? {});
  }
  return INT_FORMATTER.format(Math.round(value));
}

export function formatNullablePercent(
  value: number | null | undefined,
  options?: {
    decimals?: number;
    metricStatus?: MetricStatusCode;
    snapshotStatus?: string | null;
    fallback?: string;
  }
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return resolveMissingMetricLabel(options ?? {});
  }
  const decimals = options?.decimals ?? 1;
  return `${value.toFixed(decimals)}%`;
}

export function formatWatchTimeMs(
  ms: number | null | undefined,
  options?: {
    metricStatus?: MetricStatusCode;
    snapshotStatus?: string | null;
    fallback?: string;
  }
): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return resolveMissingMetricLabel(options ?? {});
  }
  if (ms === 0) return "0s";
  const totalSec = ms / 1000;
  if (totalSec < 60) {
    return `${totalSec.toFixed(1)}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const remSec = Math.round(totalSec % 60);
  if (mins < 60) {
    return `${mins}m ${String(remSec).padStart(2, "0")}s`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hours}h ${remMins}m`;
}

export function formatContentFormatLabel(
  mediaProductType: string | null | undefined,
  contentType: string
): string {
  const key = (mediaProductType ?? contentType).toUpperCase();
  if (key === "REELS" || key === "REEL") return "Reel";
  if (key === "CAROUSEL_ALBUM" || key === "CAROUSEL") return "Carousel";
  if (key === "FEED" || key === "IMAGE" || key === "POST") return "Feed Post";
  if (key === "STORY") return "Story";
  return key;
}

export function BaselineDeltaBadge({
  deltaPct,
  sampleCount,
  tier,
}: {
  deltaPct: number | null;
  sampleCount: number;
  tier: PerformanceTier;
}) {
  if (deltaPct === null || sampleCount < 5 || tier === "insufficient_baseline") {
    return (
      <Badge variant="outline" className="text-muted-foreground font-normal">
        Insufficient baseline (&lt; 5)
      </Badge>
    );
  }

  const formatted = `${deltaPct >= 0 ? "+" : ""}${Math.round(deltaPct)}% vs median`;

  if (tier === "outperforming") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 font-mono tabular-nums"
      >
        {formatted}
      </Badge>
    );
  }

  if (tier === "underperforming") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 font-mono tabular-nums"
      >
        {formatted}
      </Badge>
    );
  }

  return (
    <Badge variant="secondary" className="font-mono tabular-nums">
      {formatted}
    </Badge>
  );
}

export function SnapshotStatusBadge({ status }: { status: string | null }) {
  if (!status) {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        Not Synced
      </Badge>
    );
  }
  if (status === "ok") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
      >
        Official Insights
      </Badge>
    );
  }
  if (status === "pending_processing") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
      >
        Pending (&lt; 48h)
      </Badge>
    );
  }
  if (status === "permission_missing") {
    return (
      <Badge
        variant="outline"
        className="border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
      >
        Permission Required
      </Badge>
    );
  }
  if (status === "partial") {
    return <Badge variant="secondary">Partial Metrics</Badge>;
  }
  if (status === "error" || status === "unavailable") {
    return <Badge variant="destructive">Unavailable</Badge>;
  }
  return <Badge variant="outline">{status}</Badge>;
}

export function MetricSourceLabel({
  source,
  officialText = "Official",
  calculatedText = "Calculated Sum",
}: {
  source: MetricSourceKind | null;
  officialText?: string;
  calculatedText?: string;
}) {
  if (!source) return null;
  return (
    <span className="text-[11px] text-muted-foreground">
      {source === "official" ? officialText : calculatedText}
    </span>
  );
}
