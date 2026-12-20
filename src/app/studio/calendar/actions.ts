"use server";

import { requireOwnerSession } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  createQuickCalendarIdea,
  planMasterContent,
  rejectMasterContent,
  restoreMasterContent,
  unscheduleMasterContent,
  type CreateQuickCalendarIdeaResult,
  type PlanMasterContentResult,
  type RejectOrRestoreMasterContentResult,
  type UnscheduleMasterContentResult,
} from "@/lib/calendar/schedule";
import {
  CalendarDateSchema,
  CalendarTimeSchema,
  DEFAULT_CREATOR_TIMEZONE,
  TimezoneAllowlistSchema,
} from "@/lib/calendar/timezone";
import { PLANNER_CONTENT_FORMATS } from "@/lib/studio/constants";

const PlanMasterContentSchema = z.object({
  masterContentId: z.string().trim().min(1, "Content ID is required"),
  date: CalendarDateSchema,
  time: CalendarTimeSchema,
  timezone: TimezoneAllowlistSchema.default(DEFAULT_CREATOR_TIMEZONE),
  seriesOrCampaign: z.string().trim().max(120).nullable().optional(),
  contentPillar: z.string().trim().max(80).nullable().optional(),
  expectedUpdatedAt: z.string().nullable().optional(),
});

const UnscheduleMasterContentSchema = z.object({
  masterContentId: z.string().trim().min(1, "Content ID is required"),
  expectedUpdatedAt: z.string().nullable().optional(),
});

const RejectMasterContentSchema = z.object({
  masterContentId: z.string().trim().min(1, "Content ID is required"),
  expectedUpdatedAt: z.string().nullable().optional(),
});

const RestoreMasterContentSchema = z.object({
  masterContentId: z.string().trim().min(1, "Content ID is required"),
});

const CreateQuickCalendarIdeaSchema = z.object({
  accountId: z.string().trim().min(1, "Account ID is required"),
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(160),
  topic: z.string().trim().max(240).nullable().optional(),
  format: z.enum(PLANNER_CONTENT_FORMATS).default("talking_head_reel"),
  contentPillar: z.string().trim().max(80).nullable().optional(),
  seriesOrCampaign: z.string().trim().max(120).nullable().optional(),
  plannedSlot: z
    .object({
      date: CalendarDateSchema,
      time: CalendarTimeSchema,
      timezone: TimezoneAllowlistSchema.default(DEFAULT_CREATOR_TIMEZONE),
    })
    .nullable()
    .optional(),
});

function revalidateStudioPaths(masterContentId?: string) {
  try {
    revalidatePath("/studio");
    revalidatePath("/studio/calendar");
    if (masterContentId) {
      revalidatePath(`/studio/${masterContentId}`);
    }
    revalidatePath("/content");
  } catch {
    // No Next.js request store when invoked directly in unit tests.
  }
}

export async function planMasterContentAction(
  input: z.input<typeof PlanMasterContentSchema>
): Promise<PlanMasterContentResult> {
  await requireOwnerSession();
  const parsed = PlanMasterContentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid planned slot payload",
      code: "validation_error",
    };
  }

  const scope = await getServerDataScope();
  const result = await planMasterContent(
    parsed.data.masterContentId,
    scope.scopedAccountIds,
    {
      date: parsed.data.date,
      time: parsed.data.time,
      timezone: parsed.data.timezone,
      seriesOrCampaign: parsed.data.seriesOrCampaign,
      contentPillar: parsed.data.contentPillar,
      expectedUpdatedAt: parsed.data.expectedUpdatedAt,
    }
  );
  if (result.ok) {
    revalidateStudioPaths(result.item.id);
  }
  return result;
}

export async function unscheduleMasterContentAction(
  input: z.input<typeof UnscheduleMasterContentSchema>
): Promise<UnscheduleMasterContentResult> {
  await requireOwnerSession();
  const parsed = UnscheduleMasterContentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid unschedule payload",
      code: "validation_error",
    };
  }

  const scope = await getServerDataScope();
  const result = await unscheduleMasterContent(
    parsed.data.masterContentId,
    scope.scopedAccountIds,
    parsed.data.expectedUpdatedAt
  );
  if (result.ok) {
    revalidateStudioPaths(result.item.id);
  }
  return result;
}

export async function rejectMasterContentAction(
  input: z.input<typeof RejectMasterContentSchema>
): Promise<RejectOrRestoreMasterContentResult> {
  await requireOwnerSession();
  const parsed = RejectMasterContentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid archive payload",
      code: "validation_error",
    };
  }

  const scope = await getServerDataScope();
  const result = await rejectMasterContent(
    parsed.data.masterContentId,
    scope.scopedAccountIds,
    parsed.data.expectedUpdatedAt
  );
  if (result.ok) {
    revalidateStudioPaths(result.item.id);
  }
  return result;
}

export async function restoreMasterContentAction(
  input: z.input<typeof RestoreMasterContentSchema>
): Promise<RejectOrRestoreMasterContentResult> {
  await requireOwnerSession();
  const parsed = RestoreMasterContentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid restore payload",
      code: "validation_error",
    };
  }

  const scope = await getServerDataScope();
  const result = await restoreMasterContent(
    parsed.data.masterContentId,
    scope.scopedAccountIds
  );
  if (result.ok) {
    revalidateStudioPaths(result.item.id);
  }
  return result;
}

export async function createQuickCalendarIdeaAction(
  input: z.input<typeof CreateQuickCalendarIdeaSchema>
): Promise<CreateQuickCalendarIdeaResult> {
  await requireOwnerSession();
  const parsed = CreateQuickCalendarIdeaSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid quick idea payload",
      code: "validation_error",
    };
  }

  const scope = await getServerDataScope();
  const result = await createQuickCalendarIdea(
    parsed.data.accountId,
    scope.scopedAccountIds,
    {
      title: parsed.data.title,
      topic: parsed.data.topic,
      format: parsed.data.format,
      contentPillar: parsed.data.contentPillar,
      seriesOrCampaign: parsed.data.seriesOrCampaign,
      plannedSlot: parsed.data.plannedSlot,
    }
  );
  if (result.ok) {
    revalidateStudioPaths(result.item.id);
  }
  return result;
}
