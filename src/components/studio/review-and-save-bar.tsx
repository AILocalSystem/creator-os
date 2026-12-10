"use client";

import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Loader2,
  MessageSquareWarning,
  RotateCcw,
  Save,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ReviewStatusBadge,
  SourceKindBadge,
} from "@/components/studio/studio-status-badges";
import type { StudioReviewStatus, StudioSourceKind } from "@/lib/studio/constants";

function formatUtcSavedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(date) + " UTC"
  );
}

export function ReviewAndSaveBar({
  status,
  reviewStatus,
  sourceKind,
  accountUsername,
  updatedAt,
  isDirty,
  hasScriptPackage,
  busyAction,
  onSaveDraft,
  onRestoreLastSaved,
  onSetReview,
}: {
  status: string;
  reviewStatus: StudioReviewStatus;
  sourceKind: StudioSourceKind;
  accountUsername: string | null;
  updatedAt: string;
  isDirty: boolean;
  hasScriptPackage: boolean;
  busyAction: string | null;
  onSaveDraft: () => void;
  onRestoreLastSaved: () => void;
  onSetReview: (decision: "approve" | "request_changes") => void;
}) {
  const isBusy = busyAction !== null;

  return (
    <div className="rounded-xl border bg-card p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/studio">
            <Button type="button" size="sm" variant="ghost" className="px-2">
              <ArrowLeft />
              Content Studio
            </Button>
          </Link>

          <SourceKindBadge sourceKind={sourceKind} />
          <Badge variant="outline" className="capitalize">
            {status.replaceAll("_", " ")}
          </Badge>
          <ReviewStatusBadge reviewStatus={reviewStatus} />
          {accountUsername && (
            <Badge variant="outline" className="font-mono">
              @{accountUsername}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDirty ? (
            <Badge
              variant="outline"
              className="border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
            >
              Unsaved changes
            </Badge>
          ) : (
            <span className="text-xs text-muted-foreground">
              Saved {formatUtcSavedTime(updatedAt)}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={!isDirty || isBusy}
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
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={reviewStatus === "approved" ? "secondary" : "outline"}
            disabled={!hasScriptPackage || isDirty || isBusy || reviewStatus === "approved"}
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
            disabled={!hasScriptPackage || isDirty || isBusy}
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

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Human review only — publishing stays outside Phase 3.</span>
        {isDirty && hasScriptPackage && (
          <span className="text-amber-800 dark:text-amber-300">
            Save draft changes before approving or requesting changes.
          </span>
        )}
      </div>
    </div>
  );
}
