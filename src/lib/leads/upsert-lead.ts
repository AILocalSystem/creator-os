import { db } from "@/lib/db";
import { scoreLead } from "@/lib/leads/score";
import type { CommentAnalysisOutput } from "@/lib/ai/schema";

// Deterministic reaction to AI output (spec §5/§6 of the re-alignment): the
// AI only sets businessSignal/leadIntent/leadStage; this function decides
// whether that becomes a Lead row and computes its score. Attribution is
// whatever the interaction actually has — never invented.
export async function upsertLeadFromAnalysis(interactionId: string, output: CommentAnalysisOutput) {
  if (!output.businessSignal || !output.leadIntent) return null;

  const interaction = await db.interaction.findUniqueOrThrow({
    where: { id: interactionId },
    select: { id: true, platform: true, contentId: true, conversationId: true, audienceMemberId: true },
  });

  let isRepeatInteractor = false;
  if (interaction.audienceMemberId) {
    const member = await db.audienceMember.findUnique({
      where: { id: interaction.audienceMemberId },
      select: { interactionCount: true },
    });
    isRepeatInteractor = (member?.interactionCount ?? 0) > 1;
  }

  const { score, factors } = scoreLead({
    leadIntent: output.leadIntent,
    leadStage: output.leadStage,
    primaryCategory: output.primaryCategory,
    confidence: output.confidence,
    extractedRequest: output.extractedRequest,
    isRepeatInteractor,
  });

  return db.lead.upsert({
    where: { interactionId },
    create: {
      interactionId,
      audienceMemberId: interaction.audienceMemberId,
      contentId: interaction.contentId,
      conversationId: interaction.conversationId,
      platform: interaction.platform,
      intent: output.leadIntent,
      stage: output.leadStage ?? "discovery",
      score,
      scoreFactors: JSON.stringify(factors),
      suggestedResponse: output.extractedRequest,
    },
    update: {
      intent: output.leadIntent,
      stage: output.leadStage ?? "discovery",
      score,
      scoreFactors: JSON.stringify(factors),
    },
  });
}
