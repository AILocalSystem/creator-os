"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, PencilLine, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  STUDIO_REVIEW_STATUS_LABELS,
  type StudioReviewStatus,
  type StudioSourceKind,
} from "@/lib/studio/constants";
import type { StudioContentItem, StudioErrorCode } from "@/lib/studio/schema";

export function SourceKindBadge({ sourceKind }: { sourceKind: StudioSourceKind }) {
  if (sourceKind === "recommendation") {
    return (
      <Badge
        variant="outline"
        className="border-indigo-300 bg-indigo-50/70 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
      >
        From Recommendation
      </Badge>
    );
  }
  return <Badge variant="outline">Manual Topic</Badge>;
}

export function ReviewStatusBadge({ reviewStatus }: { reviewStatus: StudioReviewStatus }) {
  const label = STUDIO_REVIEW_STATUS_LABELS[reviewStatus];
  if (reviewStatus === "approved") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
      >
        <CheckCircle2 />
        {label}
      </Badge>
    );
  }
  if (reviewStatus === "changes_requested") {
    return (
      <Badge
        variant="outline"
        className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
      >
        <AlertTriangle />
        {label}
      </Badge>
    );
  }
  if (reviewStatus === "in_review") {
    return <Badge variant="secondary">{label}</Badge>;
  }
  return <Badge variant="outline">{label}</Badge>;
}

export function ScriptPackageOriginBadge({ item }: { item: StudioContentItem }) {
  if (!item.scriptPackage) {
    return (
      <Badge variant="secondary">
        Saved Idea — Ready to Script
      </Badge>
    );
  }

  const editedSections = item.scriptPackage.sections.filter((s) => s.source === "edited").length;
  const assetsEdited = item.publishingAssets?.source === "edited";

  if (editedSections > 0) {
    return (
      <Badge variant="outline">
        <PencilLine />
        Edited ({editedSections}/6 sections)
      </Badge>
    );
  }

  if (assetsEdited) {
    return (
      <Badge variant="outline">
        <PencilLine />
        AI Script · Edited Assets
      </Badge>
    );
  }

  return (
    <Badge variant="outline">
      <Sparkles />
      AI Generated
    </Badge>
  );
}

export function StudioErrorBanner({
  error,
  code,
  onDismiss,
  extraAction,
}: {
  error: string;
  code?: StudioErrorCode;
  onDismiss?: () => void;
  extraAction?: ReactNode;
}) {
  const isQuota = code === "quota_exceeded";

  return (
    <div
      role="alert"
      className={
        isQuota
          ? "rounded-lg border border-amber-500/50 bg-amber-50/70 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-200"
          : "rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-sm text-destructive"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4 shrink-0" />
            <span>
              {isQuota
                ? "Gemini quota or rate limit reached"
                : code === "conflict"
                ? "Draft updated elsewhere"
                : code === "invalid_output"
                ? "AI output failed validation"
                : "Could not complete Studio action"}
            </span>
          </div>
          <p className="text-xs opacity-90">
            {isQuota
              ? `${error} Your entered text and any saved progress are preserved — retry shortly.`
              : error}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {extraAction}
          {onDismiss && (
            <Button type="button" size="xs" variant="ghost" onClick={onDismiss}>
              Dismiss
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
