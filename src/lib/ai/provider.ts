import type { CommentAnalysisOutput } from "@/lib/ai/schema";

export interface AnalyzeCommentInput {
  text: string;
  platform: string;
  contentTitle?: string | null;
  /** Real Instagram posts rarely have a title — this is the actual post context in practice. */
  contentCaption?: string | null;
  /** "comment" | "reply" | ... — lets the model know when a comment is part of a thread. */
  interactionType?: string;
  /** Set on the retry attempt only — tells the model what was wrong with its first output. */
  retryHint?: string;
}

// One interface, swappable concrete implementations (anthropic-provider.ts,
// gemini-provider.ts) — callers (analyze-comment, run-analysis, lead
// scoring, topic engine, notifications, Action Center) depend only on this
// interface and never know which provider is active.
export interface AIProvider {
  analyzeComment(input: AnalyzeCommentInput): Promise<unknown>;
}

// Provider-agnostic so analyze-comment.ts/run-analysis.ts can catch it
// without importing a specific provider (Gemini free-tier quota exhaustion
// is the first case that needs this — see gemini-provider.ts).
export class QuotaExceededError extends Error {
  constructor(message = "AI provider quota/rate limit reached") {
    super(message);
    this.name = "QuotaExceededError";
  }
}

export type { CommentAnalysisOutput };
