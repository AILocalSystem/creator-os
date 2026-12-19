"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  cancelAnalysisRunAction,
  getAnalysisSummaryAction,
  runAnalysisChunkAction,
  startAnalysisRunAction,
} from "@/app/accounts/analysis-actions";
import { ANALYSIS_BATCH_SIZES, type AnalysisBatchSize } from "@/lib/ai/in-app-analysis-constants";
import type { AccountAnalysisCounts, FailedAnalysisItem } from "@/lib/ai/run-analysis-batch";

interface AccumulatedStats {
  totalEligible: number;
  processed: number;
  analyzed: number;
  skippedUnchanged: number;
  skippedCreatorAuthored: number;
  failed: number;
  quotaExhausted: boolean;
  remainingUnanalyzed: number;
  leadsCreated: number;
  failedItems: FailedAnalysisItem[];
}

type ModalPhase =
  | "idle"
  | "loading_summary"
  | "ready"
  | "running"
  | "completed"
  | "error";

function chunkSizeForBatch(batchSize: AnalysisBatchSize): number {
  return batchSize === 5 ? 3 : 5;
}

export function AnalyzeCommentsTrigger({
  accountId,
  username,
  initialUnanalyzedCount,
  disabled = false,
  buttonLabel = "Analyze New Comments",
  variant = "default",
  size = "sm",
  onAnalysisComplete,
}: {
  accountId: string;
  username: string;
  initialUnanalyzedCount?: number;
  disabled?: boolean;
  buttonLabel?: string;
  variant?: "default" | "outline" | "secondary";
  size?: "sm" | "default";
  onAnalysisComplete?: (summary: { analyzed: number; leadsCreated: number }) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<ModalPhase>("idle");
  const [batchSize, setBatchSize] = useState<AnalysisBatchSize>(5);
  const [summary, setSummary] = useState<AccountAnalysisCounts | null>(null);
  const [stats, setStats] = useState<AccumulatedStats | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [stopRequested, setStopRequested] = useState(false);
  const [targetCount, setTargetCount] = useState(0);

  async function openModal() {
    setOpen(true);
    setPhase("loading_summary");
    setErrorMessage(null);
    setStats(null);
    setStopRequested(false);

    const res = await getAnalysisSummaryAction(accountId);
    if (!res.ok) {
      setErrorMessage(res.error);
      setPhase("error");
      return;
    }
    setSummary(res.summary);
    setPhase("ready");
  }

  function closeModal() {
    if (phase === "running") return;
    setOpen(false);
    setPhase("idle");
    if (stats && (stats.analyzed > 0 || stats.failed > 0 || stats.quotaExhausted)) {
      router.refresh();
    }
  }

  async function executeBatch(opts: {
    requestedBatchSize: AnalysisBatchSize;
    retryIds?: string[];
  }) {
    setPhase("running");
    setErrorMessage(null);
    setStopRequested(false);

    const startRes = await startAnalysisRunAction({
      accountId,
      batchSize: opts.requestedBatchSize,
    });

    if (!startRes.ok) {
      setErrorMessage(startRes.error);
      setPhase("error");
      return;
    }

    setSummary(startRes.summary);

    const isRetry = Boolean(opts.retryIds && opts.retryIds.length > 0);
    const totalToAttempt = isRetry
      ? opts.retryIds!.length
      : Math.min(opts.requestedBatchSize, startRes.summary.unanalyzedEligibleCount);

    setTargetCount(totalToAttempt);

    const runningStats: AccumulatedStats = {
      totalEligible: isRetry ? opts.retryIds!.length : startRes.summary.unanalyzedEligibleCount,
      processed: 0,
      analyzed: 0,
      skippedUnchanged: 0,
      skippedCreatorAuthored: 0,
      failed: 0,
      quotaExhausted: false,
      remainingUnanalyzed: startRes.summary.unanalyzedEligibleCount,
      leadsCreated: 0,
      failedItems: [],
    };
    setStats({ ...runningStats });

    if (totalToAttempt === 0) {
      await runAnalysisChunkAction({
        accountId,
        syncRunId: startRes.syncRunId,
        chunkLimit: 1,
        isFinalChunk: true,
        totalAnalyzedSoFar: 0,
        totalFailedSoFar: 0,
      });
      setPhase("completed");
      return;
    }

    const stepSize = chunkSizeForBatch(opts.requestedBatchSize);
    const seenIds: string[] = [];
    let remainingToProcess = totalToAttempt;
    let shouldCancel = false;

    while (remainingToProcess > 0) {
      const currentChunkLimit = Math.min(stepSize, remainingToProcess);
      const isFinalChunk = remainingToProcess - currentChunkLimit <= 0;
      const chunkRetryIds = isRetry
        ? opts.retryIds!.slice(runningStats.processed, runningStats.processed + currentChunkLimit)
        : undefined;

      const chunkRes = await runAnalysisChunkAction({
        accountId,
        syncRunId: startRes.syncRunId,
        chunkLimit: currentChunkLimit,
        excludeInteractionIds: isRetry ? undefined : seenIds,
        retryInteractionIds: chunkRetryIds,
        isFinalChunk,
        totalAnalyzedSoFar: runningStats.analyzed,
        totalFailedSoFar: runningStats.failed,
      });

      if (!chunkRes.ok) {
        setErrorMessage(chunkRes.error);
        setPhase("error");
        router.refresh();
        return;
      }

      seenIds.push(...chunkRes.processedIds);
      runningStats.processed += chunkRes.processed;
      runningStats.analyzed += chunkRes.analyzed;
      runningStats.skippedUnchanged += chunkRes.skippedUnchanged;
      runningStats.skippedCreatorAuthored += chunkRes.skippedCreatorAuthored;
      runningStats.failed += chunkRes.failed;
      runningStats.quotaExhausted = chunkRes.quotaExhausted;
      runningStats.remainingUnanalyzed = chunkRes.remainingUnanalyzed;
      runningStats.leadsCreated += chunkRes.leadsCreated;
      runningStats.failedItems.push(...chunkRes.failedItems);

      setStats({
        ...runningStats,
        failedItems: [...runningStats.failedItems],
      });

      remainingToProcess -= currentChunkLimit;

      if (chunkRes.quotaExhausted || chunkRes.processed === 0) {
        break;
      }

      if (stopRequested) {
        shouldCancel = true;
        break;
      }
    }

    if (shouldCancel) {
      await cancelAnalysisRunAction({
        accountId,
        syncRunId: startRes.syncRunId,
        analyzedSoFar: runningStats.analyzed,
      });
    }

    const refreshedSummary = await getAnalysisSummaryAction(accountId);
    if (refreshedSummary.ok) {
      setSummary(refreshedSummary.summary);
      runningStats.remainingUnanalyzed = refreshedSummary.summary.unanalyzedEligibleCount;
      setStats({ ...runningStats, failedItems: [...runningStats.failedItems] });
    }

    setPhase("completed");
    if (runningStats.analyzed > 0 || runningStats.leadsCreated > 0) {
      onAnalysisComplete?.({
        analyzed: runningStats.analyzed,
        leadsCreated: runningStats.leadsCreated,
      });
    }
    router.refresh();
  }

  const unanalyzedCount = summary?.unanalyzedEligibleCount ?? initialUnanalyzedCount ?? 0;
  const effectiveBatchCount = Math.min(batchSize, unanalyzedCount);
  const progressPercent =
    targetCount > 0 && stats ? Math.min(100, Math.round((stats.processed / targetCount) * 100)) : 0;

  return (
    <>
      <Button
        size={size}
        variant={variant}
        disabled={disabled}
        onClick={() => void openModal()}
      >
        <Sparkles className="size-3.5" />
        <span>{buttonLabel}</span>
        {typeof initialUnanalyzedCount === "number" && initialUnanalyzedCount > 0 && (
          <Badge variant="secondary" className="ml-1 h-4 px-1.5 font-mono text-[11px]">
            {initialUnanalyzedCount}
          </Badge>
        )}
      </Button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/25 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="analyze-comments-modal-title"
        >
          <div className="w-full max-w-xl rounded-xl border border-border bg-card text-card-foreground shadow-sm">
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="analyze-comments-modal-title" className="text-base font-semibold">
                    Analyze New Comments
                  </h2>
                  <Badge variant="outline">Incremental Batch</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="secondary">@{summary?.username ?? username}</Badge>
                  <span>Connected Instagram</span>
                </div>
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={phase === "running"}
                onClick={closeModal}
                aria-label="Close modal"
              >
                <X className="size-4" />
              </Button>
            </div>

            {/* Body */}
            <div className="flex flex-col gap-4 p-5">
              {phase === "loading_summary" && (
                <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-low p-4 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  <span>Checking unanalyzed comments for @{username}…</span>
                </div>
              )}

              {phase === "error" && (
                <div className="flex items-start gap-2 rounded-lg border border-destructive-border bg-destructive-surface p-3.5 text-sm text-destructive">
                  <XCircle className="mt-0.5 size-4 shrink-0" />
                  <div className="flex flex-col gap-2">
                    <span>{errorMessage ?? "Unable to run comment analysis."}</span>
                    <div className="flex gap-2">
                      <Button size="xs" variant="outline" onClick={() => void openModal()}>
                        Refresh Status
                      </Button>
                      <Button size="xs" variant="ghost" onClick={closeModal}>
                        Close
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {(phase === "ready" || phase === "running" || phase === "completed") && summary && (
                <>
                  {/* Counts strip */}
                  <div className="grid grid-cols-3 gap-3 rounded-lg border border-border bg-surface-low p-3 text-xs">
                    <div>
                      <div className="text-muted-foreground">Eligible Unanalyzed</div>
                      <div className="mt-0.5 font-mono text-base font-semibold text-foreground">
                        {summary.unanalyzedEligibleCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Already Analyzed</div>
                      <div className="mt-0.5 font-mono text-base font-semibold text-foreground">
                        {summary.analyzedCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Creator Excluded</div>
                      <div className="mt-0.5 font-mono text-base font-semibold text-foreground">
                        {summary.creatorExcludedUnanalyzedCount}
                      </div>
                    </div>
                  </div>

                  {/* Empty / up-to-date state */}
                  {phase === "ready" && summary.unanalyzedEligibleCount === 0 && (
                    <div className="rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
                      All {summary.totalInteractions} synced comments for @{summary.username} are
                      already analyzed or excluded as creator-authored. Sync Instagram to fetch newer
                      comments.
                    </div>
                  )}

                  {/* Ready confirmation view */}
                  {phase === "ready" && summary.unanalyzedEligibleCount > 0 && (
                    <>
                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Batch Size
                        </span>
                        <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-surface p-1">
                          {ANALYSIS_BATCH_SIZES.map((sizeOption) => {
                            const selected = batchSize === sizeOption;
                            return (
                              <button
                                key={sizeOption}
                                type="button"
                                onClick={() => setBatchSize(sizeOption)}
                                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                                  selected
                                    ? "bg-card text-foreground ring-1 ring-border"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {sizeOption} comments{sizeOption === 5 ? " (Default)" : ""}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="rounded-lg border border-border bg-surface-low p-3 text-xs text-muted-foreground flex flex-col gap-1.5">
                        <p className="text-foreground">
                          Ready to analyze up to{" "}
                          <span className="font-mono font-semibold">{effectiveBatchCount}</span> of{" "}
                          <span className="font-mono font-semibold">
                            {summary.unanalyzedEligibleCount}
                          </span>{" "}
                          eligible audience comments for @{summary.username} in small incremental
                          chunks.
                        </p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          <li>
                            Duplicate-check: unchanged comments are skipped automatically so they
                            are never analyzed twice.
                          </li>
                          <li>
                            Your own replies: comments and replies from @{summary.username} are
                            excluded automatically before AI analysis.
                          </li>
                          <li>
                            Safe resume: if the AI usage limit is reached, your processed comments
                            stay saved and remaining comments stay queued to resume later.
                          </li>
                        </ul>
                      </div>
                    </>
                  )}

                  {/* Running progress state */}
                  {phase === "running" && stats && (
                    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-low p-3.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-medium">
                          <Loader2 className="size-3.5 animate-spin" />
                          Analyzing incremental chunks…
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {stats.processed} / {targetCount} ({progressPercent}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-300"
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                        <span>Analyzed: {stats.analyzed}</span>
                        <span>·</span>
                        <span>Skipped unchanged: {stats.skippedUnchanged}</span>
                        <span>·</span>
                        <span>Creator excluded: {stats.skippedCreatorAuthored}</span>
                        <span>·</span>
                        <span>Failed: {stats.failed}</span>
                      </div>
                    </div>
                  )}

                  {/* Completed / Partial / Quota / Retry summary */}
                  {phase === "completed" && stats && (
                    <div className="flex flex-col gap-3">
                      {stats.quotaExhausted && (
                        <div className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-surface p-3 text-xs text-warning-text">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                          <div className="flex flex-col gap-1">
                            <span className="font-semibold">
                              AI usage limit reached — wait a moment and your processed comments stay saved
                            </span>
                            <span>
                              {stats.analyzed} analyzed comment{stats.analyzed === 1 ? "" : "s"}{" "}
                              saved. {stats.remainingUnanalyzed} eligible comment
                              {stats.remainingUnanalyzed === 1 ? "" : "s"} remain unanalyzed and can
                              be resumed later.
                            </span>
                          </div>
                        </div>
                      )}

                      {!stats.quotaExhausted && stats.failed === 0 && (
                        <div className="flex items-start gap-2 rounded-lg border border-success-border bg-success-surface p-3 text-xs text-success-text">
                          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                          <span>
                            Batch complete — {stats.analyzed} analyzed, {stats.leadsCreated} lead
                            {stats.leadsCreated === 1 ? "" : "s"} created/updated,{" "}
                            {stats.remainingUnanalyzed} unanalyzed remaining.
                          </span>
                        </div>
                      )}

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-lg border border-border bg-card p-3 text-xs">
                        <div>
                          <div className="text-muted-foreground">Total Eligible</div>
                          <div className="font-mono font-semibold">{stats.totalEligible}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Analyzed</div>
                          <div className="font-mono font-semibold">{stats.analyzed}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Skipped Unchanged</div>
                          <div className="font-mono font-semibold">{stats.skippedUnchanged}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Creator Excluded</div>
                          <div className="font-mono font-semibold">
                            {stats.skippedCreatorAuthored}
                          </div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Failed</div>
                          <div className="font-mono font-semibold">{stats.failed}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Usage Limit Reached</div>
                          <div className="font-mono font-semibold">
                            {stats.quotaExhausted ? "Yes" : "No"}
                          </div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Remaining Unanalyzed</div>
                          <div className="font-mono font-semibold">{stats.remainingUnanalyzed}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Leads Created</div>
                          <div className="font-mono font-semibold">{stats.leadsCreated}</div>
                        </div>
                      </div>

                      {stats.failedItems.length > 0 && (
                        <div className="flex flex-col gap-2 rounded-lg border border-destructive-border bg-destructive-surface p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-destructive">
                              {stats.failedItems.length} comment
                              {stats.failedItems.length === 1 ? "" : "s"} could not be analyzed
                            </span>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() =>
                                void executeBatch({
                                  requestedBatchSize: batchSize,
                                  retryIds: stats.failedItems.map((item) => item.interactionId),
                                })
                              }
                            >
                              <RotateCcw className="size-3" />
                              Retry Failed Items
                            </Button>
                          </div>
                          <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto">
                            {stats.failedItems.map((item) => (
                              <div key={item.interactionId} className="rounded border bg-background p-2">
                                <div className="font-medium text-foreground truncate">
                                  &ldquo;{item.excerpt}&rdquo;
                                </div>
                                <div className="text-destructive mt-0.5 break-words">{item.error}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 rounded-b-xl border-t border-border bg-surface-low/80 px-5 py-3">
              {phase === "ready" && (
                <>
                  <Button size="sm" variant="ghost" onClick={closeModal}>
                    Cancel
                  </Button>
                  {summary && summary.unanalyzedEligibleCount > 0 && (
                    <Button
                      size="sm"
                      onClick={() => void executeBatch({ requestedBatchSize: batchSize })}
                    >
                      Start Analysis ({effectiveBatchCount})
                    </Button>
                  )}
                </>
              )}

              {phase === "running" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={stopRequested}
                  onClick={() => setStopRequested(true)}
                >
                  {stopRequested ? "Stopping after chunk…" : "Stop After Current Chunk"}
                </Button>
              )}

              {phase === "completed" && stats && (
                <>
                  {stats.remainingUnanalyzed > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void executeBatch({ requestedBatchSize: batchSize })}
                    >
                      {stats.quotaExhausted
                        ? "Resume Remaining"
                        : `Analyze Next ${Math.min(batchSize, stats.remainingUnanalyzed)}`}
                    </Button>
                  )}
                  <Button size="sm" onClick={closeModal}>
                    Done
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
