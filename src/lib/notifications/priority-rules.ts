import type { CommentAnalysisOutput } from "@/lib/ai/schema";
import type { NotificationType } from "@/lib/enums";

export interface NotificationDecision {
  type: NotificationType;
  title: string;
  body: string;
}

// Deterministic gate (spec §9 of the re-alignment): most comments produce no
// notification. Only the trigger list from the spec fires one, and each
// comment produces at most one (first match wins, most urgent first).
export function decideNotification(input: {
  output: CommentAnalysisOutput;
  leadScore?: number;
  communityState?: string | null;
}): NotificationDecision | null {
  const { output, leadScore = 0, communityState } = input;

  if (output.leadIntent === "SERVICE" || output.leadIntent === "AI_AGENT_BUILD" || output.leadIntent === "CONSULTING") {
    return leadScore >= 70
      ? { type: "high_intent_lead", title: "Potential high-intent client detected", body: output.extractedRequest ?? output.topic }
      : { type: "service_lead", title: "Someone may need your AI automation service", body: output.extractedRequest ?? output.topic };
  }
  if (output.leadStage === "pricing") {
    return { type: "pricing_inquiry", title: "Pricing question from your audience", body: output.extractedQuestion ?? output.topic };
  }
  if (output.leadIntent === "TEACHING" || output.leadIntent === "TRAINING" || output.leadIntent === "COURSE") {
    return { type: "teaching_inquiry", title: "Someone is asking about learning AI automation", body: output.extractedQuestion ?? output.topic };
  }
  if (output.leadIntent === "WEBINAR") {
    return { type: "webinar_inquiry", title: "Someone is asking about your webinar", body: output.extractedQuestion ?? output.topic };
  }
  if (output.leadIntent === "COLLABORATION" || output.leadIntent === "SPEAKING") {
    return { type: "collaboration", title: "Someone wants to collaborate", body: output.extractedRequest ?? output.topic };
  }
  if (output.primaryCategory === "NEGATIVE_FEEDBACK" && output.requiresHumanReview) {
    return { type: "important_complaint", title: "A complaint needs your attention", body: output.extractedRequest ?? output.topic };
  }
  if (communityState === "superfan" || communityState === "potential_collaborator") {
    return { type: "high_value_community_interaction", title: "One of your most active community members engaged", body: output.topic };
  }
  return null;
}

export function decideOpportunityNotification(opportunity: { totalScore: number; topic: string }): NotificationDecision | null {
  if (opportunity.totalScore >= 70) {
    return { type: "strong_content_opportunity", title: "Strong content opportunity detected", body: opportunity.topic };
  }
  return null;
}
