"use server";

import { requireOwnerSession } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { PLANNER_CONTENT_FORMATS, SCRIPT_SECTION_KEYS } from "@/lib/studio/constants";
import {
  createManualContentDraft,
  generateFullScriptForMasterContent,
  regenerateCaptionForMasterContent,
  regenerateScriptSectionForMasterContent,
  saveManualStudioEdits,
  updateMasterContentReviewStatus,
} from "@/lib/studio/generate-content";
import {
  StudioBriefSchema,
  type StudioActionResult,
} from "@/lib/studio/schema";

export type { StudioActionResult };

const StudioBriefPatchSchema = StudioBriefSchema.partial();

const CreateManualStudioContentSchema = z.object({
  accountId: z.string().trim().min(1, "Account ID is required"),
  title: z.string().trim().min(1, "Title is required").max(160),
  topic: z.string().trim().max(160).optional().nullable(),
  contentPillar: z.string().trim().max(80).optional().nullable(),
  seriesOrCampaign: z.string().trim().max(120).optional().nullable(),
  format: z.enum(PLANNER_CONTENT_FORMATS).optional(),
  coreIdea: z.string().trim().max(1000).optional().nullable(),
  experimentId: z.string().trim().max(160).optional().nullable(),
  sourcePostId: z.string().trim().max(160).optional().nullable(),
  brief: StudioBriefPatchSchema.optional(),
  generateNow: z.boolean().optional(),
});

const GenerateFullScriptSchema = z.object({
  masterContentId: z.string().trim().min(1, "Studio script ID is required"),
  briefOverride: StudioBriefPatchSchema.optional(),
  includeAccountLearning: z.boolean().optional(),
});

const RegenerateSectionSchema = z.object({
  masterContentId: z.string().trim().min(1, "Studio script ID is required"),
  sectionKey: z.enum(SCRIPT_SECTION_KEYS),
  instruction: z.string().trim().max(400).optional(),
  includeAccountLearning: z.boolean().optional(),
});

const RegenerateCaptionSchema = z.object({
  masterContentId: z.string().trim().min(1, "Studio script ID is required"),
  includeAccountLearning: z.boolean().optional(),
});

const SaveStudioDraftSchema = z.object({
  masterContentId: z.string().trim().min(1, "Studio script ID is required"),
  expectedUpdatedAt: z.string().optional().nullable(),
  patch: z.object({
    title: z.string().trim().min(1, "Title cannot be empty").max(160).optional(),
    topic: z.string().trim().max(160).optional().nullable(),
    contentPillar: z.string().trim().max(80).optional().nullable(),
    seriesOrCampaign: z.string().trim().max(120).optional().nullable(),
    format: z.enum(PLANNER_CONTENT_FORMATS).optional(),
    coreIdea: z.string().trim().max(1000).optional().nullable(),
    brief: StudioBriefPatchSchema.optional(),
    sections: z
      .array(
        z.object({
          key: z.enum(SCRIPT_SECTION_KEYS),
          text: z.string().trim().min(1, "Section text cannot be empty").max(2000),
          deliveryNotes: z.string().trim().max(300).optional().nullable(),
        })
      )
      .optional(),
    publishingAssets: z
      .object({
        caption: z.string().trim().min(1).max(2200).optional(),
        alternativeCaption: z.string().trim().min(1).max(2200).optional(),
        primaryCta: z.string().trim().min(1).max(300).optional(),
        keywords: z.array(z.string().trim().min(1).max(60)).min(1).max(15).optional(),
        hashtags: z.array(z.string().trim().min(1).max(60)).min(1).max(15).optional(),
        pinnedComment: z.string().trim().min(1).max(500).optional(),
      })
      .optional(),
  }),
});

const SetStudioReviewSchema = z.object({
  masterContentId: z.string().trim().min(1, "Studio script ID is required"),
  decision: z.enum(["approve", "request_changes"]),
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

export async function createManualStudioContentAction(
  input: z.input<typeof CreateManualStudioContentSchema>
): Promise<StudioActionResult> {
  await requireOwnerSession();
  const parsed = CreateManualStudioContentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid manual content payload",
      code: "validation_error",
    };
  }

  const data = parsed.data;
  try {
    const scope = await getServerDataScope();
    if (!scope.scopedAccountIds.includes(data.accountId)) {
      return {
        ok: false,
        error: "Selected account is not available in the active workspace scope.",
        code: "forbidden",
      };
    }

    const item = await createManualContentDraft(
      data.accountId,
      data.brief,
      data.title,
      data.contentPillar ?? null,
      {
        topic: data.topic ?? data.title,
        coreIdea: data.coreIdea ?? null,
        format: data.format,
        seriesOrCampaign: data.seriesOrCampaign ?? null,
        experimentId: data.experimentId ?? null,
        sourcePostId: data.sourcePostId ?? null,
      }
    );

    if (data.generateNow) {
      const includeAccountLearning = Boolean(data.brief?.includeAccountLearning);
      const generated = await generateFullScriptForMasterContent(
        item.id,
        scope.scopedAccountIds,
        undefined,
        undefined,
        { includeAccountLearning }
      );
      revalidateStudioPaths(item.id);
      if (!generated.ok) {
        return {
          ok: false,
          error: generated.error,
          code: generated.code,
          id: item.id,
        };
      }
      return { ok: true, id: generated.item.id, item: generated.item };
    }

    revalidateStudioPaths(item.id);
    return { ok: true, id: item.id, item };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to create Studio draft",
      code: "generation_failed",
    };
  }
}

function toUnexpectedActionError(err: unknown, fallback: string): StudioActionResult {
  return {
    ok: false,
    error: err instanceof Error ? err.message : fallback,
    code: "generation_failed",
  };
}

export async function generateFullScriptAction(
  input: z.input<typeof GenerateFullScriptSchema>
): Promise<StudioActionResult> {
  await requireOwnerSession();
  const parsed = GenerateFullScriptSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid full script request",
      code: "validation_error",
    };
  }

  try {
    const scope = await getServerDataScope();
    const result = await generateFullScriptForMasterContent(
      parsed.data.masterContentId,
      scope.scopedAccountIds,
      undefined,
      parsed.data.briefOverride,
      { includeAccountLearning: parsed.data.includeAccountLearning }
    );
    if (!result.ok) {
      return result;
    }

    revalidateStudioPaths(result.item.id);
    return { ok: true, id: result.item.id, item: result.item };
  } catch (err) {
    return toUnexpectedActionError(err, "Failed to generate full script");
  }
}

export async function regenerateSectionAction(
  input: z.input<typeof RegenerateSectionSchema>
): Promise<StudioActionResult> {
  await requireOwnerSession();
  const parsed = RegenerateSectionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid section regeneration request",
      code: "validation_error",
    };
  }

  try {
    const scope = await getServerDataScope();
    const result = await regenerateScriptSectionForMasterContent(
      parsed.data.masterContentId,
      scope.scopedAccountIds,
      {
        sectionKey: parsed.data.sectionKey,
        instruction: parsed.data.instruction,
        includeAccountLearning: parsed.data.includeAccountLearning,
      }
    );
    if (!result.ok) {
      return result;
    }

    revalidateStudioPaths(result.item.id);
    return { ok: true, id: result.item.id, item: result.item };
  } catch (err) {
    return toUnexpectedActionError(err, "Failed to regenerate script section");
  }
}

export async function regenerateCaptionAction(
  input: z.input<typeof RegenerateCaptionSchema>
): Promise<StudioActionResult> {
  await requireOwnerSession();
  const parsed = RegenerateCaptionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid caption regeneration request",
      code: "validation_error",
    };
  }

  try {
    const scope = await getServerDataScope();
    const result = await regenerateCaptionForMasterContent(
      parsed.data.masterContentId,
      scope.scopedAccountIds,
      undefined,
      { includeAccountLearning: parsed.data.includeAccountLearning }
    );
    if (!result.ok) {
      return result;
    }

    revalidateStudioPaths(result.item.id);
    return { ok: true, id: result.item.id, item: result.item };
  } catch (err) {
    return toUnexpectedActionError(err, "Failed to regenerate caption assets");
  }
}

export async function saveStudioDraftAction(
  input: z.input<typeof SaveStudioDraftSchema>
): Promise<StudioActionResult> {
  await requireOwnerSession();
  const parsed = SaveStudioDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid studio edit payload",
      code: "validation_error",
    };
  }

  try {
    const scope = await getServerDataScope();
    const result = await saveManualStudioEdits(
      parsed.data.masterContentId,
      scope.scopedAccountIds,
      parsed.data.patch,
      parsed.data.expectedUpdatedAt
    );
    if (!result.ok) {
      return result;
    }

    revalidateStudioPaths(result.item.id);
    return { ok: true, id: result.item.id, item: result.item };
  } catch (err) {
    return toUnexpectedActionError(err, "Failed to save Studio draft");
  }
}

export async function setStudioReviewAction(
  input: z.input<typeof SetStudioReviewSchema>
): Promise<StudioActionResult> {
  await requireOwnerSession();
  const parsed = SetStudioReviewSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid review decision payload",
      code: "validation_error",
    };
  }

  try {
    const scope = await getServerDataScope();
    const result = await updateMasterContentReviewStatus(
      parsed.data.masterContentId,
      scope.scopedAccountIds,
      parsed.data.decision
    );
    if (!result.ok) {
      return result;
    }

    revalidateStudioPaths(result.item.id);
    return { ok: true, id: result.item.id, item: result.item };
  } catch (err) {
    return toUnexpectedActionError(err, "Failed to update Studio review status");
  }
}
