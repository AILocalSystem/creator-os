"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Info,
  Lightbulb,
  ShieldCheck,
  Sparkles,
  TrendingUp,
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
  formatIstShortDate,
  formatNullableInteger,
  formatNullablePercent,
  formatWatchTimeMs,
} from "@/components/analytics/analytics-badges";
import type {
  ContentPatternDiscoveryResult,
  ExperimentStudioPrefill,
  PatternDimensionKey,
  PatternDimensionSummary,
  PatternEvidenceStrength,
  PatternGroup,
  PatternInsightCategory,
  PatternInsightNote,
  PatternSupportingPost,
  PracticalExperimentSuggestion,
} from "@/lib/intelligence/pattern-discovery";

const DIMENSION_ORDER: PatternDimensionKey[] = [
  "topic",
  "openingStyle",
  "viewerAction",
  "videoStyle",
  "spokenLanguage",
  "contentLength",
];

const INSIGHT_CATEGORY_LABELS: Record<PatternInsightCategory, string> = {
  views_reach: "Views & Reach",
  save_rate: "Save Rate",
  engagement_rate: "Engagement",
  enquiries: "Enquiries",
  opportunity: "Opportunity",
  underperforming: "Below Usual",
  outlier_warning: "Single-Post Skew",
  data_gap: "Missing Context",
};

function formatPostCount(count: number, isAllReels: boolean): string {
  if (isAllReels) {
    return `${count} ${count === 1 ? "Reel" : "Reels"}`;
  }
  return `${count} ${count === 1 ? "post" : "posts"}`;
}

function formatSignedPctVsUsual(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}% vs usual`;
}

function formatSignedPpVsUsual(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  return `${value > 0 ? "+" : ""}${value.toFixed(2)} pts vs usual`;
}

function formatDeltaBadgeClass(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "text-muted-foreground";
  }
  if (value > 0) {
    return "text-emerald-700 dark:text-emerald-300";
  }
  if (value < 0) {
    return "text-amber-800 dark:text-amber-300";
  }
  return "text-muted-foreground";
}

function buildExperimentStudioHref(
  prefill: ExperimentStudioPrefill,
  experimentId?: string
): string {
  const params = new URLSearchParams();
  if (prefill.topic.trim()) {
    params.set("topic", prefill.topic.trim().slice(0, 160));
  }
  if (prefill.pillar?.trim()) {
    params.set("pillar", prefill.pillar.trim().slice(0, 80));
  }
  if (prefill.objective.trim()) {
    params.set("objective", prefill.objective.trim().slice(0, 300));
  }
  if (prefill.accountId?.trim()) {
    params.set("accountId", prefill.accountId.trim());
  }
  if (experimentId?.trim()) {
    params.set("experimentId", experimentId.trim());
  }
  const qs = params.toString();
  return qs ? `/studio/new?${qs}` : "/studio/new";
}

function buildEmptyDimensionMessage(dim: PatternDimensionSummary): string {
  if (dim.dimension === "contentLength") {
    return "Content Length isn't available on any of your confirmed posts yet — Instagram doesn't return video length for every post. Patterns stay hidden rather than guessed.";
  }
  return `${dim.label} isn't confirmed on any of your posts yet — confirm it in Organize Past Posts when known. Patterns stay hidden rather than guessed.`;
}

function EvidenceBadge({
  strength,
  label,
}: {
  strength: PatternEvidenceStrength;
  label: string;
}) {
  if (strength === "too_early") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 font-normal text-[11px] max-w-full whitespace-normal text-left h-auto"
      >
        {label}
      </Badge>
    );
  }
  if (strength === "early") {
    return (
      <Badge
        variant="secondary"
        className="font-normal text-[11px] max-w-full whitespace-normal text-left h-auto"
      >
        {label}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="border-foreground/30 bg-background text-foreground font-medium text-[11px] max-w-full whitespace-normal text-left h-auto"
    >
      {label}
    </Badge>
  );
}

function SupportingPostChips({
  posts,
}: {
  posts: PatternSupportingPost[];
}) {
  if (posts.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5 min-w-0">
      {posts.map((post) => (
        <Link
          key={post.id}
          href={`/analytics/${post.id}`}
          className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-accent transition-colors max-w-full min-w-0"
        >
          <span className="truncate max-w-[180px] sm:max-w-[220px] font-medium">
            {post.snippet || "Untitled post"}
          </span>
          {post.views !== null && (
            <span className="text-muted-foreground font-mono shrink-0">
              {formatNullableInteger(post.views)} views
            </span>
          )}
          {post.attributedLeadCount > 0 && (
            <span className="text-muted-foreground font-mono shrink-0">
              · {post.attributedLeadCount} enquir
              {post.attributedLeadCount === 1 ? "y" : "ies"}
            </span>
          )}
          <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
        </Link>
      ))}
    </div>
  );
}

function SupportingPostsDetailList({
  posts,
}: {
  posts: PatternSupportingPost[];
}) {
  if (posts.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5 pt-2 border-t min-w-0">
      {posts.map((post) => (
        <Link
          key={post.id}
          href={`/analytics/${post.id}`}
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 rounded-md border bg-background px-2.5 py-2 text-xs hover:bg-accent/60 transition-colors min-w-0"
        >
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-medium text-foreground line-clamp-1 break-words">
              {post.snippet || "Untitled post"}
            </span>
            <span className="text-[11px] text-muted-foreground font-mono break-words">
              {post.canonicalFormatLabel} · {formatIstShortDate(post.publishedAt)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono text-muted-foreground shrink-0">
            <span>
              Views:{" "}
              <strong className="text-foreground">
                {formatNullableInteger(post.views)}
              </strong>
            </span>
            <span>
              Save:{" "}
              <strong className="text-foreground">
                {formatNullablePercent(post.saveRateByReach, { decimals: 2 })}
              </strong>
            </span>
            <span>
              Enq:{" "}
              <strong className="text-foreground">
                {post.attributedLeadCount}
              </strong>
            </span>
            <ArrowUpRight className="size-3 text-muted-foreground" />
          </div>
        </Link>
      ))}
    </div>
  );
}

function InsightNoteCard({
  note,
  variant,
}: {
  note: PatternInsightNote;
  variant: "working" | "early" | "improvement";
}) {
  const borderClass =
    variant === "working"
      ? "border-l-2 border-l-emerald-600/70 dark:border-l-emerald-400/70 bg-muted/20"
      : variant === "improvement"
        ? "border-l-2 border-l-amber-500/80 dark:border-l-amber-400/70 bg-muted/20"
        : "border-l-2 border-l-muted-foreground/40 bg-muted/15";

  return (
    <div
      className={`rounded-lg border ${borderClass} p-3 flex flex-col gap-2 min-w-0`}
    >
      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        <Badge
          variant="outline"
          className="text-[11px] font-normal max-w-full whitespace-normal text-left h-auto"
        >
          {INSIGHT_CATEGORY_LABELS[note.category]}
        </Badge>
        <Badge
          variant={variant === "early" ? "outline" : "secondary"}
          className={
            variant === "early"
              ? "border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 font-normal text-[11px] max-w-full whitespace-normal text-left h-auto"
              : "font-normal text-[11px] max-w-full whitespace-normal text-left h-auto"
          }
        >
          {note.evidenceLabel}
        </Badge>
        {note.isSkewedBySinglePost && (
          <Badge
            variant="outline"
            className="border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 font-normal text-[11px] max-w-full whitespace-normal text-left h-auto"
          >
            <AlertTriangle className="size-3 shrink-0" />
            Skewed by 1 post
          </Badge>
        )}
      </div>

      <div className="flex flex-col gap-0.5 min-w-0">
        <h4 className="text-sm font-medium text-foreground break-words">
          {note.headline}
        </h4>
        <p className="text-xs text-muted-foreground leading-relaxed break-words">
          {note.detail}
        </p>
      </div>

      {note.supportingPosts.length > 0 && (
        <div className="flex flex-col gap-1 pt-0.5 min-w-0">
          <span className="text-[11px] text-muted-foreground">
            Supporting posts:
          </span>
          <SupportingPostChips posts={note.supportingPosts} />
        </div>
      )}
    </div>
  );
}

function GroupMetricCell({
  label,
  value,
  deltaText,
  deltaValue,
}: {
  label: string;
  value: string;
  deltaText?: string | null;
  deltaValue?: number | null;
}) {
  return (
    <div className="rounded-md border bg-muted/20 p-2 min-w-0 flex flex-col gap-0.5">
      <span className="text-[11px] text-muted-foreground leading-snug break-words">
        {label}
      </span>
      <span className="text-sm font-semibold font-mono tabular-nums text-foreground break-words">
        {value}
      </span>
      {deltaText && (
        <span
          className={`text-[10px] font-mono tabular-nums leading-tight break-words ${formatDeltaBadgeClass(deltaValue ?? null)}`}
        >
          {deltaText}
        </span>
      )}
    </div>
  );
}

function PatternGroupCard({ group }: { group: PatternGroup }) {
  const [showPosts, setShowPosts] = useState(false);

  const viewsDelta = formatSignedPctVsUsual(group.vsUsual.viewsDeltaPct);
  const reachDelta = formatSignedPctVsUsual(group.vsUsual.reachDeltaPct);
  const erDelta = formatSignedPpVsUsual(group.vsUsual.engagementRateDeltaPp);
  const saveDelta = formatSignedPpVsUsual(group.vsUsual.saveRateDeltaPp);
  const shareDelta = formatSignedPpVsUsual(group.vsUsual.shareRateDeltaPp);

  return (
    <div className="rounded-xl border bg-card p-3.5 flex flex-col gap-3 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 min-w-0">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h4 className="text-sm font-semibold text-foreground break-words">
              {group.label}
            </h4>
            <Badge variant="outline" className="font-mono text-[11px] shrink-0">
              {formatPostCount(group.reelCount, group.isAllReels)}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <EvidenceBadge
            strength={group.evidenceStrength}
            label={group.evidenceLabel}
          />
        </div>
      </div>

      {group.outlierCheck.isSkewedBySinglePost && group.outlierCheck.note && (
        <div
          role="note"
          className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 px-2.5 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 min-w-0"
        >
          <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
          <span className="break-words">{group.outlierCheck.note}</span>
        </div>
      )}

      {/* Non-scored metrics side by side — no single combined score */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 min-w-0">
        <GroupMetricCell
          label="Median Views"
          value={formatNullableInteger(group.metrics.medianViews)}
          deltaText={viewsDelta}
          deltaValue={group.vsUsual.viewsDeltaPct}
        />
        <GroupMetricCell
          label="Median Reach"
          value={formatNullableInteger(group.metrics.medianReach)}
          deltaText={reachDelta}
          deltaValue={group.vsUsual.reachDeltaPct}
        />
        <GroupMetricCell
          label="Median Engagement Rate"
          value={formatNullablePercent(
            group.metrics.medianEngagementRateByReach,
            { decimals: 2 }
          )}
          deltaText={erDelta}
          deltaValue={group.vsUsual.engagementRateDeltaPp}
        />
        <GroupMetricCell
          label="Median Save Rate"
          value={formatNullablePercent(group.metrics.medianSaveRateByReach, {
            decimals: 2,
          })}
          deltaText={saveDelta}
          deltaValue={group.vsUsual.saveRateDeltaPp}
        />
        <GroupMetricCell
          label="Median Share Rate"
          value={formatNullablePercent(group.metrics.medianShareRateByReach, {
            decimals: 2,
          })}
          deltaText={shareDelta}
          deltaValue={group.vsUsual.shareRateDeltaPp}
        />
        <GroupMetricCell
          label="Avg Watch Time"
          value={
            group.metrics.medianAvgWatchTimeMs !== null
              ? formatWatchTimeMs(group.metrics.medianAvgWatchTimeMs)
              : "Unavailable"
          }
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/15 px-2.5 py-2 text-xs min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className="font-medium text-foreground">
            Enquiries Generated:
          </span>
          <span className="font-mono text-muted-foreground">
            Total:{" "}
            <strong className="text-foreground">
              {group.metrics.totalEnquiries}
            </strong>
          </span>
          <span className="font-mono text-muted-foreground">
            Posts w/ enquiries:{" "}
            <strong className="text-foreground">
              {group.metrics.postsWithEnquiries}
            </strong>
          </span>
          <span className="font-mono text-muted-foreground">
            High-intent:{" "}
            <strong className="text-foreground">
              {group.metrics.highIntentEnquiries}
            </strong>
          </span>
        </div>
      </div>

      {group.supportingPosts.length > 0 && (
        <div className="flex flex-col gap-2 min-w-0">
          <button
            type="button"
            aria-expanded={showPosts}
            onClick={() => setShowPosts((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground hover:text-muted-foreground self-start"
          >
            <span>Supporting posts ({group.supportingPosts.length})</span>
            {showPosts ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
          </button>

          {showPosts && (
            <SupportingPostsDetailList posts={group.supportingPosts} />
          )}
        </div>
      )}
    </div>
  );
}

function ExperimentCard({
  experiment,
}: {
  experiment: PracticalExperimentSuggestion;
}) {
  return (
    <div className="rounded-xl border bg-card p-3.5 sm:p-4 flex flex-col gap-3 min-w-0">
      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Badge
            variant="secondary"
            className="text-[11px] max-w-full whitespace-normal text-left h-auto"
          >
            {experiment.badgeLabel}
          </Badge>
          <span className="text-[11px] text-muted-foreground break-words">
            {experiment.disclaimer}
          </span>
        </div>
        <h4 className="text-sm sm:text-base font-semibold text-foreground break-words">
          {experiment.title}
        </h4>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs min-w-0">
        <div className="rounded-lg border bg-muted/20 p-2.5 flex flex-col gap-1 min-w-0">
          <span className="font-medium text-foreground">What to create</span>
          <p className="text-muted-foreground leading-relaxed break-words">
            {experiment.whatToCreate}
          </p>
        </div>
        <div className="rounded-lg border bg-muted/20 p-2.5 flex flex-col gap-1 min-w-0">
          <span className="font-medium text-foreground">Why suggested</span>
          <p className="text-muted-foreground leading-relaxed break-words">
            {experiment.whySuggested}
          </p>
        </div>
        <div className="rounded-lg border border-dashed bg-muted/15 p-2.5 flex flex-col gap-1 min-w-0">
          <span className="font-medium text-foreground">
            What to test / change
          </span>
          <p className="text-muted-foreground leading-relaxed break-words">
            {experiment.whatToChangeOrTest}
          </p>
        </div>
        <div className="rounded-lg border border-dashed bg-muted/15 p-2.5 flex flex-col gap-1 min-w-0">
          <span className="font-medium text-foreground">What to observe</span>
          <p className="text-muted-foreground leading-relaxed break-words">
            {experiment.whatToObserve}
          </p>
        </div>
      </div>

      {experiment.supportingPosts.length > 0 && (
        <div className="flex flex-col gap-1.5 min-w-0">
          <span className="text-[11px] text-muted-foreground">
            Supporting posts:
          </span>
          <SupportingPostChips posts={experiment.supportingPosts} />
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t min-w-0">
        <span className="text-[11px] text-muted-foreground break-words">
          Opens &amp; pre-fills your brief in Studio — won&apos;t run AI or save
          a draft automatically.
        </span>
        <Link
          href={buildExperimentStudioHref(experiment.studioPrefill, experiment.id)}
          className={`${buttonVariants({ size: "sm", variant: "default" })} w-full sm:w-auto justify-center shrink-0`}
        >
          <Sparkles className="size-3.5 shrink-0" />
          <span>Draft This in Studio</span>
        </Link>
      </div>
    </div>
  );
}

export function WhatCanILearnPanel({
  data,
  onNavigateToReadiness,
}: {
  data: ContentPatternDiscoveryResult;
  onNavigateToReadiness?: () => void;
}) {
  const [activeDimension, setActiveDimension] =
    useState<PatternDimensionKey>("topic");
  const [showEarlySignals, setShowEarlySignals] = useState(
    data.whatsWorking.length === 0 && data.earlySignals.length > 0
  );

  const { summary, groups, whatsWorking, earlySignals, whatCouldBeImproved, experiments } =
    data;
  const activeDim = groups[activeDimension];

  return (
    <section
      id="what-can-i-learn"
      aria-labelledby="what-can-i-learn-heading"
      className="scroll-mt-16 flex flex-col gap-4 min-w-0"
    >
      {/* Header & Disclosures */}
      <Card>
        <CardHeader className="gap-3 pb-3">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3 min-w-0">
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <CardTitle id="what-can-i-learn-heading">
                  What Can I Learn?
                </CardTitle>
                <Badge variant="outline">Confirmed Posts Only</Badge>
              </div>
              <CardDescription className="break-words">
                Plain patterns across your confirmed posts — no opaque scores, no
                guesses from unconfirmed AI tags.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 min-w-0">
              <Badge
                variant="secondary"
                className="font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
              >
                <ShieldCheck className="size-3 shrink-0" />
                {summary.verifiedPostCount} confirmed post
                {summary.verifiedPostCount === 1 ? "" : "s"} analyzed
              </Badge>
              {summary.baseline.source !== "none" &&
                summary.baseline.canonicalFormatLabel && (
                  <Badge
                    variant="outline"
                    className="font-mono text-[11px] max-w-full whitespace-normal text-left h-auto"
                  >
                    Baseline: {summary.baseline.canonicalFormatLabel} (
                    {summary.baseline.sampleCount}{" "}
                    {summary.baseline.sampleCount === 1 ? "post" : "posts"})
                  </Badge>
                )}
            </div>
          </div>

          <div className="flex flex-col gap-2 min-w-0">
            {summary.unverifiedPostCount > 0 && (
              <p className="text-xs text-muted-foreground break-words">
                <strong className="font-medium text-foreground">
                  {summary.unverifiedPostCount} unconfirmed post
                  {summary.unverifiedPostCount === 1 ? "" : "s"} excluded
                </strong>{" "}
                from pattern counts until you confirm their topic, opening, or
                viewer action in Organize Past Posts.
              </p>
            )}

            {summary.isMultiAccountScope && summary.scopeLimitationNote && (
              <div
                role="note"
                className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/75 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 min-w-0"
              >
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                <span className="break-words">
                  {summary.scopeLimitationNote}
                </span>
              </div>
            )}

            <div className="flex items-start gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs text-muted-foreground min-w-0">
              <Info className="size-4 shrink-0 mt-0.5" />
              <span className="break-words">{data.causationDisclosure}</span>
            </div>
          </div>
        </CardHeader>

        {summary.verifiedPostCount === 0 && (
          <CardContent className="pt-0">
            <div className="rounded-lg border border-dashed bg-muted/15 p-5 flex flex-col items-start sm:items-center text-left sm:text-center gap-3 min-w-0">
              <div className="flex flex-col gap-1 max-w-lg min-w-0">
                <h3 className="text-sm font-semibold text-foreground">
                  No confirmed posts ready to analyze yet
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed break-words">
                  {summary.unverifiedPostCount > 0
                    ? `${summary.unverifiedPostCount} post${summary.unverifiedPostCount === 1 ? " is" : "s are"} currently excluded because unconfirmed AI suggestions are never treated as verified. Confirm a few posts to unlock patterns and next-video ideas.`
                    : "Sync your posts and confirm their main topic, opening style, and viewer action to see what lines up with higher views, saves, or enquiries."}
                </p>
              </div>
              {onNavigateToReadiness && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onNavigateToReadiness}
                  className="w-full sm:w-auto"
                >
                  Organize Past Posts
                </Button>
              )}
            </div>
          </CardContent>
        )}
      </Card>

      {summary.verifiedPostCount > 0 && (
        <>
          {/* Block 1: What's working? */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <TrendingUp className="size-4 text-muted-foreground shrink-0" />
                <CardTitle>1. What&apos;s working?</CardTitle>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {whatsWorking.length}
                </Badge>
              </div>
              <CardDescription className="break-words">
                Recurring groups with at least 3 confirmed posts compared
                against your usual baseline.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-5 min-w-0">
              {whatsWorking.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 min-w-0">
                  {whatsWorking.map((note) => (
                    <InsightNoteCard
                      key={note.id}
                      note={note}
                      variant="working"
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed bg-muted/15 px-3.5 py-3 text-xs text-muted-foreground break-words">
                  Fewer than 3 confirmed posts exist in any single topic,
                  opening style, or viewer action group yet — patterns will
                  appear here once at least 3 confirmed posts share a group.
                </div>
              )}

              {/* Early observations (< 3 posts) */}
              {earlySignals.length > 0 && (
                <div className="rounded-lg border bg-muted/15 p-3 flex flex-col gap-2.5 min-w-0">
                  <button
                    type="button"
                    aria-expanded={showEarlySignals}
                    onClick={() => setShowEarlySignals((prev) => !prev)}
                    className="flex flex-wrap items-center justify-between gap-2 text-left text-xs font-medium text-foreground hover:text-muted-foreground min-w-0 w-full"
                  >
                    <span className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="break-words">
                        Early observations (&lt; 3 posts — too early to tell)
                      </span>
                      <Badge
                        variant="outline"
                        className="border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 font-normal text-[11px]"
                      >
                        Too early to tell · {earlySignals.length}
                      </Badge>
                    </span>
                    {showEarlySignals ? (
                      <ChevronUp className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                    )}
                  </button>

                  {showEarlySignals && (
                    <div className="grid grid-cols-1 gap-2.5 pt-1 min-w-0">
                      {earlySignals.map((note) => (
                        <InsightNoteCard
                          key={note.id}
                          note={note}
                          variant="early"
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Dimension Pattern Explorer (6 Dimensions) */}
              <div className="flex flex-col gap-3 pt-2 border-t min-w-0">
                <div className="flex flex-col gap-1 min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">
                    Explore by Dimension
                  </h3>
                  <p className="text-xs text-muted-foreground break-words">
                    Inspect median metrics side by side across all 6 verified
                    grouping dimensions — never rolled into one score.
                  </p>
                </div>

                {/* Responsive wrapping pill selector (zero horizontal overflow at 390px) */}
                <div
                  role="tablist"
                  aria-label="Pattern explorer dimensions"
                  className="flex flex-wrap gap-1.5 min-w-0"
                >
                  {DIMENSION_ORDER.map((dimKey) => {
                    const dim = groups[dimKey];
                    const isSelected = activeDimension === dimKey;
                    return (
                      <button
                        key={dimKey}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setActiveDimension(dimKey)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors max-w-full min-w-0 ${
                          isSelected
                            ? "border-foreground bg-foreground text-background font-medium"
                            : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        <span className="break-words text-left">
                          {dim.label}
                        </span>
                        <span
                          className={`font-mono text-[10px] rounded px-1 py-0.5 shrink-0 ${
                            isSelected
                              ? "bg-background/20 text-background"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {dim.groups.length}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div
                  role="tabpanel"
                  aria-label={activeDim.label}
                  className="flex flex-col gap-3 min-w-0"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 rounded-lg border bg-muted/20 px-3 py-2 text-xs min-w-0">
                    <span className="text-muted-foreground break-words">
                      {activeDim.description}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 min-w-0">
                      <Badge
                        variant="secondary"
                        className="font-mono text-[11px]"
                      >
                        {activeDim.classifiedCount}/{activeDim.totalVerifiedPosts}{" "}
                        set
                      </Badge>
                      {activeDim.isOptionalTag && activeDim.unknownCount > 0 && (
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px] text-muted-foreground"
                        >
                          {activeDim.unknownCount} not set
                        </Badge>
                      )}
                    </div>
                  </div>

                  {activeDim.groups.length === 0 ? (
                    <div className="rounded-lg border border-dashed bg-muted/15 p-4 flex flex-col items-start gap-2.5 text-xs text-muted-foreground min-w-0">
                      <p className="break-words leading-relaxed">
                        {buildEmptyDimensionMessage(activeDim)}
                      </p>
                      {onNavigateToReadiness &&
                        activeDim.dimension !== "contentLength" && (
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
                  ) : (
                    <div className="grid grid-cols-1 gap-3 min-w-0">
                      {activeDim.groups.map((group) => (
                        <PatternGroupCard
                          key={`${group.dimension}-${group.key}`}
                          group={group}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Block 2: What could be improved? */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Lightbulb className="size-4 text-muted-foreground shrink-0" />
                <CardTitle>2. What could be improved?</CardTitle>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {whatCouldBeImproved.length}
                </Badge>
              </div>
              <CardDescription className="break-words">
                Honest gaps, single-post dependencies, topics getting attention
                without enquiries, or missing post details.
              </CardDescription>
            </CardHeader>

            <CardContent className="min-w-0">
              {whatCouldBeImproved.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 min-w-0">
                  {whatCouldBeImproved.map((note) => (
                    <InsightNoteCard
                      key={note.id}
                      note={note}
                      variant="improvement"
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed bg-muted/15 px-3.5 py-3 text-xs text-muted-foreground break-words">
                  No major gaps flagged across your confirmed posts right now.
                  Keep confirming new posts and syncing Insights as your sample
                  grows.
                </div>
              )}
            </CardContent>
          </Card>

          {/* Block 3: What should I try next? (7C-3) */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <FlaskConical className="size-4 text-muted-foreground shrink-0" />
                <CardTitle>3. What should I try next?</CardTitle>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {experiments.length}
                </Badge>
              </div>
              <CardDescription className="break-words">
                Practical, testable ideas grounded in your past posts. Clicking{" "}
                <strong className="font-medium text-foreground">
                  Draft This in Studio
                </strong>{" "}
                only pre-fills your brief — it never runs AI or saves a draft
                automatically.
              </CardDescription>
            </CardHeader>

            <CardContent className="min-w-0">
              {experiments.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 min-w-0">
                  {experiments.map((exp) => (
                    <ExperimentCard key={exp.id} experiment={exp} />
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed bg-muted/15 px-3.5 py-3 text-xs text-muted-foreground break-words">
                  Confirm at least 2 posts with synced Insights to unlock
                  practical next-video experiments tailored to your past posts.
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
