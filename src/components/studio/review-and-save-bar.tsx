"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  Check,
  Loader2,
  MessageSquareWarning,
  RotateCcw,
  Save,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  PlanSlotDialog,
  type PlanSlotSuccessPayload,
} from "@/components/calendar/plan-slot-dialog";
import {
  CalendarDisplayStateBadge,
  PipelineStatusBadge,
  ReviewStatusBadge,
  SourceKindBadge,
} from "@/components/studio/studio-status-badges";
import { getCalendarDisplayState } from "@/lib/calendar/lifecycle";
import {
  DEFAULT_CREATOR_TIMEZONE,
  formatZonedDateTime,
} from "@/lib/calendar/timezone";
import { formatIstTimestamp } from "@/lib/display";
import type { StudioContentItem } from "@/lib/studio/schema";

export function ReviewAndSaveBar({
  savedItem,
  accountUsername,
  isDirty,
  busyAction,
  onSaveDraft,
  onRestoreLastSaved,
  onSetReview,
  onPlanSuccess,
  onUnschedule,
}: {
  savedItem: StudioContentItem;
  accountUsername: string | null;
  isDirty: boolean;
  busyAction: string | null;
  onSaveDraft: () => void;
  onRestoreLastSaved: () => void;
  onSetReview: (decision: "approve" | "request_changes") => void;
  onPlanSuccess: (result: PlanSlotSuccessPayload) => void;
  onUnschedule: () => void;
}) {
  const [isPlanDialogOpen, setIsPlanDialogOpen] = useState(false);
  const isBusy = busyAction !== null;
  const hasScriptPackage = Boolean(savedItem.scriptPackage);
  const isRejected = savedItem.status === "rejected";
  const isPublished = savedItem.status === "published";
  const isApprovedOrScheduled =
    !isPublished &&
    (savedItem.reviewStatus === "approved" ||
      savedItem.status === "ready" ||
      savedItem.status === "scheduled");

  const displayState = getCalendarDisplayState({
    status: savedItem.status,
    reviewStatus: savedItem.reviewStatus,
    reviewedAt: savedItem.reviewedAt,
    plannedFor: savedItem.plannedFor,
  });

  const plannedSlotLabel = savedItem.plannedFor
    ? formatZonedDateTime(
        savedItem.plannedFor,
        savedItem.plannedTimezone ?? DEFAULT_CREATOR_TIMEZONE
      )
    : null;

  return (
    <>
      <div className="rounded-xl border bg-card p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/studio">
              <Button type="button" size="sm" variant="ghost" className="px-2">
                <ArrowLeft />
                Content Studio
              </Button>
            </Link>

            <Link href="/studio/calendar">
              <Button type="button" size="sm" variant="ghost" className="px-2">
                <CalendarDays />
                Calendar
              </Button>
            </Link>

            <SourceKindBadge sourceKind={savedItem.sourceKind} />
            <PipelineStatusBadge status={savedItem.status} />
            <CalendarDisplayStateBadge displayState={displayState} />
            <ReviewStatusBadge reviewStatus={savedItem.reviewStatus} />
            {accountUsername && (
              <Badge variant="outline" className="font-mono">
                @{accountUsername}
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {plannedSlotLabel && (
              <Badge variant="outline" className="font-mono gap-1.5">
                <CalendarClock className="size-3" />
                {plannedSlotLabel}
              </Badge>
            )}

            {isDirty ? (
              <Badge
                variant="outline"
                className="border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                Unsaved changes
              </Badge>
            ) : (
              <span className="text-xs text-muted-foreground">
                Saved {formatIstTimestamp(savedItem.updatedAt) ?? savedItem.updatedAt}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!isDirty || isBusy || isRejected || isPublished}
              onClick={onSaveDraft}
            >
              {busyAction === "save" ? (
                <>
                  <Loader2 className="animate-spin" />
                  Saving Draft…
                </>
              ) : (
                <>
                  <Save />
                  Save Draft
                </>
              )}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!isDirty || isBusy}
              onClick={onRestoreLastSaved}
            >
              <RotateCcw />
              Restore Last Saved
            </Button>

            {!isRejected && !isPublished && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isDirty || isBusy}
                onClick={() => setIsPlanDialogOpen(true)}
              >
                <CalendarClock />
                {plannedSlotLabel ? "Reschedule" : "Plan Slot"}
              </Button>
            )}

            {!isRejected && !isPublished && plannedSlotLabel && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={isDirty || isBusy}
                onClick={onUnschedule}
              >
                {busyAction === "unschedule" ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Clearing Slot…
                  </>
                ) : (
                  <>
                    <CalendarOff />
                    Unschedule
                  </>
                )}
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={savedItem.reviewStatus === "approved" ? "secondary" : "outline"}
              disabled={
                !hasScriptPackage ||
                isDirty ||
                isBusy ||
                isRejected ||
                isPublished ||
                savedItem.reviewStatus === "approved"
              }
              onClick={() => onSetReview("approve")}
            >
              {busyAction === "approve" ? (
                <>
                  <Loader2 className="animate-spin" />
                  Approving…
                </>
              ) : (
                <>
                  <Check />
                  Approve Script
                </>
              )}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!hasScriptPackage || isDirty || isBusy || isRejected || isPublished}
              onClick={() => onSetReview("request_changes")}
            >
              {busyAction === "request_changes" ? (
                <>
                  <Loader2 className="animate-spin" />
                  Updating…
                </>
              ) : (
                <>
                  <MessageSquareWarning />
                  Request Changes
                </>
              )}
            </Button>
          </div>
        </div>

        {isApprovedOrScheduled && (
          <>
            <div
              role="note"
              className="rounded-lg border border-amber-400/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 flex items-start gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span>
                <strong>Post-approval edit rule:</strong> Modifying script sections, regenerating the script/section/caption, or editing publishing assets resets review status to{" "}
                <strong>In Review</strong>
                {plannedSlotLabel
                  ? ` (Planned · Needs Re-Approval on the calendar), while keeping your planned slot (${plannedSlotLabel}) intact.`
                  : " until re-approved."}
              </span>
            </div>

            <div className="rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs flex flex-col gap-1.5">
              <div className="font-semibold text-foreground">
                Published this on Instagram?
              </div>
              <ol className="list-decimal pl-4 space-y-1 text-muted-foreground">
                <li>Publish manually on Instagram.</li>
                <li>
                  <Link
                    href="/accounts"
                    className="font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground"
                  >
                    Sync latest Instagram posts
                  </Link>
                </li>
                <li>
                  <Link
                    href="/analytics?tab=reconcile&range=all"
                    className="font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground"
                  >
                    Link published post to this script
                  </Link>
                </li>
                <li>View results and learn from performance.</li>
              </ol>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            Human review &amp; editorial planning only — Creator OS never auto-publishes.
          </span>
          {isDirty && (
            <span className="text-amber-800 dark:text-amber-300">
              Save or restore draft changes before planning, approving, or requesting changes.
            </span>
          )}
        </div>
      </div>

      <PlanSlotDialog
        open={isPlanDialogOpen}
        onOpenChange={setIsPlanDialogOpen}
        item={savedItem}
        onSuccess={onPlanSuccess}
      />
    </>
  );
}
