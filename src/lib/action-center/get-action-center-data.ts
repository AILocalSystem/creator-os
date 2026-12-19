import { db } from "@/lib/db";
import { isCreatorAudienceMember } from "@/lib/accounts/creator-identity";
import { getAuthorDisplay, getContentTitle } from "@/lib/display";
import { recommendedAction } from "@/lib/leads/recommended-action";
import type { LeadIntent } from "@/lib/enums";

const TEACHING_INTENTS: LeadIntent[] = ["TEACHING", "TRAINING", "COURSE"];
const ATTENTION_SYNC_LOOKBACK_DAYS = 14;

type SyncOperationBucket = "analysis" | "sync";

function getSyncOperationBucket(syncType: string): SyncOperationBucket {
  return syncType === "analysis" ? "analysis" : "sync";
}

function getFailedRunTimestamp(run: { finishedAt: Date | null; startedAt: Date }): Date {
  return run.finishedAt ?? run.startedAt;
}

function getSuccessRunTimestampMs(run: { finishedAt: Date | null; startedAt: Date }): number {
  return Math.max(run.startedAt.getTime(), run.finishedAt?.getTime() ?? 0);
}

function formatSyncFailureReason(bucket: SyncOperationBucket, status: string): string {
  if (bucket === "analysis") {
    return status === "partial" ? "AI analysis partial" : "AI analysis error";
  }
  return status === "partial" ? "Sync partial" : "Sync failed";
}

export type ActionCenterLeadFilter = "active" | "contacted" | "all";

// Everything here reads real tables — nothing is hard-coded (spec §17 of
// Phase 4.5: "the exact numbers must come from the current dataset"). If no
// analysis has run yet, business/content/attention are legitimately empty;
// community can still be non-empty since it only needs raw interaction
// history, not AI output.
export async function getActionCenterData(options?: {
  accountIds?: string[];
  now?: Date;
  leadFilter?: ActionCenterLeadFilter;
}) {
  const accountIds = options?.accountIds;
  const now = options?.now ?? new Date();
  const leadFilter = options?.leadFilter ?? "active";
  const lookbackSince = new Date(now.getTime() - ATTENTION_SYNC_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const accountFilter = accountIds ? { accountId: { in: accountIds } } : undefined;
  const hasScopedAccounts = accountIds === undefined || accountIds.length > 0;

  const [
    allScopedLeads,
    communityMembers,
    scopedAccounts,
    opportunities,
    attentionAnalyses,
    failedSyncRuns,
    successfulSyncRuns,
  ] = await Promise.all([
    db.lead.findMany({
      where: accountIds
        ? {
            OR: [
              { interaction: { accountId: { in: accountIds } } },
              { content: { accountId: { in: accountIds } } },
            ],
          }
        : undefined,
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
    hasScopedAccounts
      ? db.account.findMany({
          where: accountIds ? { id: { in: accountIds } } : undefined,
          select: { id: true, platform: true, platformAccountId: true, username: true },
        })
      : Promise.resolve([]),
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
    hasScopedAccounts
      ? db.syncRun.findMany({
          where: {
            ...(accountIds ? { accountId: { in: accountIds } } : {}),
            status: { in: ["error", "partial"] },
            OR: [
              { finishedAt: { gte: lookbackSince } },
              { finishedAt: null, startedAt: { gte: lookbackSince } },
            ],
          },
          include: {
            account: { select: { platform: true, username: true } },
          },
          orderBy: [{ finishedAt: "desc" }, { startedAt: "desc" }],
          take: 50,
        })
      : Promise.resolve([]),
    hasScopedAccounts
      ? db.syncRun.findMany({
          where: {
            ...(accountIds ? { accountId: { in: accountIds } } : {}),
            status: "success",
            OR: [
              { finishedAt: { gte: lookbackSince } },
              { finishedAt: null, startedAt: { gte: lookbackSince } },
            ],
          },
          select: {
            accountId: true,
            syncType: true,
            startedAt: true,
            finishedAt: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const activeLeads = allScopedLeads.filter(
    (lead) => lead.status !== "contacted" && lead.status !== "not_relevant" && lead.status !== "closed"
  );
  const contactedLeads = allScopedLeads.filter((lead) => lead.status === "contacted");
  const selectedLeads =
    leadFilter === "all"
      ? allScopedLeads
      : leadFilter === "contacted"
        ? contactedLeads
        : activeLeads;

  const mapLeadItem = (lead: (typeof allScopedLeads)[number]) => ({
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
  });

  const business = selectedLeads.map(mapLeadItem);

  const community = communityMembers
    .filter((cm) => !isCreatorAudienceMember(scopedAccounts, cm.audienceMember))
    .map((cm) => ({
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

  const latestSuccessByBucket = new Map<string, number>();
  for (const run of successfulSyncRuns) {
    const key = `${run.accountId}:${getSyncOperationBucket(run.syncType)}`;
    const ts = getSuccessRunTimestampMs(run);
    const existing = latestSuccessByBucket.get(key);
    if (existing === undefined || ts > existing) {
      latestSuccessByBucket.set(key, ts);
    }
  }

  const unresolvedFailedRuns = failedSyncRuns
    .filter((run) => {
      const failedTs = getFailedRunTimestamp(run).getTime();
      if (failedTs < lookbackSince.getTime()) return false;
      const key = `${run.accountId}:${getSyncOperationBucket(run.syncType)}`;
      const latestSuccessTs = latestSuccessByBucket.get(key);
      return latestSuccessTs === undefined || latestSuccessTs <= failedTs;
    })
    .sort((a, b) => getFailedRunTimestamp(b).getTime() - getFailedRunTimestamp(a).getTime())
    .slice(0, 10);

  const attention = [
    ...attentionAnalyses.map((a) => ({
      kind: "review_needed" as const,
      reason: a.requiresHumanReview
        ? "Low confidence / needs review"
        : a.primaryCategory === "NEGATIVE_FEEDBACK"
          ? "Negative feedback"
          : "Technical correction",
      text: a.interaction.text,
      platform: a.interaction.platform,
      author: getAuthorDisplay(a.interaction),
      confidence: a.confidence,
      timestamp: a.analyzedAt.toISOString(),
    })),
    ...unresolvedFailedRuns.map((run) => {
      const bucket = getSyncOperationBucket(run.syncType);
      return {
        kind: bucket === "analysis" ? ("analysis_failed" as const) : ("sync_failed" as const),
        reason: formatSyncFailureReason(bucket, run.status),
        text:
          run.errorMessage?.trim() ||
          (bucket === "analysis" ? "Comment analysis did not complete." : "Account sync failed."),
        platform: run.account.platform,
        author: getAuthorDisplay({ authorUsername: run.account.username }),
        confidence: null,
        timestamp: getFailedRunTimestamp(run).toISOString(),
      };
    }),
  ];

  const counts = {
    business: activeLeads.filter(
      (b) => b.intent && !TEACHING_INTENTS.includes(b.intent as LeadIntent) && b.intent !== "WEBINAR"
    ).length,
    teaching: activeLeads.filter(
      (b) => b.intent && TEACHING_INTENTS.includes(b.intent as LeadIntent)
    ).length,
    webinar: activeLeads.filter((b) => b.intent === "WEBINAR").length,
    meaningfulCommunity: community.length,
    returningEngagers: community.filter((c) => c.state === "returning_engager").length,
    collaborators: community.filter((c) => c.state === "potential_collaborator").length,
    contentOpportunities: content.filter((c) => c.totalScore >= 50).length,
    technicalCorrections: attentionAnalyses.filter((a) => a.primaryCategory === "TECHNICAL_CORRECTION").length,
    importantUnanswered: attentionAnalyses.filter((a) => a.requiresHumanReview).length,
  };

  return {
    business,
    community,
    content,
    attention,
    counts,
    activeBusinessCount: activeLeads.length,
    contactedCount: contactedLeads.length,
    allBusinessCount: allScopedLeads.length,
  };
}

export type ActionCenterData = Awaited<ReturnType<typeof getActionCenterData>>;
