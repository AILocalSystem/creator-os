import type { LeadIntent, LeadStage } from "@/lib/enums";

export interface LeadScoreInput {
  leadIntent: LeadIntent | null;
  leadStage: LeadStage | null;
  primaryCategory: string;
  confidence: number;
  extractedRequest: string | null;
  /** Deterministic DB fact (AudienceMember.interactionCount > 1) — not an AI signal. */
  isRepeatInteractor: boolean;
}

export interface LeadScoreResult {
  score: number;
  factors: string[];
}

// Pure, deterministic (spec §5/§7 of the re-alignment): AI extracts signals,
// this function turns them into a 0-100 score with a human-readable factor
// list — never an opaque number.
const INTENT_BASE: Record<LeadIntent, number> = {
  SERVICE: 40,
  CONSULTING: 35,
  AI_AGENT_BUILD: 40,
  TEACHING: 20,
  TRAINING: 20,
  WEBINAR: 15,
  COURSE: 15,
  RESOURCE: 10,
  COLLABORATION: 20,
  SPEAKING: 20,
  OTHER: 10,
};

const STAGE_BONUS: Record<LeadStage, number> = {
  discovery: 5,
  interest: 10,
  information_request: 15,
  pricing: 25,
  qualification: 30,
  high_intent: 35,
  follow_up_required: 20,
  converted: 40,
  lost: -50,
  not_a_lead: -100,
};

export function scoreLead(input: LeadScoreInput): LeadScoreResult {
  if (!input.leadIntent) return { score: 0, factors: [] };

  const factors: string[] = [];
  let score = INTENT_BASE[input.leadIntent];
  factors.push(`Expressed ${input.leadIntent.replace(/_/g, " ").toLowerCase()} intent`);

  if (input.leadStage) {
    score += STAGE_BONUS[input.leadStage];
    if (input.leadStage === "pricing") factors.push("Asked about pricing");
    if (input.leadStage === "high_intent") factors.push("High-intent language — explicit ask to work together");
    if (input.leadStage === "qualification") factors.push("Business details being qualified");
    if (input.leadStage === "converted") factors.push("Indicates the deal already progressed");
  }

  if (input.primaryCategory === "SERVICE_REQUEST" || input.primaryCategory === "BUYING_INTENT") {
    score += 10;
    factors.push("Categorized as an explicit service/buying request");
  }

  if (input.extractedRequest) {
    score += 5;
    factors.push("Specific request extracted from the comment");
  }

  if (input.isRepeatInteractor) {
    score += 10;
    factors.push("Repeat interactor with the creator's content");
  }

  // Low-confidence classifications get dampened rather than dropped, so a
  // shaky read still surfaces (probably with requiresHumanReview) instead of
  // silently scoring 0.
  score = Math.round(score * Math.min(1, Math.max(0.5, input.confidence)));
  score = Math.max(0, Math.min(100, score));

  return { score, factors };
}
