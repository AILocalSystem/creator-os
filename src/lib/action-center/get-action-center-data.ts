import { db } from "@/lib/db";
import { getAuthorDisplay, getContentTitle } from "@/lib/display";
import { recommendedAction } from "@/lib/leads/recommended-action";
import type { LeadIntent } from "@/lib/enums";

const TEACHING_INTENTS: LeadIntent[] = ["TEACHING", "TRAINING", "COURSE"];

// Everything here reads real tables — nothing is hard-coded (spec §17 of
// Phase 4.5: "the exact numbers must come from the current dataset"). If no
// analysis has run yet, business/content/attention are legitimately empty;
// community can still be non-empty since it only needs raw interaction
// history, not AI output.
export async function getActionCenterData(options?: { accountIds?: string[] }) {
  const accountIds = options?.accountIds;
  const accountFilter = accountIds ? { accountId: { in: accountIds } } : undefined;

  const [leads, communityMembers, opportunities, attentionAnalyses, failedRuns] = await Promise.all([
    db.lead.findMany({
      where: {
        status: { notIn: ["not_relevant", "closed"] },
        ...(accountIds
          ? {
              OR: [
                { interaction: { accountId: { in: accountIds } } },
                { content: { accountId: { in: accountIds } } },
              ],
            }
          : {}),
      },
      orderBy: { score: "desc" },
      include: {
        interaction: {
          select: {
            id: true,
            text: true,
            platform: true,
            authorName: true,
            authorUsername: true,
            analysis: { select: { confidence: true } },
          },
        },
        content: { select: { title: true, caption: true } },
      },
    }),
    db.communityMember.findMany({
      where: accountIds
        ? { audienceMember: { interactions: { some: { accountId: { in: accountIds } } } } }
        : undefined,
      include: { audienceMember: true },
      orderBy: { computedAt: "desc" },
    }),
    db.contentOpportunity.findMany({
      where: accountIds
        ? { clusters: { some: { members: { some: { interaction: { accountId: { in: accountIds } } } } } } }
        : undefined,
      orderBy: { totalScore: "desc" },
      take: 10,
      include: {
        clusters: {
          include: {
            members: {
              where: accountIds ? { interaction: { accountId: { in: accountIds } } } : undefined,
              include: { interaction: { select: { text: true, platform: true } } },
            },
          },
        },
      },
    }),
    db.commentAnalysis.findMany({
      where: {
        ...(accountFilter ? { interaction: accountFilter } : {}),
        OR: [{ requiresHumanReview: true }, { primaryCategory: "NEGATIVE_FEEDBACK" }, { primaryCategory: "TECHNICAL_CORRECTION" }],
      },
      orderBy: { analyzedAt: "desc" },
      take: 25,
      include: { interaction: { select: { text: true, platform: true, authorName: true, authorUsername: true } } },
    }),
    db.systemLog.findMany({
      where: { category: "ai", level: "error" },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  const business = leads.map((lead) => ({
    id: lead.id,
    platform: lead.platform,
    author: lead.interaction ? getAuthorDisplay(lead.interaction) : null,
    contentTitle: lead.content ? getContentTitle(lead.content, { fallback: "" }) || null : null,
    commentText: lead.interaction?.text ?? null,
    intent: lead.intent as LeadIntent | null,
    stage: lead.stage,
    status: lead.status,
    score: lead.score,
    confidence: lead.interaction?.analysis?.confidence ?? null,
    factors: JSON.parse(lead.scoreFactors ?? "[]") as string[],
    recommendedAction: recommendedAction(lead.intent as LeadIntent | null),
  }));

  const community = communityMembers.map((cm) => ({
    id: cm.id,
    username: cm.audienceMember.username,
    state: cm.state,
    signals: JSON.parse(cm.signals) as Record<string, unknown>,
  }));

  const content = opportunities.map((opp) => {
    const evidence = opp.clusters.flatMap((c) => c.members);
    const platforms = [...new Set(evidence.map((m) => m.interaction.platform))];
    return {
      id: opp.id,
      title: opp.title,
      topic: opp.topic,
      totalScore: opp.totalScore,
      evidenceCount: evidence.length,
      platforms,
      topComments: evidence.slice(0, 5).map((m) => ({ text: m.interaction.text, platform: m.interaction.platform })),
    };
  });

  const attention = [
    ...attentionAnalyses.map((a) => ({
      kind: "review_needed" as const,
      reason: a.requiresHumanReview ? "Low confidence / needs review" : a.primaryCategory === "NEGATIVE_FEEDBACK" ? "Negative feedback" : "Technical correction",
      text: a.interaction.text,
      platform: a.interaction.platform,
      author: getAuthorDisplay(a.interaction),
      confidence: a.confidence,
    })),
    ...failedRuns.map((log) => ({
      kind: "analysis_failed" as const,
      reason: "AI analysis failed",
      text: log.message,
      platform: null,
      author: null,
      confidence: null,
    })),
  ];

  const counts = {
    business: business.filter((b) => b.intent && !TEACHING_INTENTS.includes(b.intent) && b.intent !== "WEBINAR").length,
    teaching: business.filter((b) => b.intent && TEACHING_INTENTS.includes(b.intent)).length,
    webinar: business.filter((b) => b.intent === "WEBINAR").length,
    meaningfulCommunity: community.length,
    returningEngagers: community.filter((c) => c.state === "returning_engager").length,
    collaborators: community.filter((c) => c.state === "potential_collaborator").length,
    contentOpportunities: content.filter((c) => c.totalScore >= 50).length,
    technicalCorrections: attentionAnalyses.filter((a) => a.primaryCategory === "TECHNICAL_CORRECTION").length,
    importantUnanswered: attentionAnalyses.filter((a) => a.requiresHumanReview).length,
  };

  return { business, community, content, attention, counts };
}

export type ActionCenterData = Awaited<ReturnType<typeof getActionCenterData>>;
