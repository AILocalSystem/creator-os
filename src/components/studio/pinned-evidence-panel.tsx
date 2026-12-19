"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Database,
  FlaskConical,
  Info,
  Lock,
  MessageSquareQuote,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  EDITORIAL_FORMAT_LABELS,
  type EditorialFormat,
} from "@/lib/intelligence/classification-constants";
import type {
  RecommendationConfidenceLevel,
  SourceRecommendationContext,
} from "@/lib/studio/schema";
import type { StudioSourceKind } from "@/lib/studio/constants";

const CONFIDENCE_LABELS: Record<RecommendationConfidenceLevel, string> = {
  strong: "Strong Evidence",
  moderate: "Moderate Evidence",
  limited: "Limited Performance History",
};

function formatCommentAuthor(username: string | null | undefined): string {
  const cleaned = username?.trim().replace(/^@+/, "");
  return cleaned ? `@${cleaned}` : "unknown";
}

function formatVideoStyleLabel(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (Object.prototype.hasOwnProperty.call(EDITORIAL_FORMAT_LABELS, trimmed)) {
    return EDITORIAL_FORMAT_LABELS[trimmed as EditorialFormat];
  }
  return trimmed.replaceAll("_", " ");
}

function formatWholeNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return Math.round(value).toLocaleString("en-US");
}

function formatPercent(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toFixed(decimals)}%`;
}

export function PinnedEvidencePanel({
  sourceKind,
  sourceContext,
  compact = false,
}: {
  sourceKind: StudioSourceKind;
  sourceContext: SourceRecommendationContext | null;
  compact?: boolean;
}) {
  const isAnalyticsContext = sourceKind === "manual" && Boolean(sourceContext);

  if (!sourceContext) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Audience Evidence</CardTitle>
          <CardDescription>
            Manual topic — no audience demand linked
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>
            This draft was created from a manual topic rather than an analyzed audience demand cluster.
          </p>
          <div>
            <Link href="/opportunities">
              <Button size="sm" variant="outline">
                <Sparkles />
                Browse Next Content Ideas
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const perf = sourceContext.performanceEvidence ?? null;
  const biz = sourceContext.businessEvidence ?? null;
  const experiment = sourceContext.experiment ?? null;
  const confidenceLevel = sourceContext.confidenceLevel ?? null;
  const videoStyleLabel = formatVideoStyleLabel(sourceContext.suggestedVideoStyle);
  const showPhase7DSections = Boolean(perf || biz || experiment || sourceContext.limitationsNote);

  return (
    <Card className="min-w-0">
      <CardHeader className="gap-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            {isAnalyticsContext ? (
              <FlaskConical className="size-4 text-muted-foreground shrink-0" />
            ) : (
              <MessageSquareQuote className="size-4 text-muted-foreground shrink-0" />
            )}
            {isAnalyticsContext
              ? "Saved Experiment & Baseline Context"
              : "Pinned Audience Evidence"}
          </CardTitle>
          <Badge variant="outline" className="text-muted-foreground">
            <Lock />
            {isAnalyticsContext ? "Saved Baseline" : "Saved Evidence"}
          </Badge>
        </div>
        <CardDescription>
          {isAnalyticsContext
            ? "Captured from Analytics at draft creation — never overwritten by script edits."
            : "Captured from Next Content Ideas at draft creation — never overwritten by script edits."}
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 min-w-0">
        <div className="flex flex-wrap gap-2 text-xs">
          {sourceContext.mainTopic && (
            <Badge
              variant="secondary"
              className="whitespace-normal text-left h-auto py-0.5 max-w-full break-words"
            >
              Main Topic: {sourceContext.mainTopic}
            </Badge>
          )}
          {confidenceLevel && (
            <Badge
              variant="outline"
              className={
                confidenceLevel === "strong"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 whitespace-normal text-left h-auto py-0.5"
                  : confidenceLevel === "limited"
                    ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 whitespace-normal text-left h-auto py-0.5"
                    : "whitespace-normal text-left h-auto py-0.5"
              }
            >
              {CONFIDENCE_LABELS[confidenceLevel]}
            </Badge>
          )}
          {sourceContext.demandStrength !== null &&
            sourceContext.demandStrength !== undefined && (
              <Badge variant="outline">
                demand strength {sourceContext.demandStrength}
              </Badge>
            )}
          {sourceContext.businessRelevance !== null &&
            sourceContext.businessRelevance !== undefined && (
              <Badge variant="outline">
                business relevance {sourceContext.businessRelevance}
              </Badge>
            )}
          {sourceContext.sourceDemandKeys.length > 0 && (
            <Badge variant="secondary">
              {sourceContext.sourceDemandKeys.length} demand signal
              {sourceContext.sourceDemandKeys.length === 1 ? "" : "s"}
            </Badge>
          )}
        </div>

        {sourceContext.whyRelevant && (
          <div className="text-sm leading-relaxed break-words">
            <span className="font-medium text-foreground">Why this is relevant: </span>
            <span className="text-foreground/90">{sourceContext.whyRelevant}</span>
          </div>
        )}

        {showPhase7DSections && (
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Database className="size-3.5 shrink-0" />
            <span>Observed Evidence — Captured Snapshot</span>
          </div>
        )}

        {sourceContext.evidenceBasis && (
          <div className="rounded-md bg-muted p-3 text-sm min-w-0 break-words">
            <div className="text-xs font-medium text-muted-foreground mb-1">
              {isAnalyticsContext ? "Analytics origin" : "What the audience evidence shows"}
            </div>
            <p className="leading-relaxed">{sourceContext.evidenceBasis}</p>
          </div>
        )}

        {sourceContext.whyAudienceWantsIt && (
          <div className="text-sm min-w-0 break-words">
            <div className="text-xs font-medium text-muted-foreground mb-0.5">
              Why the audience wants it
            </div>
            <p className="leading-relaxed">{sourceContext.whyAudienceWantsIt}</p>
          </div>
        )}

        {sourceContext.underlyingProblem && (
          <div className="text-sm min-w-0 break-words">
            <div className="text-xs font-medium text-muted-foreground mb-0.5">
              Underlying problem
            </div>
            <p className="leading-relaxed">{sourceContext.underlyingProblem}</p>
          </div>
        )}

        {perf && (
          <div className="flex flex-col gap-2 rounded-md border bg-muted/20 p-3 text-xs min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                Past Content Performance Evidence
              </span>
              {perf.matchedMainTopic && (
                <Badge
                  variant="secondary"
                  className="whitespace-normal text-left h-auto py-0.5 max-w-full break-words"
                >
                  {perf.matchedMainTopic}
                </Badge>
              )}
            </div>

            {perf.availability === "limited" ||
            perf.matchedPostCount === 0 ||
            sourceContext.confidenceLevel === "limited" ? (
              <div className="flex flex-col gap-2">
                <div className="rounded border border-amber-200 bg-amber-50/60 px-2.5 py-2 text-amber-950 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-200 leading-relaxed break-words">
                  <span className="font-medium">
                    {isAnalyticsContext
                      ? "Baseline snapshot: "
                      : "Limited past performance history: "}
                  </span>
                  {perf.summaryText}
                </div>
                {isAnalyticsContext &&
                  (perf.medianViews !== null ||
                    perf.usualMedianViews !== null ||
                    perf.medianSaveRateByReach !== null) && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded bg-background border p-2 min-w-0">
                        <div className="text-[11px] text-muted-foreground">
                          Baseline Views
                        </div>
                        <div className="font-mono text-sm font-semibold tabular-nums">
                          {formatWholeNumber(perf.medianViews ?? perf.usualMedianViews)}
                        </div>
                      </div>
                      <div className="rounded bg-background border p-2 min-w-0">
                        <div className="text-[11px] text-muted-foreground">
                          Baseline Save Rate
                        </div>
                        <div className="font-mono text-sm font-semibold tabular-nums">
                          {formatPercent(
                            perf.medianSaveRateByReach ?? perf.usualMedianSaveRateByReach,
                            2
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                {perf.supportingPosts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {perf.supportingPosts.map((sp) => (
                      <Link
                        key={sp.id}
                        href={`/analytics/${sp.id}`}
                        className="inline-flex max-w-full items-center gap-1 rounded border bg-background px-2 py-0.5 text-[11px] hover:bg-muted transition-colors whitespace-normal text-left break-words"
                      >
                        <span className="font-medium break-words">
                          {sp.snippet || "View post"}
                        </span>
                        <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                <p className="leading-relaxed text-foreground break-words">
                  {perf.summaryText}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded bg-background border p-2 min-w-0">
                    <div className="text-[11px] text-muted-foreground">Median Views</div>
                    <div className="font-mono text-sm font-semibold tabular-nums">
                      {formatWholeNumber(perf.medianViews)}
                    </div>
                  </div>
                  <div className="rounded bg-background border p-2 min-w-0">
                    <div className="text-[11px] text-muted-foreground">Median Save Rate</div>
                    <div className="font-mono text-sm font-semibold tabular-nums">
                      {formatPercent(perf.medianSaveRateByReach, 2)}
                    </div>
                  </div>
                  <div className="rounded bg-background border p-2 min-w-0">
                    <div className="text-[11px] text-muted-foreground">Median Engagement Rate</div>
                    <div className="font-mono text-sm font-semibold tabular-nums">
                      {formatPercent(perf.medianEngagementRateByReach, 1)}
                    </div>
                  </div>
                  <div className="rounded bg-background border p-2 min-w-0">
                    <div className="text-[11px] text-muted-foreground">Matched Posts</div>
                    <div className="font-mono text-sm font-semibold tabular-nums">
                      {perf.matchedPostCount}
                    </div>
                  </div>
                </div>
                {perf.outlierWarning && (
                  <div className="flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50/60 px-2 py-1.5 text-amber-950 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-200">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                    <span className="leading-relaxed break-words">{perf.outlierWarning}</span>
                  </div>
                )}
                {perf.supportingPosts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {perf.supportingPosts.map((sp) => (
                      <Link
                        key={sp.id}
                        href={`/analytics/${sp.id}`}
                        className="inline-flex max-w-full items-center gap-1 rounded border bg-background px-2 py-0.5 text-[11px] hover:bg-muted transition-colors whitespace-normal text-left break-words"
                      >
                        <span className="font-medium break-words">
                          {sp.snippet || "View post"}
                        </span>
                        <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                      </Link>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {biz && (
          <div className="flex flex-col gap-2 rounded-md border bg-muted/20 p-3 text-xs min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                Business Enquiry Evidence
              </span>
              {biz.demandBusinessRelevance > 0 && (
                <Badge variant="outline" className="font-mono text-[11px]">
                  Relevance {biz.demandBusinessRelevance}
                </Badge>
              )}
            </div>
            <p className="leading-relaxed text-foreground break-words">
              {biz.summaryText}
            </p>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <Badge variant="secondary" className="font-normal">
                {biz.matchedTopicEnquiries} matching enquir
                {biz.matchedTopicEnquiries === 1 ? "y" : "ies"}
              </Badge>
              <Badge variant="secondary" className="font-normal">
                {biz.matchedTopicHighIntentEnquiries} high-intent
              </Badge>
              <Badge variant="outline" className="font-normal text-muted-foreground">
                Separate from likes &amp; views
              </Badge>
            </div>
          </div>
        )}

        {(sourceContext.suggestedAngle ||
          sourceContext.suggestedHook ||
          videoStyleLabel ||
          experiment) && (
          <div className="flex flex-col gap-2.5 rounded-md border-l-2 border-indigo-600 bg-indigo-50/40 p-3 text-sm dark:border-indigo-400 dark:bg-indigo-950/20 min-w-0">
            <div className="text-xs font-medium text-indigo-900 dark:text-indigo-200">
              {isAnalyticsContext
                ? "Experiment Hypothesis & Baseline Direction"
                : "Creator OS suggests — angle & hook (creative, not an audience quote)"}
            </div>
            {sourceContext.suggestedAngle && (
              <div className="min-w-0 break-words">
                <span className="text-xs text-muted-foreground block">
                  {isAnalyticsContext ? "What to create" : "Angle"}
                </span>
                <p>{sourceContext.suggestedAngle}</p>
              </div>
            )}
            {sourceContext.suggestedHook && (
              <div className="min-w-0 break-words">
                <span className="text-xs text-muted-foreground block">Suggested hook</span>
                <p className="italic">&ldquo;{sourceContext.suggestedHook}&rdquo;</p>
              </div>
            )}
            {videoStyleLabel && (
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground block">
                  Suggested video style
                </span>
                <Badge
                  variant="outline"
                  className="bg-background whitespace-normal text-left h-auto py-0.5 w-fit"
                >
                  {videoStyleLabel}
                </Badge>
              </div>
            )}
            {experiment && (
              <div className="mt-1 rounded-md border border-indigo-200/80 bg-background/80 p-2.5 flex flex-col gap-1.5 text-xs dark:border-indigo-900/70 min-w-0">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <FlaskConical className="size-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span>Suggested Creative Experiment</span>
                </div>
                <div className="leading-relaxed break-words">
                  <span className="font-medium text-muted-foreground">
                    Test / Change:{" "}
                  </span>
                  <span>{experiment.whatToChangeOrTest}</span>
                </div>
                <div className="leading-relaxed break-words">
                  <span className="font-medium text-muted-foreground">
                    What to observe:{" "}
                  </span>
                  <span>{experiment.whatToObserve}</span>
                </div>
                {experiment.supportingPostIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {experiment.supportingPostIds.map((postId, idx) => (
                      <Link
                        key={postId}
                        href={`/analytics/${postId}`}
                        className="inline-flex items-center gap-1 rounded border bg-muted/40 px-2 py-0.5 text-[11px] hover:bg-muted transition-colors"
                      >
                        Ref post {idx + 1}
                        <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                      </Link>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {experiment.disclaimer}
                </p>
              </div>
            )}
          </div>
        )}

        {sourceContext.evidence.length > 0 && (
          <div className="flex flex-col gap-2 min-w-0">
            <div className="text-xs font-medium text-muted-foreground">
              Verbatim audience comments ({sourceContext.evidence.length} demand
              {sourceContext.evidence.length === 1 ? "" : "s"})
            </div>
            <div
              className={
                compact
                  ? "flex flex-col gap-2 max-h-64 overflow-y-auto pr-1"
                  : "flex flex-col gap-2 max-h-96 overflow-y-auto pr-1"
              }
            >
              {sourceContext.evidence.map((ev, evIdx) => (
                <div key={`${ev.demandLabel}-${evIdx}`} className="rounded-md border p-2.5 text-sm flex flex-col gap-1.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground break-words">{ev.demandLabel}</span>
                    <span>
                      {ev.supportingCommentCount} comments · {ev.uniqueAudienceCount} unique people
                    </span>
                  </div>
                  {ev.representativeComments.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      No sample comments attached.
                    </span>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {ev.representativeComments.map((comment, idx) => (
                        <div
                          key={comment.interactionId ?? `${ev.demandLabel}-${idx}`}
                          className="flex flex-wrap sm:flex-nowrap items-start gap-2 text-xs min-w-0"
                        >
                          <Badge variant="outline" className="shrink-0">
                            {formatCommentAuthor(comment.authorUsername)}
                          </Badge>
                          <span className="leading-relaxed text-foreground break-words min-w-0">
                            {comment.text}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {sourceContext.limitationsNote && (
          <div className="flex items-start gap-2 border-t pt-3 text-xs text-muted-foreground min-w-0">
            <Info className="size-3.5 shrink-0 mt-0.5" />
            <p className="leading-relaxed break-words">{sourceContext.limitationsNote}</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
