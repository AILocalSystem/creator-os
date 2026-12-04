// Draft-only, by design (spec §18/§19 of Phase 4.5): nothing in this module
// or its callers publishes to any platform. It returns a string; the Action
// Center displays it for the creator to copy, edit, and send themselves.
export type ReplyKind = "comment" | "lead" | "teaching" | "webinar" | "resource" | "collaboration";

export interface ReplyContext {
  authorName?: string | null;
  commentText: string;
  topic?: string | null;
  extractedRequest?: string | null;
}

export interface ReplyGenerator {
  generate(kind: ReplyKind, context: ReplyContext): Promise<string>;
}

// Template-based, not AI-backed (spec §19 explicitly allows "mocked or local"
// for this phase) — works without an API key. Swap for an AIProvider-backed
// implementation later behind the same interface; callers don't change.
const TEMPLATES: Record<ReplyKind, (ctx: ReplyContext) => string> = {
  comment: (ctx) => `Hey ${ctx.authorName ?? "there"}, thanks for the comment! ${ctx.extractedRequest ? `Re: "${ctx.extractedRequest}" — ` : ""}glad it was useful.`,
  lead: (ctx) => `Hi ${ctx.authorName ?? "there"}, thanks for reaching out${ctx.topic ? ` about ${ctx.topic}` : ""}. Happy to talk through what you need — could you share a bit more about your business and timeline?`,
  teaching: (ctx) => `Hi ${ctx.authorName ?? "there"}, I do take on students/teams for this. Let me know what you're looking to learn and I'll point you in the right direction.`,
  webinar: (ctx) => `Hi ${ctx.authorName ?? "there"}, thanks for asking! I'll share webinar details as soon as the next one is scheduled — stay tuned.`,
  resource: (ctx) => `Hey ${ctx.authorName ?? "there"}, sending the resource your way — check your DMs!`,
  collaboration: (ctx) => `Hi ${ctx.authorName ?? "there"}, would love to hear more about what you have in mind — feel free to DM the details.`,
};

export class TemplateReplyGenerator implements ReplyGenerator {
  async generate(kind: ReplyKind, context: ReplyContext): Promise<string> {
    return TEMPLATES[kind](context);
  }
}
