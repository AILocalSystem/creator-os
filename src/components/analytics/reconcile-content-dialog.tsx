"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Link2Off,
  Loader2,
  Sparkles,
  Unlink,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  linkContentToMasterContentAction,
  listReconciliationCandidatesAction,
  setContentStandaloneAction,
  unlinkContentFromMasterContentAction,
} from "@/app/analytics/actions";
import {
  formatContentFormatLabel,
  formatIstTimestamp,
} from "@/components/analytics/analytics-badges";
import {
  PIPELINE_STATUS_LABELS,
  PLANNER_FORMAT_LABELS,
  type ContentPipelineStatus,
  type PlannerContentFormat,
} from "@/lib/studio/constants";
import type { ReconciliationCandidate } from "@/lib/analytics/reconcile";

interface LoadedPostSummary {
  id: string;
  accountId: string;
  platform: string;
  contentType: string;
  mediaProductType: string | null;
  caption: string | null;
  title: string | null;
  publishedAt: string | null;
  masterContentId: string | null;
  isStandalone: boolean;
}

function shouldDefaultMarkPublished(candidate: ReconciliationCandidate): boolean {
  return (
    candidate.reviewStatus === "approved" ||
    candidate.status === "ready" ||
    candidate.status === "scheduled"
  );
}

export function ReconcileContentDialog({
  open,
  onOpenChange,
  contentId,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contentId: string | null;
  onSuccess?: () => void;
}) {
  if (!open || !contentId) {
    return null;
  }

  return (
    <ReconcileContentDialogBody
      key={contentId}
      contentId={contentId}
      onOpenChange={onOpenChange}
      onSuccess={onSuccess}
    />
  );
}

function ReconcileContentDialogBody({
  contentId,
  onOpenChange,
  onSuccess,
}: {
  contentId: string;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [includeRejected, setIncludeRejected] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [post, setPost] = useState<LoadedPostSummary | null>(null);
  const [candidates, setCandidates] = useState<ReconciliationCandidate[]>([]);
  const [selectedMasterId, setSelectedMasterId] = useState<string>("");
  const [markPublished, setMarkPublished] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [revertStatusOnUnlink, setRevertStatusOnUnlink] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const applyCandidateResponse = useCallback(
    (res: Awaited<ReturnType<typeof listReconciliationCandidatesAction>>) => {
      if (!res.ok) {
        setErrorMessage(res.error);
        setLoading(false);
        return;
      }
      setPost(res.content);
      setCandidates(res.candidates);

      const preselectedId =
        res.content.masterContentId &&
        res.candidates.some((c) => c.id === res.content.masterContentId)
          ? res.content.masterContentId
          : res.candidates[0]?.id ?? "";

      setSelectedMasterId(preselectedId);
      const initialCandidate = res.candidates.find((c) => c.id === preselectedId);
      setMarkPublished(
        initialCandidate ? shouldDefaultMarkPublished(initialCandidate) : false
      );
      setLoading(false);
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    listReconciliationCandidatesAction({
      contentId,
      includeRejected: false,
    })
      .then((res) => {
        if (!cancelled) applyCandidateResponse(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Could not load Studio reconciliation candidates."
          );
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [contentId, applyCandidateResponse]);

  async function handleToggleIncludeRejected(withRejected: boolean) {
    setIncludeRejected(withRejected);
    setLoading(true);
    setErrorMessage(null);
    setDuplicateWarning(null);
    try {
      const res = await listReconciliationCandidatesAction({
        contentId,
        includeRejected: withRejected,
      });
      applyCandidateResponse(res);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Could not load Studio reconciliation candidates."
      );
      setLoading(false);
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        onOpenChange(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submitting, onOpenChange]);

  function handleSelectCandidate(candidate: ReconciliationCandidate) {
    setSelectedMasterId(candidate.id);
    setDuplicateWarning(null);
    setErrorMessage(null);
    setMarkPublished(shouldDefaultMarkPublished(candidate));
  }

  async function submitLink(allowMultipleSamePlatformLinks: boolean) {
    if (!selectedMasterId) {
      setErrorMessage("Select a Content Studio draft to link.");
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await linkContentToMasterContentAction({
        contentId,
        masterContentId: selectedMasterId,
        markMasterContentPublished: markPublished,
        allowMultipleSamePlatformLinks,
      });

      if (!res.ok) {
        if (res.code === "duplicate_link_confirmation_required") {
          setDuplicateWarning(
            "Another Instagram post is already linked to this MasterContent draft. Confirm to link this additional post anyway."
          );
          setSubmitting(false);
          return;
        }
        setErrorMessage(res.error);
        setSubmitting(false);
        return;
      }

      setSubmitting(false);
      onOpenChange(false);
      router.refresh();
      onSuccess?.();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not link published post."
      );
      setSubmitting(false);
    }
  }

  async function handleToggleStandalone(nextStandalone: boolean) {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await setContentStandaloneAction({
        contentId,
        isStandalone: nextStandalone,
      });
      if (!res.ok) {
        setErrorMessage(res.error);
        setSubmitting(false);
        return;
      }
      setSubmitting(false);
      onOpenChange(false);
      router.refresh();
      onSuccess?.();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not update standalone status."
      );
      setSubmitting(false);
    }
  }

  async function handleConfirmUnlink() {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await unlinkContentFromMasterContentAction({
        contentId,
        revertStatus: revertStatusOnUnlink,
      });
      if (!res.ok) {
        setErrorMessage(res.error);
        setSubmitting(false);
        return;
      }
      setSubmitting(false);
      onOpenChange(false);
      router.refresh();
      onSuccess?.();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not unlink Studio draft."
      );
      setSubmitting(false);
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredCandidates = normalizedQuery
    ? candidates.filter(
        (c) =>
          c.title.toLowerCase().includes(normalizedQuery) ||
          (c.topic ?? "").toLowerCase().includes(normalizedQuery) ||
          (c.contentPillar ?? "").toLowerCase().includes(normalizedQuery)
      )
    : candidates;

  const postSnippet =
    post?.caption?.trim() || post?.title?.trim() || "Untitled Instagram post";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4"
      onClick={() => {
        if (!submitting) onOpenChange(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reconcile-dialog-title"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border bg-background shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b px-5 py-4 shrink-0">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="reconcile-dialog-title" className="text-base font-semibold">
                {post?.masterContentId
                  ? "Change or Unlink Studio Draft"
                  : "Reconcile Published Post to Studio Draft"}
              </h2>
              {post && (
                <Badge variant="outline">
                  {formatContentFormatLabel(post.mediaProductType, post.contentType)}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Manual human-confirmed linking only — scripts, captions, planned dates, and demand evidence stay preserved.
            </p>
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
            aria-label="Close dialog"
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
          {loading && (
            <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              <span>Loading same-account Studio drafts…</span>
            </div>
          )}

          {!loading && post && (
            <div className="rounded-lg border bg-muted/30 p-3 text-xs flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-foreground">Published Post</span>
                <span className="text-muted-foreground font-mono">
                  {formatIstTimestamp(post.publishedAt)}
                </span>
              </div>
              <p className="text-sm text-foreground line-clamp-2 break-words">
                {postSnippet}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {post.masterContentId ? (
                  <Badge variant="secondary">Currently Linked</Badge>
                ) : post.isStandalone ? (
                  <Badge variant="outline">Marked Spontaneous / Standalone</Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
                  >
                    Unlinked Post
                  </Badge>
                )}
              </div>
            </div>
          )}

          {post?.masterContentId && !confirmUnlink && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs">
              <span className="text-muted-foreground">
                Want to detach this post from its current Studio draft without losing metrics or scripts?
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={submitting}
                onClick={() => setConfirmUnlink(true)}
              >
                <Unlink className="size-3" />
                Unlink Draft
              </Button>
            </div>
          )}

          {post?.masterContentId && confirmUnlink && (
            <div className="rounded-lg border border-amber-400/70 bg-amber-50/70 p-3 text-xs flex flex-col gap-2.5 dark:border-amber-800 dark:bg-amber-950/30">
              <div className="font-medium text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="size-4 shrink-0" />
                <span>Confirm unlinking this Instagram post?</span>
              </div>
              <p className="text-amber-900 dark:text-amber-300">
                All synced Instagram content, historical AnalyticsSnapshots, leads, and the Studio script remain intact.
              </p>
              <label className="flex items-center gap-2 cursor-pointer text-foreground">
                <input
                  type="checkbox"
                  checked={revertStatusOnUnlink}
                  onChange={(e) => setRevertStatusOnUnlink(e.target.checked)}
                  className="size-3.5 rounded border-input accent-primary"
                />
                <span>
                  Revert MasterContent status from Published if no other posts remain linked
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  disabled={submitting}
                  onClick={() => void handleConfirmUnlink()}
                >
                  {submitting ? <Loader2 className="animate-spin" /> : <Link2Off className="size-3" />}
                  Confirm Unlink
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={submitting}
                  onClick={() => setConfirmUnlink(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {!loading && post && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter Studio drafts by title, topic, or pillar…"
                  className="sm:max-w-xs"
                />
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeRejected}
                    onChange={(e) => void handleToggleIncludeRejected(e.target.checked)}
                    className="size-3.5 rounded border-input accent-primary"
                  />
                  <span>Include rejected/archived drafts</span>
                </label>
              </div>

              {filteredCandidates.length === 0 ? (
                <div className="rounded-lg border border-dashed p-5 text-center text-xs text-muted-foreground">
                  No matching Studio drafts found on this account. Create a project in Content Studio or mark this post as spontaneous.
                </div>
              ) : (
                <div className="flex flex-col gap-2 max-h-64 overflow-y-auto pr-1">
                  {filteredCandidates.map((candidate) => {
                    const isSelected = selectedMasterId === candidate.id;
                    const statusLabel =
                      candidate.status in PIPELINE_STATUS_LABELS
                        ? PIPELINE_STATUS_LABELS[candidate.status as ContentPipelineStatus]
                        : candidate.status;
                    const formatLabel =
                      candidate.format in PLANNER_FORMAT_LABELS
                        ? PLANNER_FORMAT_LABELS[candidate.format as PlannerContentFormat]
                        : candidate.format;

                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        onClick={() => handleSelectCandidate(candidate)}
                        className={`w-full text-left rounded-lg border p-3 transition-colors flex flex-col gap-1.5 ${
                          isSelected
                            ? "border-foreground bg-accent/60 ring-1 ring-foreground/20"
                            : "hover:bg-muted/50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`size-3.5 rounded-full border shrink-0 flex items-center justify-center ${
                                isSelected
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-muted-foreground/40"
                              }`}
                            >
                              {isSelected && <span className="size-1.5 rounded-full bg-current" />}
                            </span>
                            <span className="font-medium text-sm text-foreground break-words">
                              {candidate.title}
                            </span>
                          </div>
                          {candidate.id === post.masterContentId && (
                            <Badge variant="secondary" className="shrink-0">
                              Current Link
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pl-5.5 text-xs">
                          <Badge variant="outline">{formatLabel}</Badge>
                          {candidate.contentPillar && (
                            <Badge variant="secondary">{candidate.contentPillar}</Badge>
                          )}
                          <Badge variant="outline">{statusLabel}</Badge>
                          {candidate.plannedFor && (
                            <span className="text-[11px] text-muted-foreground font-mono">
                              Planned: {formatIstTimestamp(candidate.plannedFor)}
                            </span>
                          )}
                          {candidate.linkedSamePlatformCount > 0 && (
                            <Badge variant="outline" className="text-muted-foreground">
                              {candidate.linkedSamePlatformCount} linked IG post
                              {candidate.linkedSamePlatformCount === 1 ? "" : "s"}
                            </Badge>
                          )}
                        </div>

                        {candidate.suggestedMatchReason && (
                          <div className="pl-5.5">
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50/80 px-2 py-0.5 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                              <Sparkles className="size-3 shrink-0" />
                              <span>
                                Optional match hint — confirm manually:{" "}
                                {candidate.suggestedMatchReason.replace(
                                  /\s*—\s*confirm manually$/i,
                                  ""
                                )}
                              </span>
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {filteredCandidates.length > 0 && (
                <label className="flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={markPublished}
                    onChange={(e) => setMarkPublished(e.target.checked)}
                    className="size-3.5 rounded border-input accent-primary"
                  />
                  <span>Update linked MasterContent workflow status to Published</span>
                </label>
              )}
            </>
          )}

          {duplicateWarning && (
            <div
              role="alert"
              className="rounded-lg border border-amber-400/70 bg-amber-50/80 p-3 text-xs text-amber-950 flex flex-col gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                <span>{duplicateWarning}</span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  disabled={submitting}
                  onClick={() => void submitLink(true)}
                >
                  {submitting ? <Loader2 className="animate-spin" /> : <CheckCircle2 className="size-3" />}
                  Confirm Link Additional Post
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={submitting}
                  onClick={() => setDuplicateWarning(null)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-xs text-destructive"
            >
              {errorMessage}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 shrink-0 bg-muted/20">
          <div className="flex items-center gap-2">
            {post && !post.masterContentId && !post.isStandalone && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={submitting || loading}
                onClick={() => void handleToggleStandalone(true)}
              >
                Mark as Spontaneous Post
              </Button>
            )}
            {post && post.isStandalone && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={submitting || loading}
                onClick={() => void handleToggleStandalone(false)}
              >
                Unmark Spontaneous
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={submitting || loading || !selectedMasterId}
              onClick={() => void submitLink(false)}
            >
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  Linking…
                </>
              ) : (
                <>
                  <Link2 className="size-3.5" />
                  {post?.masterContentId ? "Update Link" : "Link to Studio Draft"}
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
