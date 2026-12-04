import { z } from "zod";
import { PRIMARY_CATEGORIES, LEAD_INTENTS, LEAD_STAGES } from "@/lib/enums";

// Structured AI output (spec §17 of the re-alignment). AI extracts facts;
// everything downstream (score, notification, cluster) is deterministic app
// logic reading this shape — see src/lib/leads/score.ts and callers.
export const CommentAnalysisOutputSchema = z.object({
  primaryCategory: z.enum(PRIMARY_CATEGORIES),
  secondaryCategories: z.array(z.enum(PRIMARY_CATEGORIES)).default([]),
  topic: z.string().min(1).max(80),
  subtopic: z.string().max(80).nullable().default(null),
  sentiment: z.enum(["positive", "negative", "neutral", "mixed"]),
  intent: z.string().max(80).nullable().default(null),

  // Independent signals — a comment can be content AND business AND community at once.
  contentSignal: z.boolean(),
  businessSignal: z.boolean(),
  communitySignal: z.boolean(),

  // Only meaningful when businessSignal is true; AI leaves these null otherwise.
  leadIntent: z.enum(LEAD_INTENTS).nullable().default(null),
  leadStage: z.enum(LEAD_STAGES).nullable().default(null),

  requiresReply: z.boolean(),
  requiresHumanReview: z.boolean(),
  confidence: z.number().min(0).max(1),
  extractedQuestion: z.string().max(300).nullable().default(null),
  extractedRequest: z.string().max(300).nullable().default(null),
  entities: z.array(z.string()).default([]),
  reasoningSummary: z.string().max(240).nullable().default(null),
});

export type CommentAnalysisOutput = z.infer<typeof CommentAnalysisOutputSchema>;
