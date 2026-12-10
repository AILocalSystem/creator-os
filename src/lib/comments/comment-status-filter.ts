export const COMMENT_STATUS_FILTERS = ["all", "pending", "analyzed", "creator_excluded"] as const;
export type CommentStatusFilter = (typeof COMMENT_STATUS_FILTERS)[number];
export type CommentRowAnalysisStatus = "analyzed" | "pending" | "creator_excluded";

export function parseCommentStatusFilter(value: string | null | undefined): CommentStatusFilter {
  if (value === "pending" || value === "analyzed" || value === "creator_excluded") {
    return value;
  }
  return "all";
}
