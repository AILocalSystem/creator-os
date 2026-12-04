import { LEAD_INTENTS, type LeadIntent } from "@/lib/enums";

// Defense-in-depth, not the primary gate (spec §7 of Phase 4.5). The primary
// gate is already structural: the Anthropic tool-use call constrains
// leadIntent to LEAD_INTENTS via its JSON schema enum, and
// CommentAnalysisOutputSchema (Zod) rejects anything else before it reaches
// the DB — see src/lib/ai/analyze-comment.ts's retry-then-reject pipeline.
// This function exists for the case a model (this one or a future
// OpenAI/Google provider) returns an intent as free text instead of hitting
// the enum exactly — it maps common phrasings to a canonical LEAD_INTENTS
// value so a near-miss doesn't burn a retry, and returns null (never a
// made-up value) when nothing matches.
const PATTERNS: [LeadIntent, RegExp][] = [
  ["AI_AGENT_BUILD", /\b(ai agent|build (an? )?(agent|bot)|make (this |an? )?(agent|bot)|need (this )?(exact )?agent)\b/i],
  ["SERVICE", /\b(automation service|automate|build this for (my|our)|do this for (my|our)|hire you|outsource)\b/i],
  ["CONSULTING", /\bconsult(ing)?\b/i],
  ["TEACHING", /\b(teach|1[- ]on[- ]1|mentor|coach)\b/i],
  ["TRAINING", /\btrain(ing)?\b/i],
  ["WEBINAR", /\bwebinar\b/i],
  ["COURSE", /\bcourse\b/i],
  ["RESOURCE", /\b(send (me )?the|workflow file|template|resource|link please)\b/i],
  ["COLLABORATION", /\b(collab|speak at|partner(ship)?)\b/i],
  ["SPEAKING", /\bspeak(ing)? at\b/i],
];

export function normalizeLeadIntent(raw: string | null | undefined): LeadIntent | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if ((LEAD_INTENTS as readonly string[]).includes(trimmed)) return trimmed as LeadIntent;

  for (const [intent, pattern] of PATTERNS) {
    if (pattern.test(trimmed)) return intent;
  }
  return null;
}
