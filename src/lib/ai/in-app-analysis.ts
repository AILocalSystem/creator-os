import { z } from "zod";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { isDemoAccount } from "@/lib/accounts/account-mode";
import { getConfiguredProvider } from "@/lib/ai/get-provider";
import type { AIProvider } from "@/lib/ai/provider";
import {
  activeAnalysisModelName,
  getAccountAnalysisCounts,
  runAnalysisBatch,
  type AccountAnalysisCounts,
  type FailedAnalysisItem,
} from "@/lib/ai/run-analysis-batch";
import { sanitizeSyncErrorMessage } from "@/lib/instagram/sync-status";

import { ANALYSIS_BATCH_SIZES, type AnalysisBatchSize } from "@/lib/ai/in-app-analysis-constants";

export { ANALYSIS_BATCH_SIZES, type AnalysisBatchSize };

export const StartAnalysisSchema = z.object({
  accountId: z.string().trim().min(1, "Account ID is required"),
  batchSize: z.union([z.literal(5), z.literal(10), z.literal(25)]).default(5),
});

export const RunAnalysisChunkSchema = z.object({
  accountId: z.string().trim().min(1, "Account ID is required"),
  syncRunId: z.string().trim().min(1, "SyncRun ID is required"),
  chunkLimit: z.number().int().min(1).max(25),
  excludeInteractionIds: z.array(z.string().min(1)).max(200).optional(),
  retryInteractionIds: z.array(z.string().min(1)).max(50).optional(),
  isFinalChunk: z.boolean().default(false),
  totalAnalyzedSoFar: z.number().int().min(0).default(0),
  totalFailedSoFar: z.number().int().min(0).default(0),
});

export const CancelAnalysisSchema = z.object({
  accountId: z.string().trim().min(1, "Account ID is required"),
  syncRunId: z.string().trim().min(1, "SyncRun ID is required"),
  analyzedSoFar: z.number().int().min(0).default(0),
});

export type AnalysisSummaryResponse =
  | { ok: true; summary: AccountAnalysisCounts }
  | { ok: false; error: string };

export type StartAnalysisResponse =
  | {
      ok: true;
      syncRunId: string;
      summary: AccountAnalysisCounts;
      modelName: string;
    }
  | { ok: false; error: string };

export type AnalysisChunkResponse =
  | {
      ok: true;
      syncRunId: string;
      totalEligible: number;
      processed: number;
      analyzed: number;
      skippedUnchanged: number;
      skippedCreatorAuthored: number;
      failed: number;
      quotaExhausted: boolean;
      remainingUnanalyzed: number;
      leadsCreated: number;
      opportunitiesCount: number;
      communityMembersCount: number;
      notificationsCreated: number;
      processedIds: string[];
      failedItems: FailedAnalysisItem[];
    }
  | {
      ok: false;
      syncRunId: string;
      error: string;
    };

async function requireRealAccount(accountId: string) {
  const account = await db.account.findUnique({
    where: { id: accountId },
    select: {
      id: true,
      platform: true,
      platformAccountId: true,
      username: true,
      status: true,
    },
  });

  if (!account) {
    return { ok: false as const, error: "Account not found." };
  }
  if (isDemoAccount(account)) {
    return {
      ok: false as const,
      error: "Demo accounts use seeded data and cannot run live AI analysis.",
    };
  }
  return { ok: true as const, account };
}

export async function getInAppAnalysisSummary(accountId: string): Promise<AnalysisSummaryResponse> {
  const parsed = z.string().trim().min(1).safeParse(accountId);
  if (!parsed.success) {
    return { ok: false, error: "Account ID is required." };
  }

  const check = await requireRealAccount(parsed.data);
  if (!check.ok) return check;

  const summary = await getAccountAnalysisCounts(check.account.id);
  if (!summary) return { ok: false, error: "Account not found." };

  return { ok: true, summary };
}

export async function startInAppAnalysisRun(
  input: z.input<typeof StartAnalysisSchema>,
  options?: { provider?: AIProvider; now?: Date }
): Promise<StartAnalysisResponse> {
  const parsed = StartAnalysisSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid analysis request." };
  }

  const check = await requireRealAccount(parsed.data.accountId);
  if (!check.ok) return check;

  try {
    if (!options?.provider) {
      getConfiguredProvider();
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    return { ok: false, error: sanitizeSyncErrorMessage(raw) };
  }

  const summary = await getAccountAnalysisCounts(check.account.id);
  if (!summary) return { ok: false, error: "Account not found." };

  const syncRun = await db.syncRun.create({
    data: {
      accountId: check.account.id,
      syncType: "analysis",
      status: "running",
      objectsFetched: 0,
      startedAt: options?.now ?? new Date(),
    },
  });

  return {
    ok: true,
    syncRunId: syncRun.id,
    summary,
    modelName: activeAnalysisModelName(),
  };
}

export async function executeAnalysisChunk(
  input: z.input<typeof RunAnalysisChunkSchema>,
  options?: { provider?: AIProvider; now?: Date }
): Promise<AnalysisChunkResponse> {
  const parsed = RunAnalysisChunkSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      syncRunId: input.syncRunId ?? "",
      error: parsed.error.issues[0]?.message ?? "Invalid chunk request.",
    };
  }

  const {
    accountId,
    syncRunId,
    chunkLimit,
    excludeInteractionIds,
    retryInteractionIds,
    isFinalChunk,
    totalAnalyzedSoFar,
    totalFailedSoFar,
  } = parsed.data;

  const check = await requireRealAccount(accountId);
  if (!check.ok) {
    return { ok: false, syncRunId, error: check.error };
  }

  const syncRun = await db.syncRun.findFirst({
    where: { id: syncRunId, accountId: check.account.id, syncType: "analysis" },
  });
  if (!syncRun) {
    return { ok: false, syncRunId, error: "Analysis run record not found for this account." };
  }

  let provider: AIProvider;
  try {
    provider = options?.provider ?? getConfiguredProvider();
  } catch (err) {
    const message = sanitizeSyncErrorMessage(err instanceof Error ? err.message : String(err));
    await db.syncRun
      .update({
        where: { id: syncRun.id },
        data: { status: "error", errorMessage: message, finishedAt: options?.now ?? new Date() },
      })
      .catch(() => {});
    return { ok: false, syncRunId, error: message };
  }

  try {
    const isRetryMode = Boolean(retryInteractionIds && retryInteractionIds.length > 0);
    const result = await runAnalysisBatch({
      provider,
      accountId: check.account.id,
      limit: chunkLimit,
      onlyUnanalyzed: !isRetryMode,
      excludeCreatorAuthoredInQuery: !isRetryMode,
      excludeInteractionIds,
      retryInteractionIds,
      order: "desc",
      finalizeAggregations: isFinalChunk,
    });

    // If quota stopped mid-chunk and caller hadn't marked it final yet, still
    // aggregate any newly persisted analyses so /today and /opportunities stay fresh.
    let opportunitiesCount = result.opportunitiesCount;
    let communityMembersCount = result.communityMembersCount;
    let notificationsCreated = result.notificationsCreated;

    if (result.quotaExhausted && !isFinalChunk && result.analyzed > 0) {
      const finalizeResult = await runAnalysisBatch({
        provider,
        accountId: check.account.id,
        limit: 0,
        onlyUnanalyzed: true,
        excludeCreatorAuthoredInQuery: true,
        finalizeAggregations: true,
      });
      opportunitiesCount = finalizeResult.opportunitiesCount;
      communityMembersCount = finalizeResult.communityMembersCount;
      notificationsCreated += finalizeResult.notificationsCreated;
    }

    const cumulativeAnalyzed = totalAnalyzedSoFar + result.analyzed;
    const cumulativeFailed = totalFailedSoFar + result.failed;
    const shouldFinalize = isFinalChunk || result.quotaExhausted;

    if (shouldFinalize) {
      const finishedAt = options?.now ?? new Date();
      let finalStatus: "success" | "partial" | "error" = "success";
      let errorMessage: string | null = null;

      if (result.quotaExhausted) {
        finalStatus = "partial";
        errorMessage = `Gemini quota/rate limit reached after ${cumulativeAnalyzed} analyzed comment${cumulativeAnalyzed === 1 ? "" : "s"}; ${result.remainingUnanalyzed} unanalyzed remaining.`;
      } else if (cumulativeFailed > 0 && cumulativeAnalyzed === 0) {
        finalStatus = "error";
        errorMessage = `${cumulativeFailed} comment${cumulativeFailed === 1 ? "" : "s"} failed AI validation.`;
      } else if (cumulativeFailed > 0) {
        finalStatus = "partial";
        errorMessage = `${cumulativeFailed} comment${cumulativeFailed === 1 ? "" : "s"} failed AI validation.`;
      }

      await db.syncRun.update({
        where: { id: syncRun.id },
        data: {
          status: finalStatus,
          objectsFetched: cumulativeAnalyzed,
          errorMessage,
          finishedAt,
        },
      });

      const logLevel = finalStatus === "success" ? "info" : finalStatus === "partial" ? "warn" : "error";
      await logger[logLevel]("ai", "In-app comment analysis run finished", {
        accountId: check.account.id,
        syncRunId: syncRun.id,
        status: finalStatus,
        analyzed: cumulativeAnalyzed,
        failed: cumulativeFailed,
        quotaExhausted: result.quotaExhausted,
        remainingUnanalyzed: result.remainingUnanalyzed,
      });
    } else {
      await db.syncRun.update({
        where: { id: syncRun.id },
        data: {
          objectsFetched: cumulativeAnalyzed,
        },
      });
    }

    return {
      ok: true,
      syncRunId: syncRun.id,
      totalEligible: result.totalEligible,
      processed: result.processed,
      analyzed: result.analyzed,
      skippedUnchanged: result.skippedUnchanged,
      skippedCreatorAuthored: result.skippedCreatorAuthored,
      failed: result.failed,
      quotaExhausted: result.quotaExhausted,
      remainingUnanalyzed: result.remainingUnanalyzed,
      leadsCreated: result.leadsCreated,
      opportunitiesCount,
      communityMembersCount,
      notificationsCreated,
      processedIds: result.processedIds,
      failedItems: result.failedItems,
    };
  } catch (err) {
    const message = sanitizeSyncErrorMessage(err instanceof Error ? err.message : String(err));
    await db.syncRun
      .update({
        where: { id: syncRun.id },
        data: {
          status: "error",
          objectsFetched: totalAnalyzedSoFar,
          errorMessage: message,
          finishedAt: options?.now ?? new Date(),
        },
      })
      .catch(() => {});

    await logger.error("ai", "In-app comment analysis chunk failed", {
      accountId: check.account.id,
      syncRunId: syncRun.id,
      error: message,
    });

    return { ok: false, syncRunId: syncRun.id, error: message };
  }
}

export async function cancelInAppAnalysisRun(
  input: z.input<typeof CancelAnalysisSchema>,
  options?: { now?: Date }
): Promise<{ ok: true }> {
  const parsed = CancelAnalysisSchema.safeParse(input);
  if (!parsed.success) return { ok: true };

  const { accountId, syncRunId, analyzedSoFar } = parsed.data;
  await db.syncRun
    .updateMany({
      where: { id: syncRunId, accountId, syncType: "analysis", status: "running" },
      data: {
        status: analyzedSoFar > 0 ? "partial" : "error",
        objectsFetched: analyzedSoFar,
        errorMessage: `Stopped by user after ${analyzedSoFar} analyzed comment${analyzedSoFar === 1 ? "" : "s"}.`,
        finishedAt: options?.now ?? new Date(),
      },
    })
    .catch(() => {});

  return { ok: true };
}
