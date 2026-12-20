"use server";

import { requireOwnerSession } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import {
  cancelInAppAnalysisRun,
  executeAnalysisChunk,
  getInAppAnalysisSummary,
  startInAppAnalysisRun,
  type AnalysisChunkResponse,
  type AnalysisSummaryResponse,
  type RunAnalysisChunkSchema,
  type StartAnalysisResponse,
  type StartAnalysisSchema,
} from "@/lib/ai/in-app-analysis";
import type { z } from "zod";

function revalidateAnalysisPaths() {
  revalidatePath("/");
  revalidatePath("/today");
  revalidatePath("/accounts");
  revalidatePath("/comments");
  revalidatePath("/leads");
  revalidatePath("/opportunities");
}

export async function getAnalysisSummaryAction(accountId: string): Promise<AnalysisSummaryResponse> {
  await requireOwnerSession();
  return getInAppAnalysisSummary(accountId);
}

export async function startAnalysisRunAction(
  input: z.input<typeof StartAnalysisSchema>
): Promise<StartAnalysisResponse> {
  await requireOwnerSession();
  return startInAppAnalysisRun(input);
}

export async function runAnalysisChunkAction(
  input: z.input<typeof RunAnalysisChunkSchema>
): Promise<AnalysisChunkResponse> {
  await requireOwnerSession();
  const res = await executeAnalysisChunk(input);
  if (!res.ok || input.isFinalChunk || res.quotaExhausted || res.analyzed > 0) {
    revalidateAnalysisPaths();
  }
  return res;
}

export async function cancelAnalysisRunAction(input: {
  accountId: string;
  syncRunId: string;
  analyzedSoFar: number;
}): Promise<{ ok: true }> {
  await requireOwnerSession();
  const res = await cancelInAppAnalysisRun(input);
  revalidateAnalysisPaths();
  return res;
}
