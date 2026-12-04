// Kept client-safe (no Node/DB imports) so client components like
// AnalyzeCommentsTrigger can import the allowed batch sizes cleanly.
export const ANALYSIS_BATCH_SIZES = [5, 10, 25] as const;
export type AnalysisBatchSize = (typeof ANALYSIS_BATCH_SIZES)[number];
