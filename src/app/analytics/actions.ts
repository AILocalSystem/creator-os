"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  linkContentToMasterContent,
  listReconciliationCandidates,
  setContentStandalone,
  unlinkContentFromMasterContent,
  type LinkContentResult,
  type ListReconciliationCandidatesResult,
  type SetStandaloneResult,
  type UnlinkContentResult,
} from "@/lib/analytics/reconcile";
import {
  syncAccountInsights,
  syncContentInsights,
  syncEligibleMediaInsights,
  type InsightsSyncOutcome,
} from "@/lib/analytics/sync-insights";
import type { InsightsProvider } from "@/lib/social/provider";

const LinkContentSchema = z.object({
  contentId: z.string().trim().min(1, "Content ID is required"),
  masterContentId: z.string().trim().min(1, "MasterContent ID is required"),
  allowMultipleSamePlatformLinks: z.boolean().optional().default(false),
  markMasterContentPublished: z.boolean().optional().default(false),
});

const UnlinkContentSchema = z.object({
  contentId: z.string().trim().min(1, "Content ID is required"),
  revertStatus: z.boolean().optional().default(false),
});

const SetStandaloneSchema = z.object({
  contentId: z.string().trim().min(1, "Content ID is required"),
  isStandalone: z.boolean(),
});

const ListCandidatesSchema = z.object({
  contentId: z.string().trim().min(1, "Content ID is required"),
  includeRejected: z.boolean().optional().default(false),
});

const RefreshAccountInsightsSchema = z.object({
  accountId: z.string().trim().min(1, "Account ID is required"),
  lookbackDays: z.number().int().min(1).max(90).optional().default(30),
  force: z.boolean().optional().default(false),
});

const RefreshContentInsightsSchema = z.object({
  contentId: z.string().trim().min(1, "Content ID is required"),
  force: z.boolean().optional().default(false),
});

const RefreshBulkMediaInsightsSchema = z.object({
  accountId: z.string().trim().min(1, "Account ID is required"),
  limit: z.number().int().min(1).max(50).optional().default(15),
  force: z.boolean().optional().default(false),
});

function revalidateAnalyticsPaths(ids?: {
  contentId?: string;
  masterContentId?: string | null;
}) {
  try {
    revalidatePath("/analytics");
    revalidatePath("/content");
    revalidatePath("/studio");
    revalidatePath("/studio/calendar");
    revalidatePath("/opportunities");
    revalidatePath("/accounts");
    if (ids?.contentId) {
      revalidatePath(`/analytics/${ids.contentId}`);
    }
    if (ids?.masterContentId) {
      revalidatePath(`/studio/${ids.masterContentId}`);
    }
  } catch {
    // No Next.js request store when invoked directly in unit tests.
  }
}

export async function listReconciliationCandidatesAction(
  input: z.input<typeof ListCandidatesSchema>
): Promise<ListReconciliationCandidatesResult> {
  const parsed = ListCandidatesSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "validation_error",
      error: parsed.error.issues[0]?.message ?? "Invalid candidate request",
    };
  }
  const scope = await getServerDataScope();
  return listReconciliationCandidates(
    parsed.data.contentId,
    scope.scopedAccountIds,
    { includeRejected: parsed.data.includeRejected }
  );
}

export async function linkContentToMasterContentAction(
  input: z.input<typeof LinkContentSchema>
): Promise<LinkContentResult> {
  const parsed = LinkContentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "validation_error",
      error: parsed.error.issues[0]?.message ?? "Invalid link payload",
    };
  }

  const scope = await getServerDataScope();
  const result = await linkContentToMasterContent(scope.scopedAccountIds, {
    contentId: parsed.data.contentId,
    masterContentId: parsed.data.masterContentId,
    allowMultipleSamePlatformLinks: parsed.data.allowMultipleSamePlatformLinks,
    markMasterContentPublished: parsed.data.markMasterContentPublished,
  });

  if (result.ok) {
    revalidateAnalyticsPaths({
      contentId: result.contentId,
      masterContentId: result.masterContentId,
    });
  }
  return result;
}

export async function unlinkContentFromMasterContentAction(
  input: z.input<typeof UnlinkContentSchema>
): Promise<UnlinkContentResult> {
  const parsed = UnlinkContentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "validation_error",
      error: parsed.error.issues[0]?.message ?? "Invalid unlink payload",
    };
  }

  const scope = await getServerDataScope();
  const result = await unlinkContentFromMasterContent(scope.scopedAccountIds, {
    contentId: parsed.data.contentId,
    revertStatus: parsed.data.revertStatus,
  });

  if (result.ok) {
    revalidateAnalyticsPaths({
      contentId: result.contentId,
      masterContentId: result.previousMasterContentId,
    });
  }
  return result;
}

export async function setContentStandaloneAction(
  input: z.input<typeof SetStandaloneSchema>
): Promise<SetStandaloneResult> {
  const parsed = SetStandaloneSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "validation_error",
      error: parsed.error.issues[0]?.message ?? "Invalid standalone payload",
    };
  }

  const scope = await getServerDataScope();
  const result = await setContentStandalone(
    scope.scopedAccountIds,
    parsed.data.contentId,
    parsed.data.isStandalone
  );

  if (result.ok) {
    revalidateAnalyticsPaths({ contentId: result.contentId });
  }
  return result;
}

export async function refreshAccountInsightsAction(
  input: z.input<typeof RefreshAccountInsightsSchema>,
  deps?: { provider?: InsightsProvider; now?: Date }
): Promise<InsightsSyncOutcome> {
  const parsed = RefreshAccountInsightsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Invalid refresh payload",
    };
  }

  const scope = await getServerDataScope();
  if (!scope.scopedAccountIds.includes(parsed.data.accountId)) {
    return {
      status: "error",
      message: "Account is outside the active workspace scope.",
    };
  }

  const outcome = await syncAccountInsights(parsed.data.accountId, {
    provider: deps?.provider,
    now: deps?.now,
    lookbackDays: parsed.data.lookbackDays,
    force: parsed.data.force,
    scopedAccountIds: scope.scopedAccountIds,
  });

  if (outcome.status === "success") {
    revalidateAnalyticsPaths();
  }
  return outcome;
}

export async function refreshContentInsightsAction(
  input: z.input<typeof RefreshContentInsightsSchema>,
  deps?: { provider?: InsightsProvider; now?: Date }
): Promise<InsightsSyncOutcome> {
  const parsed = RefreshContentInsightsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Invalid post refresh payload",
    };
  }

  const scope = await getServerDataScope();
  const outcome = await syncContentInsights(parsed.data.contentId, {
    provider: deps?.provider,
    now: deps?.now,
    force: parsed.data.force,
    scopedAccountIds: scope.scopedAccountIds,
  });

  if (outcome.status === "success") {
    revalidateAnalyticsPaths({ contentId: parsed.data.contentId });
  }
  return outcome;
}

export async function refreshEligibleMediaInsightsAction(
  input: z.input<typeof RefreshBulkMediaInsightsSchema>,
  deps?: { provider?: InsightsProvider; now?: Date }
): Promise<InsightsSyncOutcome> {
  const parsed = RefreshBulkMediaInsightsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Invalid bulk refresh payload",
    };
  }

  const scope = await getServerDataScope();
  if (!scope.scopedAccountIds.includes(parsed.data.accountId)) {
    return {
      status: "error",
      message: "Account is outside the active workspace scope.",
    };
  }

  const outcome = await syncEligibleMediaInsights(parsed.data.accountId, {
    provider: deps?.provider,
    now: deps?.now,
    limit: parsed.data.limit,
    force: parsed.data.force,
    scopedAccountIds: scope.scopedAccountIds,
  });

  if (outcome.status === "success") {
    revalidateAnalyticsPaths();
  }
  return outcome;
}
