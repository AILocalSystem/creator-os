"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  CalendarClock,
  CalendarOff,
  Loader2,
  MessageSquareQuote,
  RotateCcw,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CalendarDisplayStateBadge,
  ReviewStatusBadge,
  SourceKindBadge,
} from "@/components/studio/studio-status-badges";
import {
  rejectMasterContentAction,
  restoreMasterContentAction,
  unscheduleMasterContentAction,
} from "@/app/studio/calendar/actions";
import type { CalendarWorkspaceItem } from "@/lib/calendar/queries";
import { PLANNER_FORMAT_LABELS } from "@/lib/studio/constants";
import { isPastPlannedDate } from "@/lib/studio/schema";

function getStudioHref(item: CalendarWorkspaceItem): string {
  if (!item.scriptPackage && !item.script && item.sourceKind === "recommendation") {
    return `/studio/new?draftId=${item.id}`;
  }
  return `/studio/${item.id}`;
}

export function SlotInspectorDrawer({
  item,
  accountUsername,
  onClose,
  onOpenPlanDialog,
  onMutated,
}: {
  item: CalendarWorkspaceItem | null;
  accountUsername: string | null;
  onClose: () => void;
  onOpenPlanDialog: (item: CalendarWorkspaceItem) => void;
  onMutated: (message: string) => void;
}) {
  if (!item) {
    return null;
  }

  return (
    <SlotInspectorDrawerBody
      key={`${item.id}:${item.updatedAt}`}
      item={item}
      accountUsername={accountUsername}
      onClose={onClose}
      onOpenPlanDialog={onOpenPlanDialog}
      onMutated={onMutated}
    />
  );
}

function SlotInspectorDrawerBody({
  item,
  accountUsername,
  onClose,
  onOpenPlanDialog,
  onMutated,
}: {
  item: CalendarWorkspaceItem;
  accountUsername: string | null;
  onClose: () => void;
  onOpenPlanDialog: (item: CalendarWorkspaceItem) => void;
  onMutated: (message: string) => void;
}) {
  const [busyAction, setBusyAction] = useState<
    "unschedule" | "reject" | "restore" | null
  >(null);
  const [confirmReject, setConfirmReject] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busyAction) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busyAction, onClose]);

  const isBusy = busyAction !== null;
  const isRejected = item.status === "rejected";
  const isPublished = item.status === "published";
  const isPlanned = item.plannedFor !== null;
  const isPastPlanned = isPastPlannedDate({
    plannedFor: item.plannedFor,
    status: item.status,
  });
  const hookPreview =
    item.scriptPackage?.sections[0]?.text ?? item.hook ?? item.coreIdea ?? null;
  const captionPreview = item.publishingAssets?.caption ?? null;

  async function handleUnschedule() {
    setErrorMessage(null);
    setBusyAction("unschedule");
    try {
      const res = await unscheduleMasterContentAction({
        masterContentId: item.id,
        expectedUpdatedAt: item.updatedAt,
      });
      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }
      onMutated(`Cleared planned date for "${item.title}" without deleting the draft.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to unschedule");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReject() {
    setErrorMessage(null);
    setBusyAction("reject");
    try {
      const res = await rejectMasterContentAction({
        masterContentId: item.id,
        expectedUpdatedAt: item.updatedAt,
      });
      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }
      setConfirmReject(false);
      onClose();
      onMutated(`Archived "${item.title}" and cleared any planned slot.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to archive item");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRestore() {
    setErrorMessage(null);
    setBusyAction("restore");
    try {
      const res = await restoreMasterContentAction({ masterContentId: item.id });
      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }
      onMutated(`Restored "${item.title}" back to active planning.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to restore draft");
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Calendar item inspector"
        className="w-full max-w-md bg-background border-l shadow-2xl h-full overflow-y-auto p-6 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <CalendarDisplayStateBadge displayState={item.displayState} />
              <ReviewStatusBadge reviewStatus={item.reviewStatus} />
              <SourceKindBadge sourceKind={item.sourceKind} />
              {item.sourceContext?.experiment && (
                <Badge
                  variant="outline"
                  className="border-amber-400/70 text-amber-900 dark:border-amber-700 dark:text-amber-200"
                >
                  Experiment
                </Badge>
              )}
              {item.linkedPublishedPostCount > 0 && (
                <Badge variant="outline" className="font-mono">
                  {item.linkedPublishedPostCount} Published Post
                  {item.linkedPublishedPostCount === 1 ? "" : "s"}
                </Badge>
              )}
            </div>
            <h2 className="text-lg font-semibold leading-snug">{item.title}</h2>
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Close inspector"
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="rounded-lg border bg-muted/35 p-3 flex flex-col gap-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Planned Slot (IST)</span>
            <span className="font-mono font-medium text-foreground">
              {item.plannedDisplayIst ?? "Unscheduled"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Format</span>
            <Badge variant="outline">{PLANNER_FORMAT_LABELS[item.format]}</Badge>
          </div>
          {accountUsername && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Account</span>
              <span className="font-mono">@{accountUsername}</span>
            </div>
          )}
          {item.contentPillar && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Main Topic</span>
              <Badge variant="outline">{item.contentPillar}</Badge>
            </div>
          )}
          {item.seriesOrCampaign && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Series / Campaign</span>
              <Badge variant="secondary">{item.seriesOrCampaign}</Badge>
            </div>
          )}
        </div>

        {isPastPlanned && (
          <div className="rounded-lg border border-amber-400/70 bg-amber-50/60 p-3 text-xs text-amber-950 flex flex-col gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span>
                Planned date has passed. If you already published this on Instagram:
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 pl-6">
              <Link
                href="/accounts"
                className="font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground"
              >
                Sync Instagram
              </Link>
              <Link
                href="/analytics?tab=reconcile&range=all"
                className="font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground"
              >
                Link Post to Script
              </Link>
            </div>
          </div>
        )}

        {item.needsReApproval && (
          <div className="rounded-lg border border-amber-400/70 bg-amber-50/60 p-3 text-xs text-amber-950 flex items-start gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            <span>
              Publishing content was edited after prior approval. Your planned slot is preserved; open in Studio to review and re-approve.
            </span>
          </div>
        )}

        {(hookPreview || captionPreview) && (
          <div className="flex flex-col gap-3">
            {hookPreview && (
              <div className="rounded-lg border p-3 text-xs flex flex-col gap-1">
                <span className="font-medium text-muted-foreground">
                  {item.scriptPackage ? "Hook (Beat 1)" : item.hook ? "Hook" : "Core Idea"}
                </span>
                <p className="text-foreground leading-relaxed whitespace-pre-wrap line-clamp-4">
                  {hookPreview}
                </p>
              </div>
            )}

            {captionPreview && (
              <div className="rounded-lg border p-3 text-xs flex flex-col gap-1">
                <span className="font-medium text-muted-foreground">Caption Preview</span>
                <p className="text-foreground leading-relaxed whitespace-pre-wrap line-clamp-4">
                  {captionPreview}
                </p>
              </div>
            )}
          </div>
        )}

        {item.sourceContext?.experiment && (
          <div className="rounded-lg border border-amber-300/70 bg-amber-50/50 p-3 text-xs flex flex-col gap-2 dark:border-amber-800 dark:bg-amber-950/25">
            <span className="font-medium text-foreground">
              Preserved Experiment Hypothesis
            </span>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-muted-foreground">
                What to test
              </span>
              <p className="text-foreground leading-relaxed">
                {item.sourceContext.experiment.whatToChangeOrTest}
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-muted-foreground">
                What to observe
              </span>
              <p className="text-foreground leading-relaxed">
                {item.sourceContext.experiment.whatToObserve}
              </p>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {item.sourceContext.experiment.disclaimer}
            </p>
          </div>
        )}

        {item.sourceKind === "recommendation" && item.sourceContext && (
          <div className="rounded-lg bg-muted p-3 text-xs flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground flex items-center gap-1.5">
                <MessageSquareQuote className="size-3.5 text-muted-foreground" />
                Preserved Audience Evidence
              </span>
              <div className="flex items-center gap-1">
                {item.sourceContext.demandStrength !== null &&
                  item.sourceContext.demandStrength !== undefined && (
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                      demand {item.sourceContext.demandStrength}
                    </Badge>
                  )}
                {item.sourceContext.businessRelevance !== null &&
                  item.sourceContext.businessRelevance !== undefined && (
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                      relevance {item.sourceContext.businessRelevance}
                    </Badge>
                  )}
              </div>
            </div>

            {item.sourceContext.evidenceBasis && (
              <p className="text-muted-foreground leading-relaxed">
                {item.sourceContext.evidenceBasis}
              </p>
            )}

            {item.sourceContext.evidence[0]?.representativeComments[0] && (
              <div className="rounded border bg-background/80 p-2 text-[11px] text-muted-foreground">
                <span className="font-mono text-foreground mr-1.5">
                  @{item.sourceContext.evidence[0].representativeComments[0].authorUsername ?? "audience"}
                </span>
                “{item.sourceContext.evidence[0].representativeComments[0].text}”
              </div>
            )}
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

        <div className="mt-auto border-t pt-4 flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Link href={getStudioHref(item)} className="flex-1 min-w-36">
              <Button type="button" size="sm" className="w-full" disabled={isBusy}>
                Open in Studio
                <ArrowUpRight />
              </Button>
            </Link>

            {!isRejected && !isPublished && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isBusy}
                onClick={() => onOpenPlanDialog(item)}
              >
                <CalendarClock />
                {isPlanned ? "Reschedule" : "Plan Date"}
              </Button>
            )}
          </div>

          {!isRejected && !isPublished && isPlanned && (
            <div className="rounded-lg border p-2.5 flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                Clears planned date without deleting draft
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={isBusy}
                onClick={() => void handleUnschedule()}
              >
                {busyAction === "unschedule" ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Clearing…
                  </>
                ) : (
                  <>
                    <CalendarOff />
                    Unschedule
                  </>
                )}
              </Button>
            </div>
          )}

          {!isRejected && !isPublished && (
            <div className="rounded-lg border border-destructive/30 p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  Removes from active planning &amp; clears planned date; draft stays recoverable
                </span>
                {!confirmReject && (
                  <Button
                    type="button"
                    size="xs"
                    variant="destructive"
                    disabled={isBusy}
                    onClick={() => setConfirmReject(true)}
                  >
                    <Archive />
                    Reject / Archive
                  </Button>
                )}
              </div>

              {confirmReject && (
                <div className="flex items-center justify-end gap-2 pt-1 border-t">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={isBusy}
                    onClick={() => setConfirmReject(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="destructive"
                    disabled={isBusy}
                    onClick={() => void handleReject()}
                  >
                    {busyAction === "reject" ? (
                      <>
                        <Loader2 className="animate-spin" />
                        Archiving…
                      </>
                    ) : (
                      "Confirm Archive"
                    )}
                  </Button>
                </div>
              )}
            </div>
          )}

          {isRejected && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isBusy}
              onClick={() => void handleRestore()}
            >
              {busyAction === "restore" ? (
                <>
                  <Loader2 className="animate-spin" />
                  Restoring…
                </>
              ) : (
                <>
                  <RotateCcw />
                  Restore Draft
                </>
              )}
            </Button>
          )}
        </div>
      </aside>
    </div>
  );
}
