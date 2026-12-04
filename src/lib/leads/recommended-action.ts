import type { LeadIntent } from "@/lib/enums";

// Deterministic lookup, not AI-generated (spec §10 of Phase 4.5 asks for a
// "recommended next action" per card — this is guidance text, not a reply
// draft; ReplyGenerator handles the actual draft).
const ACTIONS: Record<LeadIntent, string> = {
  SERVICE: "Reply with your service offering and next steps",
  AI_AGENT_BUILD: "Reply with your service offering and next steps",
  CONSULTING: "Reply with your service offering and next steps",
  TEACHING: "Share your teaching/mentoring options",
  TRAINING: "Share your training options",
  COURSE: "Share your course details",
  WEBINAR: "Share your next webinar date and registration link",
  RESOURCE: "Send the requested resource",
  COLLABORATION: "Follow up to discuss collaboration details",
  SPEAKING: "Follow up to discuss speaking details",
  OTHER: "Review and respond",
};

export function recommendedAction(intent: LeadIntent | null): string {
  if (!intent) return "Review and respond";
  return ACTIONS[intent];
}
