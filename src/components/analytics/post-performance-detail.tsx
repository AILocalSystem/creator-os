"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { refreshContentInsightsAction } from "@/app/analytics/actions";
import {
  BaselineDeltaBadge,
  formatContentFormatLabel,
  formatIstTimestamp,
  formatNullableInteger,
  formatNullablePercent,
  formatWatchTimeMs,
  MetricSourceLabel,
  SnapshotStatusBadge,
} from "@/components/analytics/analytics-badges";
import { SnapshotProgressionChart } from "@/components/analytics/performance-trend-chart";
import { ReconcileContentDialog } from "@/components/analytics/reconcile-content-dialog";
import {
  formatDemandSlugLabel,
  formatLeadIntentLabel,
  formatLeadStageLabel,
  formatLeadStatusLabel,
  formatPrimaryCategoryLabel,
} from "@/lib/display";
import {
  PIPELINE_STATUS_LABELS,
  PLANNER_FORMAT_LABELS,
  SCRIPT_SECTION_LABELS,
  type ContentPipelineStatus,
  type PlannerContentFormat,
} from "@/lib/studio/constants";
import {
  evaluateRecommendationOutcome,
  type OutcomeMetricVerdict,
} from "@/lib/intelligence/recommendation-outcome";
import type { ContentPerformanceDetail } from "@/lib/analytics/queries";
import type { InsightsSyncOutcome } from "@/lib/analytics/sync-insights";

function getOutcomeVerdictLabel(verdict: OutcomeMetricVerdict): string {
  switch (verdict) {
    case "improved":
      return "Improved";
    case "declined":
      return "Declined";
    case "similar":
      return "Similar";
    case "inconclusive":
      return "Inconclusive";
  }
}

function getOutcomeVerdictBadgeClass(verdict: OutcomeMetricVerdict): string {
  switch (verdict) {
    case "improved":
      return "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200";
    case "declined":
      return "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200";
    case "similar":
      return "border-border bg-muted/50 text-foreground";
    case "inconclusive":
      return "border-dashed border-border text-muted-foreground";
  }
}

function renderFormatIcon(mediaProductType: string | null, contentType: string) {
  const key = (mediaProductType ?? contentType).toUpperCase();
  if (key === "REELS" || key === "REEL") {
    return <Film className="size-5 text-muted-foreground" />;
  }
  if (key === "CAROUSEL_ALBUM" || key === "CAROUSEL") {
    return <Layers className="size-5 text-muted-foreground" />;
  }
  return <ImageIcon className="size-5 text-muted-foreground" />;
}

export function PostPerformanceDetail({
  detail,
  isDemo,
  canSyncInsights,
}: {
  detail: ContentPerformanceDetail;
  isDemo: boolean;
  canSyncInsights: boolean;
}) {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshOutcome, setRefreshOutcome] = useState<InsightsSyncOutcome | null>(
    null
  );
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [scriptExpanded, setScriptExpanded] = useState(false);

  const { post, latestMetrics, snapshotTimeline, linkedMasterContent, topComments, attributedLeads } =
    detail;

  const outcome = linkedMasterContent
    ? evaluateRecommendationOutcome({
        contentId: post.id,
        actual: {
          views: latestMetrics.views,
          reach: latestMetrics.reach,
          engagementRateByReach: latestMetrics.engagementRateByReach,
          saveRateByReach: latestMetrics.saveRateByReach,
          attributedLeadCount: attributedLeads.length,
          snapshotStatus: latestMetrics.snapshotStatus,
        },
        currentPeerBaseline: {
          medianViews: latestMetrics.baselineMedianViews,
        },
        sourceContext: linkedMasterContent.sourceContext,
      })
    : null;

  const isReel =
    post.contentType === "reel" || post.mediaProductType === "REELS";
  const avgWatchStatus =
    latestMetrics.metricStatus.avgWatchTimeMs ??
    latestMetrics.metricStatus.ig_reels_avg_watch_time ??
    (!isReel ? "unsupported" : undefined);
  const totalWatchStatus =
    latestMetrics.metricStatus.totalWatchTimeMs ??
    latestMetrics.metricStatus.ig_reels_video_view_total_time ??
    (!isReel ? "unsupported" : undefined);

  async function handleRefreshPost() {
    setRefreshing(true);
    setRefreshOutcome(null);
    try {
      const res = await refreshContentInsightsAction({ contentId: post.id });
      setRefreshOutcome(res);
      if (res.status === "success") {
        router.refresh();
      }
    } catch (err) {
      setRefreshOutcome({
        status: "error",
        message:
          err instanceof Error ? err.message : "Could not refresh post insights.",
      });
    } finally {
      setRefreshing(false);
    }
  }

  const metricCards: Array<{
    label: string;
    value: string;
    caption: string;
  }> = [
    {
      label: "Views",
      value: formatNullableInteger(latestMetrics.views, {
        metricStatus: latestMetrics.metricStatus.views,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: "Official · Views (includes replays)",
    },
    {
      label: "Reach",
      value: formatNullableInteger(latestMetrics.reach, {
        metricStatus: latestMetrics.metricStatus.reach,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: "Official · Unique accounts",
    },
    {
      label: "Likes",
      value: formatNullableInteger(latestMetrics.likes, {
        metricStatus: latestMetrics.metricStatus.likes,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: "Official · Organic likes",
    },
    {
      label: "Comments",
      value: formatNullableInteger(latestMetrics.comments, {
        metricStatus: latestMetrics.metricStatus.comments,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: "Official · Organic comments",
    },
    {
      label: "Shares",
      value: formatNullableInteger(latestMetrics.shares, {
        metricStatus: latestMetrics.metricStatus.shares,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: "Official · Organic shares",
    },
    {
      label: "Saves",
      value: formatNullableInteger(latestMetrics.saves, {
        metricStatus: latestMetrics.metricStatus.saves ?? latestMetrics.metricStatus.saved,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: "Official · Bookmarks / saves",
    },
    {
      label: "Total Interactions",
      value: formatNullableInteger(latestMetrics.totalInteractions, {
        metricStatus:
          latestMetrics.metricStatus.totalInteractions ??
          latestMetrics.metricStatus.total_interactions,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption:
        latestMetrics.totalInteractionsSource === "calculated"
          ? "Likes + comments + shares + saves"
          : "Total post interactions",
    },
    {
      label: "Engagement Rate",
      value: formatNullablePercent(latestMetrics.engagementRateByReach, {
        decimals: 2,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: "Interactions divided by people reached",
    },
    {
      label: "Save Rate",
      value: formatNullablePercent(latestMetrics.saveRateByReach, {
        decimals: 2,
        metricStatus: latestMetrics.metricStatus.saves ?? latestMetrics.metricStatus.saved,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: "Saves divided by people reached",
    },
    {
      label: "Share Rate",
      value: formatNullablePercent(latestMetrics.shareRateByReach, {
        decimals: 2,
        metricStatus: latestMetrics.metricStatus.shares,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: "Shares divided by people reached",
    },
    {
      label: "Reels Avg Watch Time",
      value: formatWatchTimeMs(latestMetrics.avgWatchTimeMs, {
        metricStatus: avgWatchStatus,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: isReel
        ? "Official Reels average watch time"
        : "Reels only",
    },
    {
      label: "Reels Total Watch Time",
      value: formatWatchTimeMs(latestMetrics.totalWatchTimeMs, {
        metricStatus: totalWatchStatus,
        snapshotStatus: latestMetrics.snapshotStatus,
      }),
      caption: isReel
        ? "Official Reels total watch time"
        : "Reels only",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Link href="/analytics" className="w-fit">
          <Button type="button" size="sm" variant="ghost">
            <ArrowLeft className="size-4" />
            Back to Performance Analytics
          </Button>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {post.url && (
            <a href={post.url} target="_blank" rel="noreferrer">
              <Button type="button" size="sm" variant="outline">
                <ExternalLink className="size-3.5" />
                View on Instagram
              </Button>
            </a>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setReconcileOpen(true)}
          >
            <Link2 className="size-3.5" />
            {linkedMasterContent ? "Change / Unlink Script" : "Link Studio Script"}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isDemo || !canSyncInsights || refreshing}
            onClick={() => void handleRefreshPost()}
          >
            {refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Refresh Post Insights
          </Button>
        </div>
      </div>

      {refreshOutcome && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            refreshOutcome.status === "success"
              ? "border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
              : refreshOutcome.status === "error" || refreshOutcome.status === "auth_failed"
                ? "border-destructive/50 bg-destructive/5 text-destructive"
                : "border-amber-400/70 bg-amber-50/70 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
          }`}
        >
          {refreshOutcome.status === "success" ? (
            <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          )}
          <span>
            {refreshOutcome.message ?? "Post Insights refreshed successfully."}
          </span>
        </div>
      )}

      {/* Post Header Card */}
      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="size-12 rounded-lg border bg-muted/40 shrink-0 flex items-center justify-center">
                {renderFormatIcon(post.mediaProductType, post.contentType)}
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">@{post.accountUsername}</Badge>
                  <Badge variant="outline">
                    {formatContentFormatLabel(post.mediaProductType, post.contentType)}
                  </Badge>
                  <SnapshotStatusBadge status={latestMetrics.snapshotStatus} />
                  {post.isStandalone && !linkedMasterContent && (
                    <Badge variant="outline">Spontaneous Post</Badge>
                  )}
                  {isDemo && <Badge variant="outline">Demo Dataset</Badge>}
                </div>
                <h1 className="text-lg font-semibold leading-snug break-words">
                  {post.caption?.trim() || post.title?.trim() || "Untitled Instagram Post"}
                </h1>
              </div>
            </div>

            <div className="flex flex-col items-start sm:items-end gap-1.5 shrink-0">
              <BaselineDeltaBadge
                deltaPct={latestMetrics.baselineDeltaPct}
                sampleCount={latestMetrics.baselineSampleCount}
                tier={latestMetrics.performanceTier}
              />
              <span className="text-xs text-muted-foreground font-mono">
                Published: {formatIstTimestamp(post.publishedAt)}
              </span>
              <span className="text-xs text-muted-foreground font-mono">
                Last snapshot: {formatIstTimestamp(latestMetrics.capturedAt)}
              </span>
            </div>
          </div>

          {latestMetrics.errorMessage && (
            <div className="rounded-md border border-amber-300 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              Latest snapshot note: {latestMetrics.errorMessage}
            </div>
          )}
        </CardHeader>
      </Card>

      {/* Metric Breakdown Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {metricCards.map((m) => (
          <Card key={m.label} size="sm">
            <CardHeader className="pb-1">
              <CardDescription className="text-xs">{m.label}</CardDescription>
              <CardTitle className="text-xl font-semibold font-mono tabular-nums">
                {m.value}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-[11px] text-muted-foreground">
              {m.caption}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Snapshot Trend Timeline */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Snapshot Trend Timeline</CardTitle>
              <CardDescription>
                Historical media snapshots retained indefinitely in Creator OS (IST).
              </CardDescription>
            </div>
            <MetricSourceLabel source={latestMetrics.totalInteractionsSource} />
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {snapshotTimeline.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No historical snapshots recorded for this post yet.
            </div>
          ) : (
            <>
              <SnapshotProgressionChart snapshots={snapshotTimeline} />

              {/* Mobile stacked cards */}
              <div className="flex flex-col gap-2.5 md:hidden">
                {snapshotTimeline.map((snap) => (
                  <div
                    key={snap.id}
                    className="rounded-lg border bg-muted/20 p-3 flex flex-col gap-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-medium text-foreground">
                        {formatIstTimestamp(snap.capturedAt)}
                      </span>
                      <SnapshotStatusBadge status={snap.status} />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <div className="text-muted-foreground">Views</div>
                        <div className="font-mono font-semibold tabular-nums">
                          {formatNullableInteger(snap.views)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Reach</div>
                        <div className="font-mono font-semibold tabular-nums">
                          {formatNullableInteger(snap.reach)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Engagement Rate</div>
                        <div className="font-mono font-semibold tabular-nums">
                          {formatNullablePercent(snap.engagementRateByReach, { decimals: 2 })}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Likes</div>
                        <div className="font-mono tabular-nums">
                          {formatNullableInteger(snap.likes)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Comments</div>
                        <div className="font-mono tabular-nums">
                          {formatNullableInteger(snap.comments)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Shares / Saves</div>
                        <div className="font-mono tabular-nums">
                          {formatNullableInteger(snap.shares)} / {formatNullableInteger(snap.saves)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Captured At (IST)</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Views</TableHead>
                      <TableHead className="text-right">Reach</TableHead>
                      <TableHead className="text-right">Likes</TableHead>
                      <TableHead className="text-right">Comments</TableHead>
                      <TableHead className="text-right">Shares</TableHead>
                      <TableHead className="text-right">Saves</TableHead>
                      <TableHead className="text-right">Engagement Rate</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {snapshotTimeline.map((snap) => (
                      <TableRow key={snap.id}>
                        <TableCell className="font-mono text-xs">
                          {formatIstTimestamp(snap.capturedAt)}
                        </TableCell>
                        <TableCell>
                          <SnapshotStatusBadge status={snap.status} />
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullableInteger(snap.views)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullableInteger(snap.reach)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullableInteger(snap.likes)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullableInteger(snap.comments)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullableInteger(snap.shares)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullableInteger(snap.saves)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullablePercent(snap.engagementRateByReach, { decimals: 2 })}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Linked Studio Project Context */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Linked Studio Project Context</CardTitle>
              <CardDescription>
                Original brief, planned IST slot, script beats, and preserved audience demand evidence.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setReconcileOpen(true)}
            >
              {linkedMasterContent ? "Change / Unlink Script" : "Link Studio Script"}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {!linkedMasterContent ? (
            <div className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
              {post.isStandalone
                ? "Marked as a Spontaneous Post with no linked Studio Script."
                : "This Instagram post is not yet linked to a Studio Script. Click Link Studio Script to connect them."}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 p-3.5">
                <div className="flex flex-col gap-1 min-w-0">
                  <Link
                    href={`/studio/${linkedMasterContent.id}`}
                    className="text-base font-semibold underline underline-offset-2 hover:text-muted-foreground break-words"
                  >
                    {linkedMasterContent.title}
                  </Link>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge variant="outline">
                      {linkedMasterContent.format in PLANNER_FORMAT_LABELS
                        ? PLANNER_FORMAT_LABELS[
                            linkedMasterContent.format as PlannerContentFormat
                          ]
                        : linkedMasterContent.format}
                    </Badge>
                    <Badge variant="secondary">
                      {linkedMasterContent.status in PIPELINE_STATUS_LABELS
                        ? PIPELINE_STATUS_LABELS[
                            linkedMasterContent.status as ContentPipelineStatus
                          ]
                        : linkedMasterContent.status}
                    </Badge>
                    {linkedMasterContent.contentPillar && (
                      <Badge variant="outline">
                        Main Topic: {linkedMasterContent.contentPillar}
                      </Badge>
                    )}
                    <Badge variant="outline">
                      {linkedMasterContent.sourceKind === "recommendation"
                        ? "From Audience Recommendation"
                        : "Manual Topic"}
                    </Badge>
                  </div>
                </div>
                <Link href={`/studio/${linkedMasterContent.id}`}>
                  <Button type="button" size="sm" variant="outline">
                    Open in Studio →
                  </Button>
                </Link>
              </div>

              {/* Planned vs Published Comparison */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border p-3">
                  <div className="text-muted-foreground">Planned Slot (IST)</div>
                  <div className="mt-1 font-mono font-medium text-foreground">
                    {formatIstTimestamp(linkedMasterContent.plannedFor)}
                  </div>
                </div>
                <div className="rounded-lg border p-3">
                  <div className="text-muted-foreground">Actual Instagram Published (IST)</div>
                  <div className="mt-1 font-mono font-medium text-foreground">
                    {formatIstTimestamp(post.publishedAt)}
                  </div>
                </div>
              </div>

              {/* Hook & Primary CTA */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-lg border p-3 flex flex-col gap-1">
                  <div className="text-xs font-medium text-muted-foreground">
                    Hook (Beat 1)
                  </div>
                  <p className="text-sm text-foreground whitespace-pre-wrap">
                    {linkedMasterContent.hook ?? "—"}
                  </p>
                </div>
                <div className="rounded-lg border p-3 flex flex-col gap-1">
                  <div className="text-xs font-medium text-muted-foreground">
                    Primary CTA &amp; Draft Caption
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    {linkedMasterContent.primaryCta ?? "—"}
                  </p>
                  {linkedMasterContent.caption && (
                    <p className="text-xs text-muted-foreground line-clamp-3 whitespace-pre-wrap mt-1">
                      {linkedMasterContent.caption}
                    </p>
                  )}
                </div>
              </div>

              {/* Collapsible 6-section Script */}
              {linkedMasterContent.sections.length > 0 && (
                <div className="rounded-lg border">
                  <button
                    type="button"
                    onClick={() => setScriptExpanded((prev) => !prev)}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium hover:bg-muted/40"
                  >
                    <span>
                      Preserved 6-Section Script ({linkedMasterContent.sections.length} beats)
                    </span>
                    {scriptExpanded ? (
                      <ChevronUp className="size-4" />
                    ) : (
                      <ChevronDown className="size-4" />
                    )}
                  </button>
                  {scriptExpanded && (
                    <div className="border-t p-3.5 flex flex-col gap-3">
                      {linkedMasterContent.sections.map((sec) => (
                        <div key={sec.key} className="rounded-md bg-muted/30 p-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2 font-medium text-foreground mb-1">
                            <span>{SCRIPT_SECTION_LABELS[sec.key] ?? sec.key}</span>
                            <span className="font-mono text-muted-foreground">
                              {sec.startSec}s–{sec.endSec}s
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap text-foreground/90">{sec.text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Idea & Experiment Outcome */}
              {outcome && (
                <div className="rounded-lg border bg-background p-3.5 flex flex-col gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <h3 className="text-sm font-semibold text-foreground">
                        Idea &amp; Experiment Outcome
                      </h3>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {outcome.headline}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 shrink-0">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${getOutcomeVerdictBadgeClass("improved")}`}
                      >
                        {outcome.improvedCount} Improved
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${getOutcomeVerdictBadgeClass("declined")}`}
                      >
                        {outcome.declinedCount} Declined
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${getOutcomeVerdictBadgeClass("similar")}`}
                      >
                        {outcome.similarCount} Similar
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${getOutcomeVerdictBadgeClass("inconclusive")}`}
                      >
                        {outcome.inconclusiveCount} Inconclusive
                      </Badge>
                    </div>
                  </div>

                  {outcome.experimentReview && (
                    <div className="rounded-md border border-amber-300/70 bg-amber-50/50 p-3 text-xs flex flex-col gap-1.5 dark:border-amber-800 dark:bg-amber-950/25">
                      <div className="font-medium text-foreground">
                        Original Experiment Hypothesis
                      </div>
                      <p className="text-foreground leading-relaxed">
                        <span className="font-medium text-muted-foreground">Test / Change:</span>{" "}
                        {outcome.experimentReview.whatToChangeOrTest}
                      </p>
                      <p className="text-foreground leading-relaxed">
                        <span className="font-medium text-muted-foreground">What to observe:</span>{" "}
                        {outcome.experimentReview.whatToObserve}
                      </p>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        {outcome.experimentReview.disclaimer}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-col divide-y rounded-md border overflow-hidden">
                    {outcome.metrics.map((metric) => {
                      const displayLabel =
                        metric.key === "enquiries" ? "Enquiries Linked" : metric.label;
                      return (
                        <div
                          key={metric.key}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2 px-3 py-2.5 text-xs items-center"
                        >
                          <div className="sm:col-span-3 font-medium text-foreground">
                            {displayLabel}
                          </div>
                          <div className="sm:col-span-5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="font-mono font-semibold tabular-nums text-foreground">
                              {metric.actualDisplay}
                            </span>
                            <span className="text-muted-foreground">vs</span>
                            <span className="font-mono tabular-nums text-muted-foreground">
                              {metric.baselineDisplay}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              ({metric.baselineSourceLabel})
                            </span>
                          </div>
                          <div className="sm:col-span-4 flex flex-wrap sm:justify-end items-center gap-1.5">
                            {metric.deltaDisplay && (
                              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                {metric.deltaDisplay}
                              </span>
                            )}
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${getOutcomeVerdictBadgeClass(metric.verdict)}`}
                            >
                              {getOutcomeVerdictLabel(metric.verdict)}
                            </Badge>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {outcome.causationNote}
                  </p>
                </div>
              )}

              {/* Preserved Audience Demand Evidence */}
              {linkedMasterContent.sourceContext && (
                <div className="rounded-lg border bg-muted/30 p-3.5 flex flex-col gap-2.5 text-xs">
                  <div className="font-medium text-foreground">
                    Preserved Audience Demand Evidence ({linkedMasterContent.sourceContext.topic})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {linkedMasterContent.sourceContext.evidence.map((ev) => (
                      <Badge key={ev.demandLabel} variant="secondary">
                        {ev.demandLabel} ({ev.supportingCommentCount} comments · {ev.uniqueAudienceCount} people)
                      </Badge>
                    ))}
                    {linkedMasterContent.sourceContext.sourceDemandKeys.map((k) => (
                      <Badge key={k} variant="outline">
                        {formatDemandSlugLabel(k)}
                      </Badge>
                    ))}
                  </div>
                  {linkedMasterContent.sourceContext.evidence.some(
                    (ev) => ev.representativeComments.length > 0
                  ) && (
                    <div className="flex flex-col gap-1.5 pt-1">
                      {linkedMasterContent.sourceContext.evidence
                        .flatMap((ev) => ev.representativeComments)
                        .slice(0, 4)
                        .map((c, idx) => (
                          <div
                            key={c.interactionId ?? `${idx}-${c.text.slice(0, 12)}`}
                            className="rounded border bg-background px-2.5 py-1.5"
                          >
                            <span className="font-medium">
                              @{c.authorUsername ?? "unknown"}:
                            </span>{" "}
                            <span className="text-muted-foreground">{c.text}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Analyzed Audience Reactions & Attributed Leads */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Analyzed Audience Reactions ({topComments.length})</CardTitle>
            <CardDescription>
              Top analyzed comments on this post ordered by likes and recency.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {topComments.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No analyzed comments recorded for this post yet.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5 max-h-96 overflow-y-auto pr-1">
                {topComments.map((c) => (
                  <div
                    key={c.interactionId}
                    className="rounded-lg border p-3 text-xs flex flex-col gap-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        @{c.authorUsername ?? "unknown"}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline">
                          {formatPrimaryCategoryLabel(c.primaryCategory)}
                        </Badge>
                        {c.sentiment && (
                          <Badge variant="secondary">{c.sentiment}</Badge>
                        )}
                        {c.businessSignal && (
                          <Badge
                            variant="outline"
                            className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          >
                            Business Signal
                          </Badge>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-foreground break-words">{c.text}</p>
                    <div className="text-[11px] text-muted-foreground font-mono">
                      Likes: {c.likeCount} · {formatIstTimestamp(c.publishedAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Attributed Enquiries ({attributedLeads.length})</CardTitle>
            <CardDescription>
              Comment-originated enquiries — not verified revenue attribution.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {attributedLeads.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No comment-originated enquiries attributed to this post yet.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {attributedLeads.map((lead) => (
                  <div
                    key={lead.id}
                    className="rounded-lg border p-3 text-xs flex flex-col gap-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-sm text-foreground">
                        {lead.authorDisplayName ||
                          (lead.authorUsername ? `@${lead.authorUsername}` : "Unknown")}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {lead.intent && (
                          <Badge variant="secondary">
                            {formatLeadIntentLabel(lead.intent)}
                          </Badge>
                        )}
                        <Badge variant="outline">
                          {formatLeadStageLabel(lead.stage)} · {formatLeadStatusLabel(lead.status)}
                        </Badge>
                        <Badge variant="outline" className="font-mono">
                          Score {lead.score}
                        </Badge>
                      </div>
                    </div>
                    <div className="text-[11px] text-muted-foreground font-mono">
                      {formatIstTimestamp(lead.createdAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <ReconcileContentDialog
        open={reconcileOpen}
        onOpenChange={setReconcileOpen}
        contentId={post.id}
      />
    </div>
  );
}
