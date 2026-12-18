import { z } from "zod";
import { EDITORIAL_FORMATS } from "@/lib/intelligence/classification-constants";

export const GeminiRecommendationExperimentSchema = z.object({
  whatToChangeOrTest: z.string().trim().min(1).max(240),
  whatToObserve: z.string().trim().min(1).max(240),
});

// Mirrors src/lib/ai/schema.ts's philosophy: the AI only supplies the
// qualitative synthesis (what to make, why, the angle, the hook) and which
// demands it drew from. It never supplies scores — demandStrength,
// businessRelevance, performanceEvidence, businessEvidence, and confidence
// are always looked up deterministically from our own data afterward (see
// generate-recommendations.ts), so a malformed or hallucinated number from
// the model can never reach the UI or database.
export const GeminiRecommendationSchema = z.object({
  topic: z.string().min(1).max(120),
  // Required, evidence-only restatement — separate from the narrative/
  // creative fields below so a recommendation can show "what the evidence
  // says" and "what Creator OS is suggesting" as two distinct things (never
  // presenting the creative angle as an observed audience fact).
  evidenceBasis: z.string().min(1).max(400),
  whyAudienceWantsIt: z.string().min(1).max(400),
  underlyingProblem: z.string().min(1).max(400),
  suggestedAngle: z.string().min(1).max(300),
  suggestedHook: z.string().min(1).max(200),
  // Which of the demand keys we supplied this recommendation is built from —
  // validated against the actual supplied set in generate-recommendations.ts
  // (a key the model invents is dropped, never trusted at face value).
  sourceDemandKeys: z.array(z.string().min(1)).min(1).max(5),
  // Optional Phase 7D 3-signal synthesis fields (kept optional/nullable so
  // legacy mock responses and existing provider JSON schemas stay 100% valid).
  mainTopic: z.string().trim().min(1).max(100).optional().nullable(),
  whyRelevant: z.string().trim().min(1).max(400).optional().nullable(),
  suggestedVideoStyle: z.enum(EDITORIAL_FORMATS).optional().nullable(),
  citedPerformanceTopic: z.string().trim().min(1).max(100).optional().nullable(),
  experiment: GeminiRecommendationExperimentSchema.optional().nullable(),
});

export const GeminiRecommendationsOutputSchema = z.array(GeminiRecommendationSchema).min(1).max(5);

export type GeminiRecommendation = z.infer<typeof GeminiRecommendationSchema>;
