"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Database,
  FlaskConical,
  Info,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  dismissRecommendationAction,
  generateRecommendationsAction,
  markRecommendationReviewedAction,
  restoreRecommendationAction,
  saveRecommendationAsDraft,
} from "@/app/opportunities/actions";
import { getAuthorDisplay } from "@/lib/display";
import {
  EDITORIAL_FORMAT_LABELS,
  type EditorialFormat,
} from "@/lib/intelligence/classification-constants";
import type {
  PersistedRecommendationItem,
  RecommendationsResult,
} from "@/lib/recommendations/generate-recommendations";
import type { RecommendationConfidenceLevel } from "@/lib/studio/schema";

type IdeaStatusTab = "active" | "saved" | "dismissed";

export interface AccountSignalReadiness {
  recurringDemandCount: number;
  totalDemandCount: number;
  verifiedPostsCount: number;
  totalPostsCount: number;
  verifiedPostsWithInsightsCount: number;
  attributedEnquiriesCount: number;
  postsWithEnquiriesCount: number;
  highIntentEnquiriesCount: number;
  steadyPatternsCount: number;
}

type GenerationFeedback =
  | {
      type: "success";
      newCount: number;
      duplicateSkippedCount: number;
    }
  | {
      type: "skipped";
      reason: NonNullable<RecommendationsResult["skippedReason"]>;
    }
  | { type: "empty" }
  | { type: "error"; message: string };

type CardPendingAction = "saving" | "reviewing" | "dismissing" | "restoring";

const SKIPPED_REASON_MESSAGE: Record<
  NonNullable<RecommendationsResult["skippedReason"]>,
  string
> = {
  insufficient_demand_signal:
    "Not enough distinct, recurring audience demand yet (need at least 3 topics with 2+ comments each).",
  quota_exceeded:
    "AI usage limit reached — wait a moment and try again.",
  invalid_output:
    "We couldn't generate clean ideas just now — please try again.",
};

const CONFIDENCE_META: Record<
  RecommendationConfidenceLevel,
  { label: string; className: string }
> = {
  strong: {
    label: "Strong Evidence",
    className:
      "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
  },
  moderate: {
    label: "Moderate Evidence",
    className:
      "border-border bg-secondary text-secondary-foreground",
  },
  limited: {
    label: "Limited Performance History",
    className:
      "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
  },
};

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

function ConfidenceBadge({ level }: { level: RecommendationConfidenceLevel }) {
  const meta = CONFIDENCE_META[level] ?? CONFIDENCE_META.limited;
  return (
    <Badge
      variant="outline"
      className={`whitespace-normal text-left h-auto py-0.5 max-w-full ${meta.className}`}
    >
      {meta.label}
    </Badge>
  );
}

export function RecommendationsPanel({
  accountId,
  accountUsername,
  initialRecommendations,
  existingSavedDraftIds = [],
  readiness,
}: {
  accountId: string;
  accountUsername: string;
  initialRecommendations: PersistedRecommendationItem[];
  existingSavedDraftIds?: string[];
  readiness?: AccountSignalReadiness;
}) {
  const [generating, startGenerating] = useTransition();
  const [items, setItems] = useState<PersistedRecommendationItem[]>(
    initialRecommendations
  );
  const [knownExistingDraftIds, setKnownExistingDraftIds] = useState<string[]>(
    existingSavedDraftIds
  );
  const [activeTab, setActiveTab] = useState<IdeaStatusTab>("active");
  const [generationFeedback, setGenerationFeedback] =
    useState<GenerationFeedback | null>(null);
  const [pendingById, setPendingById] = useState<
    Record<string, CardPendingAction | undefined>
  >({});
  const [errorById, setErrorById] = useState<Record<string, string | undefined>>(
    {}
  );
  const [savedNotice, setSavedNotice] = useState<{
    topic: string;
    draftId: string;
  } | null>(null);

  const existingDraftIdSet = useMemo(
    () => new Set(knownExistingDraftIds),
    [knownExistingDraftIds]
  );

  const counts = useMemo(() => {
    let active = 0;
    let saved = 0;
    let dismissed = 0;
    for (const item of items) {
      if (item.status === "active") active += 1;
      else if (item.status === "saved") saved += 1;
      else if (item.status === "dismissed") dismissed += 1;
    }
    return { active, saved, dismissed };
  }, [items]);

  const visibleItems = useMemo(
    () => items.filter((item) => item.status === activeTab),
    [items, activeTab]
  );

  function replaceItem(updated: PersistedRecommendationItem) {
    setItems((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
  }

  function setCardPending(id: string, action: CardPendingAction | undefined) {
    setPendingById((prev) => ({ ...prev, [id]: action }));
  }

  function setCardError(id: string, message: string | undefined) {
    setErrorById((prev) => ({ ...prev, [id]: message }));
  }

  function handleGenerate() {
    setGenerationFeedback(null);
    setSavedNotice(null);
    startGenerating(async () => {
      try {
        const res = await generateRecommendationsAction(accountId);
        if (res.skippedReason) {
          setGenerationFeedback({ type: "skipped", reason: res.skippedReason });
          return;
        }

        const newCount = res.newCount ?? res.recommendations.length;
        const duplicateSkippedCount = res.duplicateSkippedCount ?? 0;

        if (res.recommendations.length > 0) {
          const incomingIds = new Set(res.recommendations.map((r) => r.id));
          setItems((prev) => [
            ...res.recommendations,
            ...prev.filter((item) => !incomingIds.has(item.id)),
          ]);
          setActiveTab("active");
        }

        if (newCount === 0 && duplicateSkippedCount === 0) {
          setGenerationFeedback({ type: "empty" });
        } else {
          setGenerationFeedback({
            type: "success",
            newCount,
            duplicateSkippedCount,
          });
        }
      } catch (error) {
        setGenerationFeedback({
          type: "error",
          message:
            error instanceof Error
              ? error.message
              : "Failed to generate content ideas.",
        });
      }
    });
  }

  function handleSaveToStudio(rec: PersistedRecommendationItem) {
    setCardError(rec.id, undefined);
    setCardPending(rec.id, "saving");

    void saveRecommendationAsDraft({
      accountId: rec.accountId || accountId,
      recommendationId: rec.id,
      topic: rec.topic,
      mainTopic: rec.mainTopic,
      suggestedVideoStyle: rec.suggestedVideoStyle,
      whyRelevant: rec.whyRelevant,
      suggestedHook: rec.suggestedHook,
      suggestedAngle: rec.suggestedAngle,
      underlyingProblem: rec.underlyingProblem,
      whyAudienceWantsIt: rec.whyAudienceWantsIt,
      evidenceBasis: rec.evidenceBasis,
      demandStrength: rec.demandStrength,
      businessRelevance: rec.businessRelevance,
      confidenceLevel: rec.confidenceLevel,
      limitationsNote: rec.limitationsNote,
      sourceDemandKeys: rec.sourceDemandKeys,
      evidence: rec.evidence,
      performanceEvidence: rec.performanceEvidence,
      businessEvidence: rec.businessEvidence,
      experiment: rec.experiment,
    })
      .then((res) => {
        if (!res.ok) {
          setCardError(rec.id, res.error);
          return;
        }
        setKnownExistingDraftIds((prev) =>
          prev.includes(res.id) ? prev : [...prev, res.id]
        );
        setSavedNotice({ topic: rec.topic, draftId: res.id });
        if (res.recommendation) {
          replaceItem(res.recommendation);
        } else {
          replaceItem({
            ...rec,
            status: "saved",
            savedMasterContentId: res.id,
            savedAt: new Date().toISOString(),
            reviewedAt: rec.reviewedAt ?? new Date().toISOString(),
          });
        }
      })
      .catch((error: unknown) => {
        setCardError(
          rec.id,
          error instanceof Error ? error.message : "Failed to save draft."
        );
      })
      .finally(() => {
        setCardPending(rec.id, undefined);
      });
  }

  function handleMarkReviewed(rec: PersistedRecommendationItem) {
    setCardError(rec.id, undefined);
    setCardPending(rec.id, "reviewing");

    void markRecommendationReviewedAction({
      accountId: rec.accountId || accountId,
      recommendationId: rec.id,
    })
      .then((res) => {
        if (!res.ok) {
          setCardError(rec.id, res.error);
          return;
        }
        replaceItem(res.recommendation);
      })
      .catch((error: unknown) => {
        setCardError(
          rec.id,
          error instanceof Error
            ? error.message
            : "Failed to mark idea reviewed."
        );
      })
      .finally(() => {
        setCardPending(rec.id, undefined);
      });
  }

  function handleDismiss(rec: PersistedRecommendationItem) {
    setCardError(rec.id, undefined);
    setCardPending(rec.id, "dismissing");

    void dismissRecommendationAction({
      accountId: rec.accountId || accountId,
      recommendationId: rec.id,
    })
      .then((res) => {
        if (!res.ok) {
          setCardError(rec.id, res.error);
          return;
        }
        replaceItem(res.recommendation);
      })
      .catch((error: unknown) => {
        setCardError(
          rec.id,
          error instanceof Error ? error.message : "Failed to dismiss idea."
        );
      })
      .finally(() => {
        setCardPending(rec.id, undefined);
      });
  }

  function handleRestore(rec: PersistedRecommendationItem) {
    setCardError(rec.id, undefined);
    setCardPending(rec.id, "restoring");

    void restoreRecommendationAction({
      accountId: rec.accountId || accountId,
      recommendationId: rec.id,
    })
      .then((res) => {
        if (!res.ok) {
          setCardError(rec.id, res.error);
          return;
        }
        replaceItem(res.recommendation);
      })
      .catch((error: unknown) => {
        setCardError(
          rec.id,
          error instanceof Error ? error.message : "Failed to restore idea."
        );
      })
      .finally(() => {
        setCardPending(rec.id, undefined);
      });
  }

  const tabs: Array<{ key: IdeaStatusTab; label: string; count: number }> = [
    { key: "active", label: "Active", count: counts.active },
    { key: "saved", label: "Saved to Studio", count: counts.saved },
    { key: "dismissed", label: "Dismissed", count: counts.dismissed },
  ];

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <div className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="flex flex-col gap-1 min-w-0">
            <h2 className="text-sm font-semibold text-foreground break-words">
              @{accountUsername}
            </h2>
            {readiness && (
              <p className="text-xs text-muted-foreground leading-relaxed">
                {readiness.recurringDemandCount} recurring topic
                {readiness.recurringDemandCount === 1 ? "" : "s"} ·{" "}
                {readiness.verifiedPostsWithInsightsCount} verified post
                {readiness.verifiedPostsWithInsightsCount === 1 ? "" : "s"} with
                Insights ({readiness.verifiedPostsCount}/
                {readiness.totalPostsCount} confirmed) ·{" "}
                {readiness.attributedEnquiriesCount} business enquir
                {readiness.attributedEnquiriesCount === 1 ? "y" : "ies"}
              </p>
            )}
          </div>

          <Button
            size="sm"
            variant="default"
            disabled={generating}
            onClick={handleGenerate}
            className="shrink-0"
          >
            <Sparkles />
            {generating ? "Generating…" : "Generate Next Ideas"}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={`Ideas filter for @${accountUsername}`}>
          {tabs.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <Button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                size="sm"
                variant={isActive ? "secondary" : "ghost"}
                onClick={() => setActiveTab(tab.key)}
                className="h-auto py-1 px-2.5 text-xs whitespace-normal"
              >
                {tab.label}
                <Badge
                  variant={isActive ? "default" : "outline"}
                  className="ml-1 font-mono text-[10px] h-4 px-1.5"
                >
                  {tab.count}
                </Badge>
              </Button>
            );
          })}
        </div>
      </div>

      {generationFeedback?.type === "skipped" && (
        <div className="rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <span className="leading-relaxed">
            {SKIPPED_REASON_MESSAGE[generationFeedback.reason]}
          </span>
        </div>
      )}

      {generationFeedback?.type === "success" && (
        <div className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-foreground flex items-start gap-2">
          <Info className="size-4 shrink-0 mt-0.5 text-muted-foreground" />
          <span className="leading-relaxed">
            {generationFeedback.newCount > 0 &&
            generationFeedback.duplicateSkippedCount > 0
              ? `Added ${generationFeedback.newCount} new idea${generationFeedback.newCount === 1 ? "" : "s"}. Skipped ${generationFeedback.duplicateSkippedCount} duplicate${generationFeedback.duplicateSkippedCount === 1 ? "" : "s"} already in your list.`
              : generationFeedback.newCount > 0
                ? `Added ${generationFeedback.newCount} new idea${generationFeedback.newCount === 1 ? "" : "s"} and saved them so they stay available across reloads.`
                : `No new ideas added — ${generationFeedback.duplicateSkippedCount} suggestion${generationFeedback.duplicateSkippedCount === 1 ? " was a duplicate" : "s were duplicates"} of ideas already saved for @${accountUsername}.`}
          </span>
        </div>
      )}

      {generationFeedback?.type === "empty" && (
        <p className="text-sm text-muted-foreground">
          No new ideas came back from this generation run.
        </p>
      )}

      {generationFeedback?.type === "error" && (
        <p className="text-xs text-destructive">
          Could not generate ideas: {generationFeedback.message}
        </p>
      )}

      {savedNotice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="break-words">
            Saved <strong>{savedNotice.topic}</strong> to Content Studio (now under the Saved to Studio tab).
          </span>
          <Link
            href={`/studio/${savedNotice.draftId}`}
            className="font-medium underline underline-offset-4 shrink-0"
          >
            Open in Studio →
          </Link>
        </div>
      )}

      {visibleItems.length === 0 && (
        <Card size="sm" className="bg-muted/15">
          <CardContent className="py-6 text-center text-sm text-muted-foreground flex flex-col items-center gap-3">
            {activeTab === "active" && (
              <>
                <span>
                  No active ideas yet for @{accountUsername}. Click{" "}
                  <span className="font-medium text-foreground">
                    Generate Next Ideas
                  </span>{" "}
                  when you&apos;re ready — ideas are only generated when you ask.
                </span>
                {readiness && readiness.recurringDemandCount < 3 && (
                  <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-medium text-foreground">
                    <Link href="/accounts" className="underline underline-offset-2">
                      Go to Instagram Setup →
                    </Link>
                    <Link href="/today" className="underline underline-offset-2">
                      Analyze Comments in Today →
                    </Link>
                  </div>
                )}
              </>
            )}
            {activeTab === "saved" && (
              <span>No ideas have been saved to Studio yet.</span>
            )}
            {activeTab === "dismissed" && (
              <span>No dismissed ideas for @{accountUsername}.</span>
            )}
          </CardContent>
        </Card>
      )}

      {visibleItems.map((rec) => {
        const pendingAction = pendingById[rec.id];
        const isBusy = Boolean(pendingAction);
        const cardError = errorById[rec.id];
        const hasLinkedExistingDraft = Boolean(
          rec.savedMasterContentId &&
            existingDraftIdSet.has(rec.savedMasterContentId)
        );
        const savedDraftWasRemoved = Boolean(
          rec.status === "saved" &&
            rec.savedMasterContentId &&
            !existingDraftIdSet.has(rec.savedMasterContentId)
        );
        const formattedVideoStyle = formatVideoStyleLabel(rec.suggestedVideoStyle);
        const perf = rec.performanceEvidence;
        const biz = rec.businessEvidence;
        const showPerfStats = Boolean(perf && perf.matchedPostCount > 0);
        const showLimitedPerfBanner =
          !perf ||
          perf.availability === "limited" ||
          perf.matchedPostCount === 0 ||
          rec.confidenceLevel === "limited";

        return (
          <Card key={rec.id} className="min-w-0">
            <CardHeader className="gap-3 min-w-0">
              <div className="flex flex-col gap-2 min-w-0">
                <CardTitle className="text-base sm:text-lg leading-snug break-words">
                  {rec.topic}
                </CardTitle>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {rec.mainTopic && (
                    <Badge
                      variant="secondary"
                      className="whitespace-normal text-left h-auto py-0.5 max-w-full break-words"
                    >
                      Main Topic: {rec.mainTopic}
                    </Badge>
                  )}
                  <ConfidenceBadge level={rec.confidenceLevel} />
                  {rec.reviewedAt && (
                    <Badge
                      variant="outline"
                      className="whitespace-normal text-left h-auto py-0.5"
                    >
                      <Check />
                      Reviewed
                    </Badge>
                  )}
                  {rec.status === "saved" && (
                    <Badge
                      variant="outline"
                      className="border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 whitespace-normal text-left h-auto py-0.5"
                    >
                      Saved to Studio
                    </Badge>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {rec.status === "dismissed" ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => handleRestore(rec)}
                    >
                      <RotateCcw />
                      {pendingAction === "restoring" ? "Restoring…" : "Restore"}
                    </Button>
                    {hasLinkedExistingDraft && rec.savedMasterContentId && (
                      <Link
                        href={`/studio/${rec.savedMasterContentId}`}
                        className={buttonVariants({
                          size: "sm",
                          variant: "secondary",
                        })}
                      >
                        Open in Studio
                        <ArrowUpRight />
                      </Link>
                    )}
                  </>
                ) : (
                  <>
                    {hasLinkedExistingDraft && rec.savedMasterContentId ? (
                      <Link
                        href={`/studio/${rec.savedMasterContentId}`}
                        className={buttonVariants({
                          size: "sm",
                          variant: "default",
                        })}
                      >
                        Open in Studio →
                      </Link>
                    ) : (
                      <Button
                        size="sm"
                        variant="default"
                        disabled={isBusy}
                        onClick={() => handleSaveToStudio(rec)}
                      >
                        {pendingAction === "saving"
                          ? "Saving…"
                          : savedDraftWasRemoved
                            ? "Re-save to Studio"
                            : "Save to Studio"}
                      </Button>
                    )}

                    {!rec.reviewedAt && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => handleMarkReviewed(rec)}
                      >
                        {pendingAction === "reviewing"
                          ? "Updating…"
                          : "Mark Reviewed"}
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={() => handleDismiss(rec)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {pendingAction === "dismissing" ? "Dismissing…" : "Dismiss"}
                    </Button>
                  </>
                )}
              </div>

              {savedDraftWasRemoved && (
                <p className="text-xs text-muted-foreground">
                  The previously linked Studio draft was removed. Click{" "}
                  <span className="font-medium text-foreground">
                    Re-save to Studio
                  </span>{" "}
                  to create a fresh copy with the same saved evidence.
                </p>
              )}
            </CardHeader>

            <CardContent className="flex flex-col gap-4 min-w-0">
              {cardError && (
                <p className="text-xs text-destructive break-words">
                  Action failed: {cardError}
                </p>
              )}

              {/* Observed Evidence — Strictly Separated From AI Suggestions */}
              <section className="flex flex-col gap-3 rounded-lg border bg-muted/25 p-3 sm:p-4 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <Database className="size-3.5 shrink-0" />
                  <span>Observed Evidence — Never Invented</span>
                </div>

                {/* Signal 1: Audience Demand */}
                <div className="flex flex-col gap-2.5 rounded-md border bg-background p-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-foreground">
                      1. Audience Demand Evidence
                    </h3>
                    <Badge
                      variant="outline"
                      className="font-mono text-[11px] whitespace-normal text-left h-auto py-0.5"
                    >
                      Demand Strength {rec.demandStrength}
                    </Badge>
                  </div>

                  <div className="flex flex-col gap-2 text-xs leading-relaxed min-w-0 break-words">
                    <div>
                      <span className="font-medium text-muted-foreground">
                        What the comments show:{" "}
                      </span>
                      <span className="text-foreground">{rec.evidenceBasis}</span>
                    </div>
                  </div>

                  {rec.evidence.length > 0 && (
                    <div className="flex flex-col gap-2 pt-1 min-w-0">
                      {rec.evidence.map((ev, evIdx) => (
                        <div
                          key={`${ev.demandLabel}-${evIdx}`}
                          className="rounded-md bg-muted/40 p-2.5 flex flex-col gap-1.5 min-w-0"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-foreground break-words">
                              {ev.demandLabel}
                            </span>
                            <span className="text-muted-foreground tabular-nums">
                              {ev.supportingCommentCount} comment
                              {ev.supportingCommentCount === 1 ? "" : "s"} ·{" "}
                              {ev.uniqueAudienceCount}{" "}
                              {ev.uniqueAudienceCount === 1 ? "person" : "people"}
                            </span>
                          </div>
                          {ev.representativeComments.length > 0 && (
                            <div className="flex flex-col gap-1.5 min-w-0">
                              {ev.representativeComments.map((c, cIdx) => (
                                <div
                                  key={
                                    c.interactionId ??
                                    `${ev.demandLabel}-${evIdx}-${cIdx}`
                                  }
                                  className="flex flex-col sm:flex-row sm:items-start gap-1.5 text-xs min-w-0"
                                >
                                  <Badge
                                    variant="outline"
                                    className="shrink-0 w-fit max-w-full whitespace-normal text-left h-auto py-0.5"
                                  >
                                    {getAuthorDisplay({
                                      authorUsername: c.authorUsername,
                                    })}
                                  </Badge>
                                  <span className="leading-relaxed text-foreground break-words min-w-0">
                                    &ldquo;{c.text}&rdquo;
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Signal 2: Past Content Performance */}
                <div className="flex flex-col gap-2.5 rounded-md border bg-background p-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-foreground">
                      2. Past Content Performance Evidence
                    </h3>
                    {perf?.matchedMainTopic && (
                      <Badge
                        variant="secondary"
                        className="whitespace-normal text-left h-auto py-0.5 max-w-full break-words"
                      >
                        Topic: {perf.matchedMainTopic}
                      </Badge>
                    )}
                  </div>

                  {showLimitedPerfBanner && (
                    <div className="rounded-md border border-amber-200 bg-amber-50/60 px-2.5 py-2 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-200 leading-relaxed">
                      <span className="font-medium">
                        Limited past performance history:{" "}
                      </span>
                      {perf?.summaryText ??
                        "No verified past posts with Insights match this idea yet — relying primarily on recurring Audience Demand."}
                    </div>
                  )}

                  {!showLimitedPerfBanner && perf && (
                    <p className="text-xs leading-relaxed text-foreground break-words">
                      {perf.summaryText}
                    </p>
                  )}

                  {showPerfStats && perf && (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="rounded-md bg-muted/40 p-2 min-w-0">
                          <div className="text-[11px] text-muted-foreground">
                            Median Views
                          </div>
                          <div className="font-mono text-sm font-semibold tabular-nums">
                            {formatWholeNumber(perf.medianViews)}
                          </div>
                          {perf.usualMedianViews !== null && (
                            <div className="text-[10px] text-muted-foreground tabular-nums">
                              vs {formatWholeNumber(perf.usualMedianViews)} usual
                            </div>
                          )}
                        </div>
                        <div className="rounded-md bg-muted/40 p-2 min-w-0">
                          <div className="text-[11px] text-muted-foreground">
                            Median Engagement Rate
                          </div>
                          <div className="font-mono text-sm font-semibold tabular-nums">
                            {formatPercent(perf.medianEngagementRateByReach, 1)}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            by reach
                          </div>
                        </div>
                        <div className="rounded-md bg-muted/40 p-2 min-w-0">
                          <div className="text-[11px] text-muted-foreground">
                            Median Save Rate
                          </div>
                          <div className="font-mono text-sm font-semibold tabular-nums">
                            {formatPercent(perf.medianSaveRateByReach, 2)}
                          </div>
                          {perf.usualMedianSaveRateByReach !== null && (
                            <div className="text-[10px] text-muted-foreground tabular-nums">
                              vs {formatPercent(perf.usualMedianSaveRateByReach, 2)}{" "}
                              usual
                            </div>
                          )}
                        </div>
                        <div className="rounded-md bg-muted/40 p-2 min-w-0">
                          <div className="text-[11px] text-muted-foreground">
                            Matched Posts
                          </div>
                          <div className="font-mono text-sm font-semibold tabular-nums">
                            {perf.matchedPostCount}
                          </div>
                          <div className="text-[10px] text-muted-foreground tabular-nums">
                            vs {perf.accountBaselinePosts} usual posts
                          </div>
                        </div>
                      </div>

                      {perf.outlierWarning && (
                        <div className="rounded-md border border-amber-200 bg-amber-50/60 px-2.5 py-1.5 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-200 flex items-start gap-2">
                          <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                          <span className="leading-relaxed break-words">
                            {perf.outlierWarning}
                          </span>
                        </div>
                      )}

                      {perf.supportingPosts.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                          <div className="text-[11px] font-medium text-muted-foreground">
                            Supporting verified posts
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {perf.supportingPosts.map((sp) => (
                              <Link
                                key={sp.id}
                                href={`/analytics/${sp.id}`}
                                className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/30 px-2 py-1 text-[11px] text-foreground hover:bg-muted transition-colors whitespace-normal text-left break-words"
                              >
                                <span className="font-medium break-words">
                                  {sp.snippet || "View post"}
                                </span>
                                <span className="text-muted-foreground tabular-nums">
                                  · {formatWholeNumber(sp.views)} views
                                  {sp.saveRateByReach !== null
                                    ? ` · ${formatPercent(sp.saveRateByReach, 2)} saves`
                                    : ""}
                                  {sp.attributedLeadCount > 0
                                    ? ` · ${sp.attributedLeadCount} enquir${sp.attributedLeadCount === 1 ? "y" : "ies"}`
                                    : ""}
                                </span>
                                <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Signal 3: Business Enquiry Evidence */}
                <div className="flex flex-col gap-2 rounded-md border bg-background p-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-foreground">
                      3. Business Enquiry Evidence
                    </h3>
                    <Badge
                      variant="outline"
                      className="font-mono text-[11px] whitespace-normal text-left h-auto py-0.5"
                    >
                      Business Relevance {rec.businessRelevance}
                    </Badge>
                  </div>

                  <p className="text-xs leading-relaxed text-foreground break-words">
                    {biz?.summaryText ??
                      `Demand business relevance score is ${rec.businessRelevance} (kept separate from views and likes).`}
                  </p>

                  {biz && (
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      <Badge
                        variant="secondary"
                        className="font-normal whitespace-normal text-left h-auto py-0.5"
                      >
                        {biz.matchedTopicEnquiries} matching enquir
                        {biz.matchedTopicEnquiries === 1 ? "y" : "ies"}
                      </Badge>
                      <Badge
                        variant="secondary"
                        className="font-normal whitespace-normal text-left h-auto py-0.5"
                      >
                        {biz.matchedTopicHighIntentEnquiries} high-intent
                      </Badge>
                      <Badge
                        variant="outline"
                        className="font-normal whitespace-normal text-left h-auto py-0.5"
                      >
                        {biz.matchedTopicPostsWithEnquiries} post
                        {biz.matchedTopicPostsWithEnquiries === 1 ? "" : "s"} with
                        enquiries
                      </Badge>
                      <Badge
                        variant="outline"
                        className="font-normal text-muted-foreground whitespace-normal text-left h-auto py-0.5"
                      >
                        Separate from likes &amp; views
                      </Badge>
                    </div>
                  )}
                </div>
              </section>

              {/* Creator OS Suggests (AI Creative Suggestion — Not Observed Fact) */}
              <section className="flex flex-col gap-3 rounded-md border-l-2 border-indigo-600 bg-indigo-50/40 p-3 sm:p-4 text-sm dark:border-indigo-400 dark:bg-indigo-950/20 min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-indigo-900 dark:text-indigo-200">
                  Creator OS Suggests (Creative Suggestion — Not Observed Fact)
                </div>

                <div className="flex flex-col gap-2.5 text-xs sm:text-sm min-w-0 break-words">
                  {rec.whyRelevant && (
                    <div>
                      <div className="text-[11px] font-medium text-muted-foreground mb-0.5">
                        Why This Idea Is Relevant
                      </div>
                      <p className="leading-relaxed text-foreground">{rec.whyRelevant}</p>
                    </div>
                  )}
                  <div>
                    <div className="text-[11px] font-medium text-muted-foreground mb-0.5">
                      Why Audience Wants It &amp; Underlying Problem (AI Synthesis)
                    </div>
                    <p className="leading-relaxed text-foreground">
                      {rec.whyAudienceWantsIt}{" "}
                      <span className="text-muted-foreground">
                        ({rec.underlyingProblem})
                      </span>
                    </p>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-muted-foreground mb-0.5">
                      Suggested Content Angle
                    </div>
                    <p className="leading-relaxed">{rec.suggestedAngle}</p>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-muted-foreground mb-0.5">
                      Suggested Opening Line
                    </div>
                    <p className="leading-relaxed italic">
                      &ldquo;{rec.suggestedHook}&rdquo;
                    </p>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-muted-foreground mb-0.5">
                      Suggested Video Style
                    </div>
                    {formattedVideoStyle ? (
                      <Badge
                        variant="outline"
                        className="bg-background whitespace-normal text-left h-auto py-0.5"
                      >
                        {formattedVideoStyle}
                      </Badge>
                    ) : (
                      <p className="text-xs italic text-muted-foreground">
                        Optional — choose your preferred style in Studio
                      </p>
                    )}
                  </div>
                </div>

                {rec.experiment && (
                  <div className="mt-1 rounded-md border border-indigo-200/80 bg-background/80 p-3 flex flex-col gap-2 text-xs dark:border-indigo-900/70 min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <FlaskConical className="size-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>Suggested Creative Experiment</span>
                    </div>
                    <div className="leading-relaxed break-words">
                      <span className="font-medium text-muted-foreground">
                        Test / Change:{" "}
                      </span>
                      <span className="text-foreground">
                        {rec.experiment.whatToChangeOrTest}
                      </span>
                    </div>
                    <div className="leading-relaxed break-words">
                      <span className="font-medium text-muted-foreground">
                        What to observe:{" "}
                      </span>
                      <span className="text-foreground">
                        {rec.experiment.whatToObserve}
                      </span>
                    </div>
                    {rec.experiment.supportingPostIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {rec.experiment.supportingPostIds.map((postId, idx) => (
                          <Link
                            key={postId}
                            href={`/analytics/${postId}`}
                            className="inline-flex items-center gap-1 rounded border bg-muted/40 px-2 py-0.5 text-[11px] hover:bg-muted transition-colors"
                          >
                            Reference post {idx + 1}
                            <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                          </Link>
                        ))}
                      </div>
                    )}
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      {rec.experiment.disclaimer}
                    </p>
                  </div>
                )}
              </section>

              {/* Confidence & Limitations Footer */}
              <div className="flex items-start gap-2 border-t pt-3 text-xs text-muted-foreground min-w-0">
                <Info className="size-3.5 shrink-0 mt-0.5" />
                <p className="leading-relaxed break-words">
                  {rec.limitationsNote?.trim() ||
                    "Evidence reflects saved comments, verified posts, and enquiries available when this idea was generated. Outcomes vary and aren't guaranteed."}
                </p>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
