"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { generateVideoRecommendations, type RecommendationsResult } from "@/lib/recommendations/generate-recommendations";

const SaveRecommendationDraftSchema = z.object({
  topic: z.string().trim().min(1, "Topic is required"),
  suggestedHook: z.string().optional().nullable(),
  suggestedAngle: z.string().optional().nullable(),
  underlyingProblem: z.string().optional().nullable(),
  whyAudienceWantsIt: z.string().optional().nullable(),
  evidenceBasis: z.string().optional().nullable(),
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
 * draft for the upcoming Content Studio pipeline.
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
  const coreIdeaParts = [
    data.suggestedAngle?.trim() ? `Angle: ${data.suggestedAngle.trim()}` : null,
    data.underlyingProblem?.trim() ? `Underlying problem: ${data.underlyingProblem.trim()}` : null,
    data.whyAudienceWantsIt?.trim() ? `Why audience wants it: ${data.whyAudienceWantsIt.trim()}` : null,
    data.evidenceBasis?.trim() ? `Evidence basis: ${data.evidenceBasis.trim()}` : null,
  ].filter((part): part is string => Boolean(part));

  try {
    const created = await db.masterContent.create({
      data: {
        title: data.topic,
        topic: data.topic,
        hook: data.suggestedHook?.trim() || null,
        coreIdea: coreIdeaParts.length > 0 ? coreIdeaParts.join("\n\n") : null,
        status: "idea",
      },
      select: { id: true },
    });

    try {
      revalidatePath("/opportunities");
      revalidatePath("/content");
    } catch {
      // No Next.js request store when invoked directly in unit tests.
    }

    return { ok: true, id: created.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save draft";
    return { ok: false, error: message };
  }
}
