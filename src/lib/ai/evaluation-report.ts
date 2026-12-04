// Builds the Part 4-style evaluation report from a completed run-analysis.ts
// pass. Pure/testable on purpose — the script just calls this and prints.
export interface AnalysisRecord {
  interactionId: string;
  status: "analyzed" | "skipped_unchanged" | "skipped_missing_content" | "skipped_creator_authored" | "failed";
  model?: string;
  timestamp: string;
  durationMs?: number;
  primaryCategory?: string;
  leadIntent?: string | null;
  error?: string;
}

export interface EvaluationReport {
  overall: {
    totalProcessed: number;
    successful: number;
    failed: number;
    skippedUnchanged: number;
    averageProcessingTimeMs: number | null;
  };
  classificationDistribution: Record<string, number>;
  leadIntentDistribution: Record<string, number>;
  failures: { interactionId: string; error?: string }[];
}

export function buildEvaluationReport(records: AnalysisRecord[]): EvaluationReport {
  const successful = records.filter((r) => r.status === "analyzed");
  const failed = records.filter((r) => r.status === "failed");
  const skippedUnchanged = records.filter((r) => r.status === "skipped_unchanged");

  const classificationDistribution: Record<string, number> = {};
  const leadIntentDistribution: Record<string, number> = {};
  for (const r of successful) {
    if (r.primaryCategory) classificationDistribution[r.primaryCategory] = (classificationDistribution[r.primaryCategory] ?? 0) + 1;
    const intent = r.leadIntent ?? "none";
    leadIntentDistribution[intent] = (leadIntentDistribution[intent] ?? 0) + 1;
  }

  const durations = successful.map((r) => r.durationMs).filter((d): d is number => typeof d === "number");
  const averageProcessingTimeMs = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;

  return {
    overall: {
      totalProcessed: records.length,
      successful: successful.length,
      failed: failed.length,
      skippedUnchanged: skippedUnchanged.length,
      averageProcessingTimeMs,
    },
    classificationDistribution,
    leadIntentDistribution,
    failures: failed.map((r) => ({ interactionId: r.interactionId, error: r.error })),
  };
}
