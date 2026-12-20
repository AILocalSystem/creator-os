"use server";

import { requireOwnerSession } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  dismissRecommendation,
  generateVideoRecommendations,
  getPersistedRecommendationById,
  markRecommendationReviewed,
  markRecommendationSaved,
  restoreRecommendation,
  type PersistedRecommendationItem,
  type RecommendationsResult,
} from "@/lib/recommendations/generate-recommendations";
import { createRecommendationIdeaDraft } from "@/lib/studio/generate-content";
import {
  RecommendationBusinessEvidenceSchema,
  RecommendationConfidenceLevelSchema,
  RecommendationExperimentContextSchema,
  RecommendationPerformanceEvidenceSchema,
  SourceDemandEvidenceSchema,
} from "@/lib/studio/schema";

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
  // Optional Phase 7D fields matching SourceRecommendationContextSchema.
  recommendationId: z.string().trim().min(1).nullable().optional(),
  mainTopic: z.string().trim().min(1).nullable().optional(),
  suggestedVideoStyle: z.string().trim().min(1).nullable().optional(),
  whyRelevant: z.string().trim().nullable().optional(),
  confidenceLevel: RecommendationConfidenceLevelSchema.nullable().optional(),
  limitationsNote: z.string().trim().nullable().optional(),
  performanceEvidence: RecommendationPerformanceEvidenceSchema.nullable().optional(),
  businessEvidence: RecommendationBusinessEvidenceSchema.nullable().optional(),
  experiment: RecommendationExperimentContextSchema.nullable().optional(),
});

const RecommendationLifecycleSchema = z.object({
  accountId: z.string().trim().min(1, "Account ID is required"),
  recommendationId: z.string().trim().min(1, "Recommendation ID is required"),
});

export type SaveRecommendationDraftInput = z.input<typeof SaveRecommendationDraftSchema>;

export type SaveRecommendationDraftResult =
  | { ok: true; id: string; recommendation?: PersistedRecommendationItem }
  | { ok: false; error: string };

export type RecommendationLifecycleInput = z.input<typeof RecommendationLifecycleSchema>;

export type RecommendationLifecycleResult =
  | { ok: true; recommendation: PersistedRecommendationItem }
  | { ok: false; error: string };

function safeRevalidatePaths(paths: readonly string[]): void {
  try {
    for (const path of paths) {
      revalidatePath(path);
    }
  } catch {
    // No Next.js request store when invoked directly in unit tests.
  }
}

// Explicit user-triggered synthesis — zero Gemini calls ever happen on page
// load. Out-of-scope account IDs are rejected before touching the generator.
export async function generateRecommendationsAction(accountId: string): Promise<RecommendationsResult> {
  await requireOwnerSession();
  const trimmedAccountId = typeof accountId === "string" ? accountId.trim() : "";
  if (!trimmedAccountId) {
    return { recommendations: [], skippedReason: "insufficient_demand_signal" };
  }

  const scope = await getServerDataScope();
  if (!scope.scopedAccountIds.includes(trimmedAccountId)) {
    return { recommendations: [], skippedReason: "insufficient_demand_signal" };
  }

  const result = await generateVideoRecommendations(trimmedAccountId);
  if (!result.skippedReason) {
    safeRevalidatePaths(["/opportunities"]);
  }
  return result;
}

/**
 * Persists a generated VideoRecommendation or persisted ContentRecommendation
 * into MasterContent as an `"idea"` draft for Content Studio.
 *
 * When `recommendationId` is provided:
 * - Looks up the scoped persisted recommendation (never trusting client metrics)
 * - Returns the existing linked draft idempotently if it still exists
 * - Carries all 3 signals + experiment + confidence + limitations verbatim
 * - Marks the persisted recommendation as `"saved"`
 */
export async function saveRecommendationAsDraft(
  input: SaveRecommendationDraftInput
): Promise<SaveRecommendationDraftResult> {
  await requireOwnerSession();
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

    if (data.recommendationId) {
      const persisted = await getPersistedRecommendationById(
        data.accountId,
        data.recommendationId
      );
      if (!persisted) {
        return {
          ok: false,
          error: "Recommendation not found in the active workspace scope.",
        };
      }

      if (persisted.savedMasterContentId) {
        const existingDraft = await db.masterContent.findFirst({
          where: {
            id: persisted.savedMasterContentId,
            accountId: data.accountId,
          },
          select: { id: true },
        });
        if (existingDraft) {
          return {
            ok: true,
            id: existingDraft.id,
            recommendation: persisted,
          };
        }
      }

      const created = await createRecommendationIdeaDraft(data.accountId, {
        topic: persisted.topic,
        suggestedHook: persisted.suggestedHook ?? null,
        suggestedAngle: persisted.suggestedAngle ?? null,
        underlyingProblem: persisted.underlyingProblem ?? null,
        whyAudienceWantsIt: persisted.whyAudienceWantsIt ?? null,
        evidenceBasis: persisted.evidenceBasis ?? null,
        demandStrength: persisted.demandStrength,
        businessRelevance: persisted.businessRelevance,
        sourceDemandKeys: persisted.sourceDemandKeys,
        evidence: persisted.evidence,
        recommendationId: persisted.id,
        mainTopic: persisted.mainTopic?.trim() || null,
        suggestedVideoStyle: persisted.suggestedVideoStyle?.trim() || null,
        whyRelevant: persisted.whyRelevant?.trim() || null,
        confidenceLevel: persisted.confidenceLevel,
        limitationsNote: persisted.limitationsNote?.trim() || null,
        performanceEvidence: persisted.performanceEvidence ?? null,
        businessEvidence: persisted.businessEvidence ?? null,
        experiment: persisted.experiment ?? null,
      });

      const updated = await markRecommendationSaved(
        data.accountId,
        persisted.id,
        created.id,
        persisted.savedMasterContentId
      );

      if (!updated) {
        // Another concurrent request saved this recommendation first; clean up our duplicate draft and return the winning draft.
        await db.masterContent.deleteMany({
          where: { id: created.id, accountId: data.accountId },
        });
        const winner = await getPersistedRecommendationById(
          data.accountId,
          persisted.id
        );
        if (winner?.savedMasterContentId) {
          return {
            ok: true,
            id: winner.savedMasterContentId,
            recommendation: winner,
          };
        }
        return {
          ok: false,
          error: "Recommendation state changed while saving. Refresh and try again.",
        };
      }

      safeRevalidatePaths(["/opportunities", "/content", "/studio"]);

      return {
        ok: true,
        id: created.id,
        recommendation: updated,
      };
    }

    // Legacy direct-call path (without recommendationId): persist only legacy Audience Demand fields
    // and strip unverified client-supplied Phase 7D verified performance/business/experiment claims.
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
      ...(data.mainTopic !== undefined ? { mainTopic: data.mainTopic } : {}),
    });

    safeRevalidatePaths(["/opportunities", "/content", "/studio"]);

    return { ok: true, id: created.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save draft";
    return { ok: false, error: message };
  }
}

async function runRecommendationLifecycleAction(
  input: RecommendationLifecycleInput,
  mutator: (
    accountId: string,
    recommendationId: string
  ) => Promise<PersistedRecommendationItem | null>
): Promise<RecommendationLifecycleResult> {
  const parsed = RecommendationLifecycleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid recommendation request",
    };
  }

  const { accountId, recommendationId } = parsed.data;

  try {
    const scope = await getServerDataScope();
    if (!scope.scopedAccountIds.includes(accountId)) {
      return {
        ok: false,
        error: "Selected account is not available in the active workspace scope.",
      };
    }

    const updated = await mutator(accountId, recommendationId);
    if (!updated) {
      return {
        ok: false,
        error: "Recommendation not found in the active workspace scope.",
      };
    }

    safeRevalidatePaths(["/opportunities"]);

    return { ok: true, recommendation: updated };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to update recommendation";
    return { ok: false, error: message };
  }
}

export async function markRecommendationReviewedAction(
  input: RecommendationLifecycleInput
): Promise<RecommendationLifecycleResult> {
  await requireOwnerSession();
  return runRecommendationLifecycleAction(input, markRecommendationReviewed);
}

export async function dismissRecommendationAction(
  input: RecommendationLifecycleInput
): Promise<RecommendationLifecycleResult> {
  await requireOwnerSession();
  return runRecommendationLifecycleAction(input, dismissRecommendation);
}

export async function restoreRecommendationAction(
  input: RecommendationLifecycleInput
): Promise<RecommendationLifecycleResult> {
  await requireOwnerSession();
  return runRecommendationLifecycleAction(input, restoreRecommendation);
}
