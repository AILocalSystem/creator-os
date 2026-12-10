import { db } from "@/lib/db";
import {
  isCreatorAudienceMember,
  isCreatorAuthoredInteraction,
} from "@/lib/accounts/creator-identity";
import type { CommunityState } from "@/lib/enums";

const MEANINGFUL_CATEGORIES = new Set([
  "BEGINNER_QUESTION",
  "ADVANCED_QUESTION",
  "FOLLOW_UP_QUESTION",
  "TUTORIAL_REQUEST",
  "USE_CASE_REQUEST",
]);

export interface CommunitySignals {
  interactionCount: number;
  postsEngaged: number;
  topicsSpan: number;
  weeksActive: number;
  meaningfulQuestions: number;
  technicalCorrections: number;
  hasCollaborationIntent: boolean;
}

// Pure classifier (spec §8/§10 of the re-alignment): explainable thresholds
// over observable interaction history, never a single interaction, never an
// inferred personal attribute — signals are all counts/durations from our
// own data. Priority order below is most-specific-first.
export function classifyCommunityState(s: CommunitySignals): CommunityState | null {
  if (s.interactionCount < 2) return null;
  if (s.interactionCount >= 8 && s.postsEngaged >= 5 && s.weeksActive >= 3) return "superfan";
  if (s.meaningfulQuestions >= 3 && s.technicalCorrections >= 1) return "expert_or_peer";
  if (s.hasCollaborationIntent) return "potential_collaborator";
  if (s.interactionCount >= 4 && s.meaningfulQuestions >= 2) return "meaningful_contributor";
  if (s.interactionCount >= 3 && s.postsEngaged >= 2) return "returning_engager";
  return null;
}

// `accountId`, when given, scopes both which audience members are considered
// and which of their interactions count toward the signals — so a scoped run
// for a real account never mixes in a member's history with any other
// account (mock or otherwise). Omitting it preserves the original
// full-dataset behavior.
export async function computeCommunityMembers(options?: { accountId?: string }) {
  const accountId = options?.accountId;
  const creatorAccounts = await db.account.findMany({
    where: accountId ? { id: accountId } : undefined,
    select: { id: true, platform: true, platformAccountId: true, username: true },
  });

  if (accountId && creatorAccounts.length === 0) {
    return [];
  }

  // Remove any stale derived CommunityMember rows belonging to the scoped
  // creator identity without touching AudienceMember, Interaction, or
  // CommentAnalysis rows.
  if (creatorAccounts.length > 0) {
    const existingCommunity = await db.communityMember.findMany({
      where: accountId
        ? { audienceMember: { interactions: { some: { accountId } } } }
        : undefined,
      select: {
        id: true,
        audienceMember: {
          select: { id: true, platform: true, platformUserId: true, username: true },
        },
      },
    });
    const staleCreatorCommunityIds = existingCommunity
      .filter((cm) => isCreatorAudienceMember(creatorAccounts, cm.audienceMember))
      .map((cm) => cm.id);
    if (staleCreatorCommunityIds.length > 0) {
      await db.communityMember.deleteMany({
        where: { id: { in: staleCreatorCommunityIds } },
      });
    }
  }

  const creatorAccountById = new Map(creatorAccounts.map((a) => [a.id, a]));

  const members = await db.audienceMember.findMany({
    where: accountId ? { interactions: { some: { accountId } } } : undefined,
    select: {
      id: true,
      platform: true,
      platformUserId: true,
      username: true,
      interactions: {
        where: accountId ? { accountId } : undefined,
        select: {
          accountId: true,
          platform: true,
          authorExternalId: true,
          authorUsername: true,
          contentId: true,
          publishedAt: true,
          analysis: { select: { topic: true, primaryCategory: true, leadIntent: true } },
        },
      },
    },
  });

  const results = [];
  for (const member of members) {
    if (isCreatorAudienceMember(creatorAccounts, member)) {
      continue;
    }

    const interactions = member.interactions.filter((interaction) => {
      const account = creatorAccountById.get(interaction.accountId);
      const accountsToCheck = account ? [account] : creatorAccounts;
      return !isCreatorAuthoredInteraction(accountsToCheck, interaction);
    });
    const interactionCount = interactions.length;
    const postsEngaged = new Set(interactions.map((i) => i.contentId).filter(Boolean)).size;
    const topicsSpan = new Set(interactions.map((i) => i.analysis?.topic).filter(Boolean)).size;
    const dates = interactions
      .map((i) => i.publishedAt)
      .filter((d): d is Date => Boolean(d))
      .sort((a, b) => a.getTime() - b.getTime());
    const weeksActive =
      dates.length >= 2
        ? Math.max(1, Math.round((dates[dates.length - 1].getTime() - dates[0].getTime()) / (7 * 24 * 60 * 60 * 1000)))
        : dates.length === 1
          ? 1
          : 0;
    const meaningfulQuestions = interactions.filter(
      (i) => i.analysis && MEANINGFUL_CATEGORIES.has(i.analysis.primaryCategory)
    ).length;
    const technicalCorrections = interactions.filter((i) => i.analysis?.primaryCategory === "TECHNICAL_CORRECTION").length;
    const hasCollaborationIntent = interactions.some((i) => i.analysis?.leadIntent === "COLLABORATION");

    const signals: CommunitySignals = {
      interactionCount,
      postsEngaged,
      topicsSpan,
      weeksActive,
      meaningfulQuestions,
      technicalCorrections,
      hasCollaborationIntent,
    };
    const state = classifyCommunityState(signals);
    if (!state) continue;

    const row = await db.communityMember.upsert({
      where: { audienceMemberId: member.id },
      create: { audienceMemberId: member.id, state, signals: JSON.stringify(signals) },
      update: { state, signals: JSON.stringify(signals), computedAt: new Date() },
    });
    results.push(row);
  }
  return results;
}
