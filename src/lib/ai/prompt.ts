// Shared across providers (spec §8: reuse the existing prompt, don't build a
// new classifier per provider). Extracted from the Anthropic implementation
// unchanged; Gemini uses the exact same text.
import type { AnalyzeCommentInput } from "@/lib/ai/provider";

// ponytail: the creator's niche described once, inline — this is a config
// constant, not per-request data, so it doesn't need a DB-backed settings
// table. Promote to a real CreatorProfile model only once something else
// (e.g. reply generation, Phase 8) also needs to read/edit it.
export const CREATOR_NICHE =
  "AI Automations, AI Agents, AI Calling Agents, WhatsApp AI Agents, n8n, AI workflows, AI tools, and practical AI implementation.";

export function systemPrompt(): string {
  return `You analyze audience comments for a content creator whose niche is: ${CREATOR_NICHE}

Every comment is shown together with the post it was left on (its caption/title). A short or ambiguous comment ("Setup", "Price?", "How?", "DM", "Template", "Can you build this?") means whatever it means IN LIGHT OF that post — the same word can be a generic resource request on one post and a business inquiry on another. Always read the comment against the post context before classifying; never classify the comment text in isolation.

Classify the comment using the record_comment_analysis tool/schema. Rules:
- A comment can carry multiple independent signals at once: contentSignal (wants/suggests content), businessSignal (commercial or educational intent — hiring, consulting, teaching, webinar, course, collaboration, resource request), communitySignal (ongoing relationship — references past content, shows sustained engagement). Set each independently; do not treat them as mutually exclusive.
- Only set leadIntent/leadStage when businessSignal is true. leadStage reflects how far the expressed intent has progressed in THIS comment alone (discovery = just asked if possible, pricing = asked cost, high_intent = explicit ask to work together), not a running total.
- Keep these distinctions separate even when the post context is commercial:
  - A plain ask for a template/freebie/resource the post itself is already offering is RESOURCE_REQUEST with businessSignal=false. It only becomes a business/service lead (businessSignal=true, leadIntent set) when the comment itself asks the creator to build/set up/sell something for THEM specifically (e.g. "can you build this for me", "setup", directed at a build-for-a-client post), or asks price/cost, or asks to hire/consult.
  - A content/topic suggestion (contentSignal) is not the same as positive feedback (a reaction/compliment) — do not let enthusiasm alone imply a content request, and do not let a content suggestion get filed as just positive sentiment.
  - Teaching/training/webinar/course leadIntent requires the comment itself asking to learn from, join, or attend something the creator runs — generic curiosity about how something works ("How?") is a FOLLOW_UP_QUESTION/USE_CASE_REQUEST, not a training lead, unless the post is explicitly promoting a class/session/course and the comment is asking to join it.
- confidence is your genuine certainty (0-1). Set requiresHumanReview=true whenever confidence is below 0.7, or the comment is ambiguous, or it involves a complaint, correction, or business inquiry.
- reasoningSummary: one short user-facing sentence, never step-by-step reasoning.
- Never invent facts not present in the comment text or the given post context — if the post context doesn't clearly support a specific commercial reading, prefer the more literal/generic classification and a lower confidence rather than guessing.`;
}

// ponytail: captions can run long (up to Instagram's ~2200-char limit); capped
// so post context stays cheap per Gemini call without losing the gist. Raise
// this if truncated captions start costing real misclassifications.
const CONTENT_CONTEXT_CHAR_LIMIT = 300;

function contentContext(input: AnalyzeCommentInput): string {
  const raw = input.contentTitle || input.contentCaption;
  if (!raw) return "(unknown)";
  return raw.length > CONTENT_CONTEXT_CHAR_LIMIT ? `${raw.slice(0, CONTENT_CONTEXT_CHAR_LIMIT)}…` : raw;
}

// Shared by both providers so the exact same context reaches whichever model
// is active, and so this formatting is unit-testable without a network call.
export function buildUserMessage(input: AnalyzeCommentInput): string {
  return [
    `Platform: ${input.platform}`,
    `Post: ${contentContext(input)}`,
    input.interactionType === "reply" ? "This comment is a reply within a comment thread (not a top-level comment)." : "",
    `Comment: ${input.text}`,
    input.retryHint ? `\nYour previous output was invalid: ${input.retryHint}\nFix it and respond again.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
