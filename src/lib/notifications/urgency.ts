import type { LeadStage } from "@/lib/enums";

export interface UrgencyInput {
  leadStage: LeadStage | null;
  primaryCategory: string;
  requiresHumanReview: boolean;
  /** How long the interaction has sat unaddressed, in hours. */
  ageHours: number;
}

// Deliberately separate from Lead.score (spec §8 of Phase 4.5): score is
// "how commercially/educationally valuable is this person", urgency is "how
// quickly should I respond". A low-value but time-sensitive complaint can
// out-rank a high-value but unhurried inquiry — collapsing them into one
// number would lose that distinction.
export function computeUrgency(input: UrgencyInput): number {
  let urgency = 10;

  const stageUrgency: Partial<Record<LeadStage, number>> = {
    pricing: 60,
    high_intent: 70,
    follow_up_required: 65,
    qualification: 40,
  };
  if (input.leadStage) urgency = Math.max(urgency, stageUrgency[input.leadStage] ?? urgency);

  if (input.primaryCategory === "NEGATIVE_FEEDBACK") urgency = Math.max(urgency, 55);
  if (input.primaryCategory === "TECHNICAL_CORRECTION") urgency = Math.max(urgency, 35);
  if (input.requiresHumanReview) urgency = Math.max(urgency, 30);

  // An item that's been waiting a long time gets a modest boost so it isn't
  // permanently buried under fresher, equally-important items.
  if (input.ageHours > 72) urgency += 15;
  else if (input.ageHours > 24) urgency += 8;

  return Math.max(0, Math.min(100, Math.round(urgency)));
}
