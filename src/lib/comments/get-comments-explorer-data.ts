import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isCreatorAuthoredInteraction } from "@/lib/accounts/creator-identity";
import { buildCommentSearchWhere } from "@/lib/display";
import {
  COMMENT_STATUS_FILTERS,
  parseCommentStatusFilter,
  type CommentRowAnalysisStatus,
  type CommentStatusFilter,
} from "./comment-status-filter";

export {
  COMMENT_STATUS_FILTERS,
  parseCommentStatusFilter,
  type CommentRowAnalysisStatus,
  type CommentStatusFilter,
};

export interface GetCommentsExplorerDataOptions {
  accountIds?: string[];
  platform?: string;
  q?: string;
  status?: CommentStatusFilter;
  take?: number;
}

export async function getCommentsExplorerData(options: GetCommentsExplorerDataOptions = {}) {
  const status = options.status ?? "all";
  const take = options.take ?? 200;

  if (options.accountIds && options.accountIds.length === 0) {
    return {
      counts: {
        total: 0,
        analyzed: 0,
        pendingAudience: 0,
        creatorExcluded: 0,
        shown: 0,
      },
      status,
      comments: [],
    };
  }

  const baseWhere = buildCommentSearchWhere({
    platform: options.platform,
    q: options.q,
    accountIds: options.accountIds,
  });

  const orderBy: Prisma.InteractionOrderByWithRelationInput[] = [
    { publishedAt: "desc" },
    { createdAt: "desc" },
  ];

  // Fetch scoped creator accounts + exact analyzed count + unanalyzed
  // candidates so creator-authored matching runs with case-insensitive
  // normalized username/ID checks in TypeScript (SQLite `=` is case-sensitive).
  const [accounts, analyzedCount, unanalyzedCandidates] = await Promise.all([
    db.account.findMany({
      where: options.accountIds ? { id: { in: options.accountIds } } : undefined,
      select: { id: true, platform: true, platformAccountId: true, username: true },
    }),
    db.interaction.count({
      where: { ...baseWhere, analysis: { isNot: null } },
    }),
    db.interaction.findMany({
      where: { ...baseWhere, analysis: { is: null } },
      orderBy,
      select: {
        id: true,
        platform: true,
        authorExternalId: true,
        authorUsername: true,
      },
    }),
  ]);

  const creatorExcludedIds: string[] = [];
  const pendingIds: string[] = [];
  for (const row of unanalyzedCandidates) {
    if (isCreatorAuthoredInteraction(accounts, row)) {
      creatorExcludedIds.push(row.id);
    } else {
      pendingIds.push(row.id);
    }
  }

  const include = {
    content: { select: { title: true, caption: true } },
    analysis: true,
  } satisfies Prisma.InteractionInclude;

  let rawComments;
  if (status === "analyzed") {
    rawComments = await db.interaction.findMany({
      where: { ...baseWhere, analysis: { isNot: null } },
      orderBy,
      take,
      include,
    });
  } else if (status === "pending") {
    const targetIds = pendingIds.slice(0, take);
    rawComments =
      targetIds.length > 0
        ? await db.interaction.findMany({
            where: { id: { in: targetIds } },
            orderBy,
            include,
          })
        : [];
  } else if (status === "creator_excluded") {
    const targetIds = creatorExcludedIds.slice(0, take);
    rawComments =
      targetIds.length > 0
        ? await db.interaction.findMany({
            where: { id: { in: targetIds } },
            orderBy,
            include,
          })
        : [];
  } else {
    rawComments = await db.interaction.findMany({
      where: baseWhere,
      orderBy,
      take,
      include,
    });
  }

  const comments = rawComments.map((comment) => {
    const analysisStatus: CommentRowAnalysisStatus = comment.analysis
      ? "analyzed"
      : isCreatorAuthoredInteraction(accounts, comment)
        ? "creator_excluded"
        : "pending";
    return {
      ...comment,
      analysisStatus,
    };
  });

  const analyzed = analyzedCount;
  const pendingAudience = pendingIds.length;
  const creatorExcluded = creatorExcludedIds.length;
  const total = analyzed + pendingAudience + creatorExcluded;

  return {
    counts: {
      total,
      analyzed,
      pendingAudience,
      creatorExcluded,
      shown: comments.length,
    },
    status,
    comments,
  };
}

export type CommentsExplorerData = Awaited<ReturnType<typeof getCommentsExplorerData>>;
