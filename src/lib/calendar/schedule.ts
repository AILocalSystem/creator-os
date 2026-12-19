import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  resolveRestoreFromRejectedPatch,
  resolveStatusOnPlan,
  resolveStatusOnUnschedule,
} from "@/lib/calendar/lifecycle";
import {
  DEFAULT_CREATOR_TIMEZONE,
  addDaysToDateKey,
  assertAllowlistedTimezone,
  assertFuturePlannedDate,
  toZonedDateKey,
  toZonedTimeKey,
  zonedDateTimeToUtc,
  type CreatorTimezone,
} from "@/lib/calendar/timezone";
import {
  PLANNER_CONTENT_FORMATS,
  createDefaultStudioBrief,
  type PlannerContentFormat,
} from "@/lib/studio/constants";
import { toStudioContentItem, type StudioContentItem } from "@/lib/studio/generate-content";

export type CalendarMutationErrorCode =
  | "validation_error"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rejected_immutable";

export interface CalendarConflictSummary {
  id: string;
  title: string;
  status: string;
  reviewStatus: string;
  plannedFor: string;
  plannedDateKey: string;
  plannedTime: string;
  reason: "same_day" | "near_time";
  diffMinutes: number;
}

export type PlanMasterContentResult =
  | {
      ok: true;
      item: StudioContentItem;
      transition: "scheduled" | "planned_tentative" | "rescheduled";
      conflicts: CalendarConflictSummary[];
    }
  | {
      ok: false;
      error: string;
      code: CalendarMutationErrorCode;
      latestUpdatedAt?: string;
    };

export type UnscheduleMasterContentResult =
  | {
      ok: true;
      item: StudioContentItem;
      previousStatus: string;
      nextStatus: string;
    }
  | {
      ok: false;
      error: string;
      code: CalendarMutationErrorCode;
      latestUpdatedAt?: string;
    };

export type RejectOrRestoreMasterContentResult =
  | { ok: true; item: StudioContentItem }
  | {
      ok: false;
      error: string;
      code: CalendarMutationErrorCode;
      latestUpdatedAt?: string;
    };

export type CreateQuickCalendarIdeaResult =
  | {
      ok: true;
      id: string;
      item: StudioContentItem;
      conflicts: CalendarConflictSummary[];
    }
  | {
      ok: false;
      error: string;
      code: CalendarMutationErrorCode;
    };

export interface PlanMasterContentInput {
  date: string;
  time: string;
  timezone?: string | null;
  seriesOrCampaign?: string | null;
  contentPillar?: string | null;
  expectedUpdatedAt?: string | Date | null;
  now?: Date;
}

export interface CreateQuickCalendarIdeaInput {
  title: string;
  topic?: string | null;
  format?: PlannerContentFormat;
  contentPillar?: string | null;
  seriesOrCampaign?: string | null;
  plannedSlot?: {
    date: string;
    time: string;
    timezone?: string | null;
  } | null;
  now?: Date;
}

const NEAR_TIME_WINDOW_MINUTES = 30;

async function detectPlanningConflicts(
  tx: Prisma.TransactionClient,
  params: {
    accountId: string;
    excludeMasterContentId: string;
    plannedUtc: Date;
    timezone: CreatorTimezone;
  }
): Promise<CalendarConflictSummary[]> {
  const targetDateKey = toZonedDateKey(params.plannedUtc, params.timezone);
  const prevDayUtc = zonedDateTimeToUtc(
    addDaysToDateKey(targetDateKey, -1),
    "00:00",
    params.timezone
  );
  const nextDayEndUtc = zonedDateTimeToUtc(
    addDaysToDateKey(targetDateKey, 2),
    "00:00",
    params.timezone
  );

  const candidates = await tx.masterContent.findMany({
    where: {
      accountId: params.accountId,
      id: { not: params.excludeMasterContentId },
      status: { not: "rejected" },
      plannedFor: {
        gte: prevDayUtc,
        lte: nextDayEndUtc,
      },
    },
    select: {
      id: true,
      title: true,
      status: true,
      reviewStatus: true,
      plannedFor: true,
      plannedTimezone: true,
    },
    orderBy: { plannedFor: "asc" },
  });

  const conflicts: CalendarConflictSummary[] = [];
  for (const row of candidates) {
    if (!row.plannedFor) continue;
    const rowTz = row.plannedTimezone ?? params.timezone;
    const rowDateKey = toZonedDateKey(row.plannedFor, rowTz);
    const diffMinutes = Math.round(
      Math.abs(row.plannedFor.getTime() - params.plannedUtc.getTime()) / 60_000
    );

    if (diffMinutes <= NEAR_TIME_WINDOW_MINUTES) {
      conflicts.push({
        id: row.id,
        title: row.title,
        status: row.status,
        reviewStatus: row.reviewStatus,
        plannedFor: row.plannedFor.toISOString(),
        plannedDateKey: rowDateKey,
        plannedTime: toZonedTimeKey(row.plannedFor, rowTz),
        reason: "near_time",
        diffMinutes,
      });
    } else if (rowDateKey === targetDateKey) {
      conflicts.push({
        id: row.id,
        title: row.title,
        status: row.status,
        reviewStatus: row.reviewStatus,
        plannedFor: row.plannedFor.toISOString(),
        plannedDateKey: rowDateKey,
        plannedTime: toZonedTimeKey(row.plannedFor, rowTz),
        reason: "same_day",
        diffMinutes,
      });
    }
  }

  return conflicts.sort((a, b) => a.diffMinutes - b.diffMinutes);
}

function isOptimisticConflict(
  existingUpdatedAt: Date,
  expectedUpdatedAt?: string | Date | null
): boolean {
  if (!expectedUpdatedAt) return false;
  const expectedMs =
    expectedUpdatedAt instanceof Date
      ? expectedUpdatedAt.getTime()
      : new Date(expectedUpdatedAt).getTime();
  return !Number.isFinite(expectedMs) || expectedMs !== existingUpdatedAt.getTime();
}

export async function planMasterContent(
  masterContentId: string,
  scopedAccountIds: readonly string[],
  input: PlanMasterContentInput
): Promise<PlanMasterContentResult> {
  if (scopedAccountIds.length === 0) {
    return {
      ok: false,
      error: "No active workspace account is available in scope.",
      code: "forbidden",
    };
  }

  let timezone: CreatorTimezone;
  let plannedUtc: Date;
  const now = input.now ?? new Date();
  try {
    timezone = assertAllowlistedTimezone(input.timezone ?? DEFAULT_CREATOR_TIMEZONE);
    plannedUtc = zonedDateTimeToUtc(input.date, input.time, timezone);
    assertFuturePlannedDate(plannedUtc, now);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid planned date/time",
      code: "validation_error",
    };
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.masterContent.findFirst({
      where: {
        id: masterContentId,
        accountId: { in: [...scopedAccountIds] },
      },
    });

    if (!existing) {
      return {
        ok: false,
        error: "Content item not found in the active workspace scope.",
        code: "not_found",
      };
    }

    if (isOptimisticConflict(existing.updatedAt, input.expectedUpdatedAt)) {
      return {
        ok: false,
        error: "This item has newer saved changes. Reload before updating its planned slot.",
        code: "conflict",
        latestUpdatedAt: existing.updatedAt.toISOString(),
      };
    }

    if (existing.status === "rejected") {
      return {
        ok: false,
        error: "Restore this rejected item before planning a calendar slot.",
        code: "rejected_immutable",
      };
    }
    if (existing.status === "published") {
      return {
        ok: false,
        error: "Published content cannot be replanned.",
        code: "validation_error",
      };
    }

    const nextStatus = resolveStatusOnPlan({
      status: existing.status,
      reviewStatus: existing.reviewStatus,
    });
    const transition: "scheduled" | "planned_tentative" | "rescheduled" =
      existing.plannedFor !== null
        ? "rescheduled"
        : nextStatus === "scheduled"
          ? "scheduled"
          : "planned_tentative";

    const updated = await tx.masterContent.update({
      where: { id: existing.id },
      data: {
        plannedFor: plannedUtc,
        plannedTimezone: timezone,
        status: nextStatus,
        ...(input.seriesOrCampaign !== undefined
          ? { seriesOrCampaign: input.seriesOrCampaign?.trim() || null }
          : {}),
        ...(input.contentPillar !== undefined
          ? { contentPillar: input.contentPillar?.trim() || null }
          : {}),
      },
    });

    const conflicts = await detectPlanningConflicts(tx, {
      accountId: existing.accountId,
      excludeMasterContentId: existing.id,
      plannedUtc,
      timezone,
    });

    return {
      ok: true,
      item: toStudioContentItem(updated),
      transition,
      conflicts,
    };
  });
}

export async function unscheduleMasterContent(
  masterContentId: string,
  scopedAccountIds: readonly string[],
  expectedUpdatedAt?: string | Date | null
): Promise<UnscheduleMasterContentResult> {
  if (scopedAccountIds.length === 0) {
    return {
      ok: false,
      error: "No active workspace account is available in scope.",
      code: "forbidden",
    };
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.masterContent.findFirst({
      where: {
        id: masterContentId,
        accountId: { in: [...scopedAccountIds] },
      },
    });

    if (!existing) {
      return {
        ok: false,
        error: "Content item not found in the active workspace scope.",
        code: "not_found",
      };
    }

    if (isOptimisticConflict(existing.updatedAt, expectedUpdatedAt)) {
      return {
        ok: false,
        error: "This item has newer saved changes. Reload before unscheduling.",
        code: "conflict",
        latestUpdatedAt: existing.updatedAt.toISOString(),
      };
    }

    if (existing.status === "rejected") {
      return {
        ok: false,
        error: "Rejected items are already archived and unscheduled.",
        code: "rejected_immutable",
      };
    }
    if (existing.status === "published") {
      return {
        ok: false,
        error: "Published content cannot be unscheduled.",
        code: "validation_error",
      };
    }

    const previousStatus = existing.status;
    const nextStatus = resolveStatusOnUnschedule({
      status: existing.status,
      reviewStatus: existing.reviewStatus,
    });

    const updated = await tx.masterContent.update({
      where: { id: existing.id },
      data: {
        plannedFor: null,
        plannedTimezone: null,
        status: nextStatus,
      },
    });

    return {
      ok: true,
      item: toStudioContentItem(updated),
      previousStatus,
      nextStatus,
    };
  });
}

export async function rejectMasterContent(
  masterContentId: string,
  scopedAccountIds: readonly string[],
  expectedUpdatedAt?: string | Date | null
): Promise<RejectOrRestoreMasterContentResult> {
  if (scopedAccountIds.length === 0) {
    return {
      ok: false,
      error: "No active workspace account is available in scope.",
      code: "forbidden",
    };
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.masterContent.findFirst({
      where: {
        id: masterContentId,
        accountId: { in: [...scopedAccountIds] },
      },
    });

    if (!existing) {
      return {
        ok: false,
        error: "Content item not found in the active workspace scope.",
        code: "not_found",
      };
    }

    if (isOptimisticConflict(existing.updatedAt, expectedUpdatedAt)) {
      return {
        ok: false,
        error: "This item has newer saved changes. Reload before archiving.",
        code: "conflict",
        latestUpdatedAt: existing.updatedAt.toISOString(),
      };
    }

    if (existing.status === "published") {
      return {
        ok: false,
        error: "Published content cannot be rejected.",
        code: "validation_error",
      };
    }

    const updated = await tx.masterContent.update({
      where: { id: existing.id },
      data: {
        plannedFor: null,
        plannedTimezone: null,
        status: "rejected",
      },
    });

    return {
      ok: true,
      item: toStudioContentItem(updated),
    };
  });
}

export async function restoreMasterContent(
  masterContentId: string,
  scopedAccountIds: readonly string[]
): Promise<RejectOrRestoreMasterContentResult> {
  if (scopedAccountIds.length === 0) {
    return {
      ok: false,
      error: "No active workspace account is available in scope.",
      code: "forbidden",
    };
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.masterContent.findFirst({
      where: {
        id: masterContentId,
        accountId: { in: [...scopedAccountIds] },
      },
    });

    if (!existing) {
      return {
        ok: false,
        error: "Content item not found in the active workspace scope.",
        code: "not_found",
      };
    }

    if (existing.status !== "rejected") {
      return {
        ok: false,
        error: "Only rejected items can be restored.",
        code: "validation_error",
      };
    }

    const restorePatch = resolveRestoreFromRejectedPatch({
      scriptPackageJson: existing.scriptPackageJson,
      script: existing.script,
    });

    const updated = await tx.masterContent.update({
      where: { id: existing.id },
      data: restorePatch,
    });

    return {
      ok: true,
      item: toStudioContentItem(updated),
    };
  });
}

export async function createQuickCalendarIdea(
  accountId: string,
  scopedAccountIds: readonly string[],
  input: CreateQuickCalendarIdeaInput
): Promise<CreateQuickCalendarIdeaResult> {
  if (scopedAccountIds.length === 0 || !scopedAccountIds.includes(accountId)) {
    return {
      ok: false,
      error: "Selected account is not available in the active workspace scope.",
      code: "forbidden",
    };
  }

  const trimmedTitle = input.title?.trim() ?? "";
  if (trimmedTitle.length < 2 || trimmedTitle.length > 160) {
    return {
      ok: false,
      error: "Title must be between 2 and 160 characters.",
      code: "validation_error",
    };
  }

  const format: PlannerContentFormat =
    input.format && (PLANNER_CONTENT_FORMATS as readonly string[]).includes(input.format)
      ? input.format
      : "talking_head_reel";

  let plannedUtc: Date | null = null;
  let timezone: CreatorTimezone | null = null;
  if (input.plannedSlot) {
    const now = input.now ?? new Date();
    try {
      timezone = assertAllowlistedTimezone(
        input.plannedSlot.timezone ?? DEFAULT_CREATOR_TIMEZONE
      );
      plannedUtc = zonedDateTimeToUtc(
        input.plannedSlot.date,
        input.plannedSlot.time,
        timezone
      );
      assertFuturePlannedDate(plannedUtc, now);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid planned date/time",
        code: "validation_error",
      };
    }
  }

  return db.$transaction(async (tx) => {
    const account = await tx.account.findUnique({
      where: { id: accountId },
      select: { id: true },
    });
    if (!account) {
      return {
        ok: false,
        error: "Selected account does not exist.",
        code: "forbidden",
      };
    }

    const created = await tx.masterContent.create({
      data: {
        accountId,
        title: trimmedTitle,
        topic: input.topic?.trim() || trimmedTitle,
        contentPillar: input.contentPillar?.trim() || null,
        seriesOrCampaign: input.seriesOrCampaign?.trim() || null,
        format,
        status: "idea",
        reviewStatus: "not_started",
        sourceKind: "manual",
        briefJson: JSON.stringify(createDefaultStudioBrief()),
        plannedFor: plannedUtc,
        plannedTimezone: timezone,
      },
    });

    const conflicts =
      plannedUtc && timezone
        ? await detectPlanningConflicts(tx, {
            accountId,
            excludeMasterContentId: created.id,
            plannedUtc,
            timezone,
          })
        : [];

    return {
      ok: true,
      id: created.id,
      item: toStudioContentItem(created),
      conflicts,
    };
  });
}
