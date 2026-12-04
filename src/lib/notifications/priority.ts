import type { NotificationType } from "@/lib/enums";

// Named weights, not an if/else chain buried in logic (spec §15 of Phase
// 4.5: "keep priority rules configurable"). Roughly reflects the ordering
// you specified, but as data — swap this for a per-creator settings table
// later without touching the calculation itself.
export const NOTIFICATION_TYPE_WEIGHTS: Record<NotificationType, number> = {
  high_intent_lead: 100,
  pricing_inquiry: 90,
  service_lead: 70,
  important_complaint: 65,
  teaching_inquiry: 60,
  webinar_inquiry: 55,
  collaboration: 50,
  high_value_community_interaction: 40,
  strong_content_opportunity: 35,
};

export interface PriorityInput {
  type: NotificationType;
  leadScore?: number;
  urgency?: number;
}

// Priority = "should this interrupt the creator, and how loudly" — combines
// lead score AND urgency AND a type weight, but is itself neither of those
// (spec §8: never collapse the three into one score).
export function computeNotificationPriority(input: PriorityInput): number {
  const base = NOTIFICATION_TYPE_WEIGHTS[input.type] ?? 30;
  const leadBoost = (input.leadScore ?? 0) * 0.3;
  const urgencyBoost = (input.urgency ?? 0) * 0.3;
  return Math.max(0, Math.min(100, Math.round(base * 0.4 + leadBoost + urgencyBoost)));
}
