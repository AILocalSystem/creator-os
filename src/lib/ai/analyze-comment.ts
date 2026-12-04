import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { env } from "@/lib/env";
import { QuotaExceededError, type AIProvider } from "@/lib/ai/provider";
import { CommentAnalysisOutputSchema, type CommentAnalysisOutput } from "@/lib/ai/schema";
import { normalizeLeadIntent } from "@/lib/leads/normalize-intent";
import { LEAD_INTENTS } from "@/lib/enums";

function activeModelName(): string {
  return env.AI_PROVIDER === "google" ? env.GEMINI_MODEL : "claude-sonnet-4-5";
}

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export type AnalyzeResult =
  | { status: "skipped_unchanged" }
  | { status: "skipped_missing_content" }
  | { status: "skipped_creator_authored" }
  | { status: "analyzed"; output: CommentAnalysisOutput }
  | { status: "failed"; error: string };

// spec §9/§36: hash-check to skip unchanged comments, validate AI output with
// Zod, retry once on failure, never persist malformed data, log failures.
export async function analyzeInteraction(interactionId: string, provider: AIProvider): Promise<AnalyzeResult> {
  const interaction = await db.interaction.findUnique({
    where: { id: interactionId },
    include: {
      content: { select: { title: true, caption: true } },
      analysis: { select: { inputHash: true } },
      account: { select: { platformAccountId: true, username: true } },
    },
  });
  if (!interaction) return { status: "skipped_missing_content" };

  // The creator's own comments/replies on their own content are not audience
  // data — they must never be classified as leads or trigger notifications.
  // The interaction row itself is untouched either way, just excluded here
  // (before any AI call, so it also never burns Gemini quota on non-audience
  // text).
  //
  // Meta's Instagram Login API returns a DIFFERENT id for the same account
  // depending on the endpoint: `/me` (stored as Account.platformAccountId)
  // does not match a comment's own `from.id` (stored as authorExternalId) —
  // confirmed against real data, where the creator's 62 own comments all
  // carried a `from.id` distinct from their platformAccountId. Username is
  // unique per Instagram account and consistent across both surfaces, so it
  // is checked as well; the id check stays as defense-in-depth.
  const isCreatorAuthored =
    (interaction.authorExternalId && interaction.authorExternalId === interaction.account.platformAccountId) ||
    (interaction.authorUsername && interaction.authorUsername === interaction.account.username);
  if (isCreatorAuthored) {
    return { status: "skipped_creator_authored" };
  }

  const inputHash = hashText(interaction.text);
  if (interaction.analysis?.inputHash === inputHash) {
    return { status: "skipped_unchanged" };
  }

  const providerName = env.AI_PROVIDER;
  const modelName = activeModelName();
  let lastError = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await provider.analyzeComment({
        text: interaction.text,
        platform: interaction.platform,
        contentTitle: interaction.content?.title,
        contentCaption: interaction.content?.caption,
        interactionType: interaction.interactionType,
        retryHint: attempt > 0 ? lastError : undefined,
      });

      // Coerce a near-miss free-text leadIntent to canonical vocabulary
      // before validation (defense-in-depth — see normalize-intent.ts).
      // The primary gate is still Zod below: an unmapped value is rejected,
      // never invented.
      if (
        raw &&
        typeof raw === "object" &&
        "leadIntent" in raw &&
        typeof (raw as { leadIntent: unknown }).leadIntent === "string" &&
        !(LEAD_INTENTS as readonly string[]).includes((raw as { leadIntent: string }).leadIntent)
      ) {
        (raw as { leadIntent: string | null }).leadIntent = normalizeLeadIntent((raw as { leadIntent: string }).leadIntent);
      }

      const parsed = CommentAnalysisOutputSchema.safeParse(raw);
      if (!parsed.success) {
        lastError = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
        continue;
      }

      const output = parsed.data;
      await db.commentAnalysis.upsert({
        where: { interactionId },
        create: {
          interactionId,
          primaryCategory: output.primaryCategory,
          secondaryCategories: JSON.stringify(output.secondaryCategories),
          topic: output.topic,
          subtopic: output.subtopic,
          sentiment: output.sentiment,
          intent: output.intent,
          contentSignal: output.contentSignal,
          businessSignal: output.businessSignal,
          communitySignal: output.communitySignal,
          leadIntent: output.leadIntent,
          leadStage: output.leadStage,
          requiresReply: output.requiresReply,
          requiresHumanReview: output.requiresHumanReview || output.confidence < 0.7,
          confidence: output.confidence,
          extractedQuestion: output.extractedQuestion,
          extractedRequest: output.extractedRequest,
          entities: JSON.stringify(output.entities),
          reasoningSummary: output.reasoningSummary,
          modelProvider: providerName,
          modelName,
          inputHash,
        },
        update: {
          primaryCategory: output.primaryCategory,
          secondaryCategories: JSON.stringify(output.secondaryCategories),
          topic: output.topic,
          subtopic: output.subtopic,
          sentiment: output.sentiment,
          intent: output.intent,
          contentSignal: output.contentSignal,
          businessSignal: output.businessSignal,
          communitySignal: output.communitySignal,
          leadIntent: output.leadIntent,
          leadStage: output.leadStage,
          requiresReply: output.requiresReply,
          requiresHumanReview: output.requiresHumanReview || output.confidence < 0.7,
          confidence: output.confidence,
          extractedQuestion: output.extractedQuestion,
          extractedRequest: output.extractedRequest,
          entities: JSON.stringify(output.entities),
          reasoningSummary: output.reasoningSummary,
          modelProvider: providerName,
          modelName,
          inputHash,
          analyzedAt: new Date(),
        },
      });

      return { status: "analyzed", output };
    } catch (err) {
      // Quota exhaustion isn't a per-comment problem — retrying this
      // interaction or moving to the next one would just hammer the API
      // again. Propagate so the caller (run-analysis.ts) can stop the whole
      // batch gracefully (spec §10 of the Gemini switch).
      if (err instanceof QuotaExceededError) throw err;
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  await logger.error("ai", "Comment analysis failed after retry", { interactionId, error: lastError });
  return { status: "failed", error: lastError };
}
