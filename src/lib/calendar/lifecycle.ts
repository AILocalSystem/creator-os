// Pure, client-safe Phase 4 MasterContent planning & approval lifecycle rules.
// Never import `@/lib/db`, `@/lib/env`, or `@prisma/client` here.
import type { CalendarDisplayState, StudioReviewStatus } from "@/lib/studio/constants";

export type { CalendarDisplayState };

export interface LifecycleStatusSubject {
  status: string;
  reviewStatus: string;
}

export interface ReviewDecisionSubject {
  plannedFor: Date | string | null;
  plannedTimezone: string | null;
}

export interface PostApprovalEditSubject {
  status: string;
  reviewStatus: string;
  plannedFor?: Date | string | null;
  plannedTimezone?: string | null;
}

export interface RestoreRejectedSubject {
  scriptPackageJson: string | null;
  script: string | null;
}

export interface CalendarDisplayStateSubject {
  status: string;
  reviewStatus: string;
  reviewedAt: Date | string | null;
  plannedFor: Date | string | null;
}

/**
 * Resolves `MasterContent.status` when assigning or updating `plannedFor`.
 * Only `approved` items transition to `"scheduled"`; all other active items
 * preserve their current status as a tentative calendar plan.
 */
export function resolveStatusOnPlan(existing: LifecycleStatusSubject): string {
  if (existing.status === "rejected" || existing.status === "published") {
    throw new Error(`Cannot plan a ${existing.status} content item.`);
  }
  if (existing.reviewStatus === "approved") {
    return "scheduled";
  }
  return existing.status;
}

/**
 * Resolves `MasterContent.status` when clearing `plannedFor` (`Unschedule`).
 * Approved items revert from `"scheduled"` to `"ready"`; unapproved items keep
 * their exact creative/review status without deleting any content.
 */
export function resolveStatusOnUnschedule(existing: LifecycleStatusSubject): string {
  if (existing.status === "rejected" || existing.status === "published") {
    throw new Error(`Cannot unschedule a ${existing.status} content item.`);
  }
  if (existing.reviewStatus === "approved") {
    return "ready";
  }
  return existing.status;
}

/**
 * Computes the DB patch for human review decisions (`approve` | `request_changes`),
 * strictly preserving any existing `plannedFor` / `plannedTimezone` slot.
 * `reviewedAt` tracks the timestamp of the most recent successful approval only.
 */
export function resolveReviewDecisionPatch(
  existing: ReviewDecisionSubject,
  decision: "approve" | "request_changes",
  now: Date = new Date()
): {
  reviewStatus: Extract<StudioReviewStatus, "approved" | "changes_requested">;
  status: string;
  reviewedAt?: Date;
} {
  if (decision === "approve") {
    const hasPlannedSlot = existing.plannedFor !== null && existing.plannedFor !== undefined;
    return {
      reviewStatus: "approved",
      status: hasPlannedSlot ? "scheduled" : "ready",
      reviewedAt: now,
    };
  }

  return {
    reviewStatus: "changes_requested",
    status: "scripted",
  };
}

/**
 * Enforces the Phase 4 post-approval edit rule: modifying publishing content on
 * an `approved`, `ready`, or `scheduled` item returns it to `scripted` +
 * `in_review` while leaving `plannedFor`, `plannedTimezone`, and `reviewedAt`
 * intact so the calendar surfaces `Planned · Needs Re-Approval`.
 */
export function resolvePostApprovalEditPatch(
  existing: PostApprovalEditSubject,
  didPublishingContentChange: boolean
): {
  status: "scripted";
  reviewStatus: "in_review";
} | null {
  if (!didPublishingContentChange) {
    return null;
  }

  if (
    existing.reviewStatus === "approved" ||
    existing.status === "ready" ||
    existing.status === "scheduled"
  ) {
    return {
      status: "scripted",
      reviewStatus: "in_review",
    };
  }

  return null;
}

/**
 * Computes the restore patch for a `rejected` / archived item.
 * Scripted items return to `"scripted"` + `"in_review"` (requiring fresh review),
 * while unscripted ideas return to `"idea"` + `"not_started"`, always unplanned.
 */
export function resolveRestoreFromRejectedPatch(existing: RestoreRejectedSubject): {
  status: "scripted" | "idea";
  reviewStatus: "in_review" | "not_started";
  reviewedAt: null;
  plannedFor: null;
  plannedTimezone: null;
} {
  if (Boolean(existing.scriptPackageJson)) {
    return {
      status: "scripted",
      reviewStatus: "in_review",
      reviewedAt: null,
      plannedFor: null,
      plannedTimezone: null,
    };
  }

  return {
    status: "idea",
    reviewStatus: "not_started",
    reviewedAt: null,
    plannedFor: null,
    plannedTimezone: null,
  };
}

/**
 * Identifies items that were previously reviewed/approved (`reviewedAt !== null`)
 * and returned to `"in_review"` due to a post-approval edit.
 */
export function isNeedsReApproval(item: {
  status: string;
  reviewStatus: string;
  reviewedAt: Date | string | null;
}): boolean {
  if (item.status === "rejected" || item.status === "published") {
    return false;
  }
  return (
    item.reviewStatus === "in_review" &&
    item.reviewedAt !== null &&
    item.reviewedAt !== undefined
  );
}

/**
 * Derives the full user-facing Phase 4 calendar/pipeline display state from
 * orthogonal planning (`plannedFor`) and approval (`reviewStatus`, `reviewedAt`) fields.
 */
export function getCalendarDisplayState(
  item: CalendarDisplayStateSubject,
  now: Date = new Date()
): CalendarDisplayState {
  if (item.status === "rejected") {
    return "rejected";
  }
  if (item.status === "published") {
    return "published";
  }

  const hasPlannedFor = item.plannedFor !== null && item.plannedFor !== undefined;
  if (hasPlannedFor) {
    if (item.reviewStatus === "approved") {
      const plannedMs =
        item.plannedFor instanceof Date
          ? item.plannedFor.getTime()
          : new Date(item.plannedFor as string).getTime();
      if (Number.isFinite(plannedMs) && plannedMs < now.getTime()) {
        return "scheduled_overdue";
      }
      return "scheduled";
    }
    if (item.reviewStatus === "changes_requested") {
      return "planned_changes_requested";
    }
    if (item.reviewStatus === "in_review") {
      return item.reviewedAt !== null && item.reviewedAt !== undefined
        ? "planned_needs_reapproval"
        : "planned_in_review";
    }
    return "planned_idea";
  }

  if (item.reviewStatus === "approved" || item.status === "ready") {
    return "ready_unscheduled";
  }
  return "unplanned_draft";
}
