"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { generateVideoRecommendations, type RecommendationsResult } from "@/lib/recommendations/generate-recommendations";
import { createRecommendationIdeaDraft } from "@/lib/studio/generate-content";
import { SourceDemandEvidenceSchema } from "@/lib/studio/schema";

const SaveRecommendationDraftSchema = z.object({
  accountId: z.string().trim().min(1, "Account ID is required"),
  topic: z.string().trim().min(1, "Topic is required"),
  suggestedHook: z.string().optional().nullable(),
  suggestedAngle: z.string().optional().nullable(),
  underlyingProblem: z.string().optional().nullable(),
  whyAudienceWantsIt: z.string().optional().nullable(),
  evidenceBasis: z.string().optional().nullable(),
  demandStrength: z.number().min(0).optional().nullable(),
  businessRelevance: z.number().min(0).optional().nullable(),
  sourceDemandKeys: z.array(z.string().min(1)).optional(),
  evidence: z.array(SourceDemandEvidenceSchema).optional(),
});

export type SaveRecommendationDraftInput = z.input<typeof SaveRecommendationDraftSchema>;

export type SaveRecommendationDraftResult =
  | { ok: true; id: string }
  | { ok: false; error: string };

// On-demand/read-only for v1 (no persistence) — triggered explicitly by a
// button click (see recommendations-panel.tsx), never automatically on page
// load, so the ONE Gemini synthesis call only happens when the creator
// actually asks for it.
export async function generateRecommendationsAction(accountId: string): Promise<RecommendationsResult> {
  return generateVideoRecommendations(accountId);
}

/**
 * Persists a generated VideoRecommendation into MasterContent as an `"idea"`
 * draft for the Content Studio pipeline, storing the immutable recommendation
 * + evidence snapshot while keeping `coreIdea` backwards-compatible.
 */
export async function saveRecommendationAsDraft(
  input: SaveRecommendationDraftInput
): Promise<SaveRecommendationDraftResult> {
  const parsed = SaveRecommendationDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid recommendation draft payload",
    };
  }

  const data = parsed.data;

  try {
    const scope = await getServerDataScope();
    if (!scope.scopedAccountIds.includes(data.accountId)) {
      return {
        ok: false,
        error: "Selected account is not available in the active workspace scope.",
      };
    }

    const created = await createRecommendationIdeaDraft(data.accountId, {
      topic: data.topic,
      suggestedHook: data.suggestedHook ?? null,
      suggestedAngle: data.suggestedAngle ?? null,
      underlyingProblem: data.underlyingProblem ?? null,
      whyAudienceWantsIt: data.whyAudienceWantsIt ?? null,
      evidenceBasis: data.evidenceBasis ?? null,
      demandStrength: data.demandStrength ?? null,
      businessRelevance: data.businessRelevance ?? null,
      sourceDemandKeys: data.sourceDemandKeys ?? [],
      evidence: data.evidence ?? [],
    });

    try {
      revalidatePath("/opportunities");
      revalidatePath("/content");
      revalidatePath("/studio");
    } catch {
      // No Next.js request store when invoked directly in unit tests.
    }

    return { ok: true, id: created.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save draft";
    return { ok: false, error: message };
  }
}
