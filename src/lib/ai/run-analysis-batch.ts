import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { analyzeInteraction } from "@/lib/ai/analyze-comment";
import type { AnalysisRecord } from "@/lib/ai/evaluation-report";
import { QuotaExceededError, type AIProvider } from "@/lib/ai/provider";
import { computeCommunityMembers } from "@/lib/community/compute-community-member";
import { sanitizeSyncErrorMessage } from "@/lib/instagram/sync-status";
import { upsertLeadFromAnalysis } from "@/lib/leads/upsert-lead";
import { createNotification } from "@/lib/notifications/notify";
import { computeNotificationPriority } from "@/lib/notifications/priority";
import { decideNotification, decideOpportunityNotification } from "@/lib/notifications/priority-rules";
import { computeUrgency } from "@/lib/notifications/urgency";
import { generateContentOpportunities } from "@/lib/topics/generate-opportunities";
import { KeywordTopicEngine } from "@/lib/topics/keyword-topic-engine";

export function activeAnalysisModelName(): string {
  return env.AI_PROVIDER === "google" ? env.GEMINI_MODEL : "claude-sonnet-4-5";
}

function creatorAuthoredWhere(account: { platformAccountId: string; username: string }): Prisma.InteractionWhereInput {
  return {
    OR: [
      { authorExternalId: account.platformAccountId },
      { authorUsername: account.username },
    ],
  };
}

// Explicit NULL-safe negation: Prisma's `NOT: { OR: [a, b] }` evaluates to
// SQL UNKNOWN (dropped) whenever either column is NULL.
function nonCreatorAuthoredWhere(account: { platformAccountId: string; username: string }): Prisma.InteractionWhereInput {
  return {
    AND: [
      {
        OR: [
          { authorExternalId: null },
          { authorExternalId: { not: account.platformAccountId } },
        ],
      },
      {
        OR: [
          { authorUsername: null },
          { authorUsername: { not: account.username } },
        ],
      },
    ],
  };
}

function excerptText(text: string, maxLength = 100): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

export interface AccountAnalysisCounts {
  accountId: string;
  username: string;
  platform: string;
  totalInteractions: number;
  analyzedCount: number;
  creatorExcludedUnanalyzedCount: number;
  unanalyzedEligibleCount: number;
}

export async function getAccountAnalysisCounts(accountId: string): Promise<AccountAnalysisCounts | null> {
  const account = await db.account.findUnique({
    where: { id: accountId },
    select: { id: true, username: true, platform: true, platformAccountId: true },
  });
  if (!account) return null;

  const creatorWhere = creatorAuthoredWhere(account);
  const nonCreatorWhere = nonCreatorAuthoredWhere(account);
  const [totalInteractions, analyzedCount, creatorExcludedUnanalyzedCount, unanalyzedEligibleCount] = await Promise.all([
    db.interaction.count({ where: { accountId: account.id } }),
    db.interaction.count({ where: { accountId: account.id, analysis: { isNot: null } } }),
    db.interaction.count({
      where: { accountId: account.id, analysis: { is: null }, ...creatorWhere },
    }),
    db.interaction.count({
      where: { accountId: account.id, analysis: { is: null }, ...nonCreatorWhere },
    }),
  ]);

  return {
    accountId: account.id,
    username: account.username,
    platform: account.platform,
    totalInteractions,
    analyzedCount,
    creatorExcludedUnanalyzedCount,
    unanalyzedEligibleCount,
  };
}

export interface FailedAnalysisItem {
  interactionId: string;
  excerpt: string;
  error: string;
}

export interface RunAnalysisBatchOptions {
  provider: AIProvider;
  modelName?: string;
  accountId?: string;
  limit?: number;
  /** When true, only selects interactions with no existing CommentAnalysis row. */
  onlyUnanalyzed?: boolean;
  /** When true (requires accountId), skips creator-authored rows in the selection query while analyzeInteraction still enforces it as defense-in-depth. */
  excludeCreatorAuthoredInQuery?: boolean;
  excludeInteractionIds?: string[];
  retryInteractionIds?: string[];
  order?: "asc" | "desc";
  /** Run opportunity clustering and community classification at the end of the batch. */
  finalizeAggregations?: boolean;
}

export interface RunAnalysisBatchResult {
  totalEligible: number;
  processed: number;
  analyzed: number;
  skippedUnchanged: number;
  skippedCreatorAuthored: number;
  failed: number;
  quotaExhausted: boolean;
  remainingUnanalyzed: number;
  leadsCreated: number;
  opportunitiesCount: number;
  communityMembersCount: number;
  notificationsCreated: number;
  processedIds: string[];
  failedItems: FailedAnalysisItem[];
  records: AnalysisRecord[];
}

export async function runAnalysisBatch(options: RunAnalysisBatchOptions): Promise<RunAnalysisBatchResult> {
  const modelName = options.modelName ?? activeAnalysisModelName();
  const finalizeAggregations = options.finalizeAggregations ?? true;

  const account = options.accountId
    ? await db.account.findUnique({
        where: { id: options.accountId },
        select: { id: true, platformAccountId: true, username: true },
      })
    : null;

  if (options.accountId && !account) {
    throw new Error(`No account found matching id: ${options.accountId}`);
  }

  let where: Prisma.InteractionWhereInput = account ? { accountId: account.id } : {};

  if (options.retryInteractionIds && options.retryInteractionIds.length > 0) {
    where = {
      ...where,
      id: { in: options.retryInteractionIds },
    };
  } else {
    if (options.onlyUnanalyzed) {
      where = { ...where, analysis: { is: null } };
    }
    if (options.excludeCreatorAuthoredInQuery && account) {
      where = { ...where, ...nonCreatorAuthoredWhere(account) };
    }
    if (options.excludeInteractionIds && options.excludeInteractionIds.length > 0) {
      where = { ...where, id: { notIn: options.excludeInteractionIds } };
    }
  }

  const orderBy: Prisma.InteractionOrderByWithRelationInput[] =
    options.order === "desc"
      ? [{ publishedAt: "desc" }, { createdAt: "desc" }]
      : [{ createdAt: "asc" }];

  const [totalEligible, interactions] = await Promise.all([
    db.interaction.count({ where }),
    db.interaction.findMany({
      where,
      select: { id: true, text: true, publishedAt: true },
      take: options.limit,
      orderBy,
    }),
  ]);

  const records: AnalysisRecord[] = [];
  const processedIds: string[] = [];
  const failedItems: FailedAnalysisItem[] = [];
  let analyzed = 0;
  let skippedUnchanged = 0;
  let skippedCreatorAuthored = 0;
  let failed = 0;
  let leadsCreated = 0;
  let notificationsCreated = 0;
  let quotaExhausted = false;

  for (const interaction of interactions) {
    const startedAt = Date.now();
    let result;
    try {
      result = await analyzeInteraction(interaction.id, options.provider);
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        quotaExhausted = true;
        break;
      }
      throw err;
    }
    const durationMs = Date.now() - startedAt;
    processedIds.push(interaction.id);

    if (result.status === "analyzed") {
      analyzed++;
      records.push({
        interactionId: interaction.id,
        status: "analyzed",
        model: modelName,
        timestamp: new Date().toISOString(),
        durationMs,
        primaryCategory: result.output.primaryCategory,
        leadIntent: result.output.leadIntent,
      });

      const lead = await upsertLeadFromAnalysis(interaction.id, result.output);
      if (lead) leadsCreated++;

      const ageHours = interaction.publishedAt
        ? (Date.now() - interaction.publishedAt.getTime()) / (1000 * 60 * 60)
        : 0;
      const urgency = computeUrgency({
        leadStage: result.output.leadStage,
        primaryCategory: result.output.primaryCategory,
        requiresHumanReview: result.output.requiresHumanReview,
        ageHours,
      });

      const decision = decideNotification({ output: result.output, leadScore: lead?.score });
      if (decision) {
        const priority = computeNotificationPriority({ type: decision.type, leadScore: lead?.score, urgency });
        await createNotification(decision, lead ? { type: "lead", id: lead.id } : { type: "interaction", id: interaction.id }, priority);
        notificationsCreated++;
      }
    } else if (result.status === "failed") {
      failed++;
      const sanitizedError = sanitizeSyncErrorMessage(result.error);
      records.push({
        interactionId: interaction.id,
        status: "failed",
        timestamp: new Date().toISOString(),
        durationMs,
        error: sanitizedError,
      });
      failedItems.push({
        interactionId: interaction.id,
        excerpt: excerptText(interaction.text),
        error: sanitizedError,
      });
    } else {
      if (result.status === "skipped_unchanged") skippedUnchanged++;
      if (result.status === "skipped_creator_authored") skippedCreatorAuthored++;
      records.push({
        interactionId: interaction.id,
        status: result.status,
        timestamp: new Date().toISOString(),
        durationMs,
      });
    }
  }

  let opportunitiesCount = 0;
  let communityMembersCount = 0;

  if (finalizeAggregations) {
    const opportunities = await generateContentOpportunities(new KeywordTopicEngine(), { accountId: account?.id });
    opportunitiesCount = opportunities.length;
    for (const { opportunity } of opportunities) {
      const decision = decideOpportunityNotification(opportunity);
      if (decision) {
        const priority = computeNotificationPriority({ type: decision.type });
        await createNotification(decision, { type: "content_opportunity", id: opportunity.id }, priority);
        notificationsCreated++;
      }
    }

    const communityMembers = await computeCommunityMembers({ accountId: account?.id });
    communityMembersCount = communityMembers.length;
  }

  const remainingWhere: Prisma.InteractionWhereInput = {
    ...(account ? { accountId: account.id } : {}),
    analysis: { is: null },
    ...(account ? nonCreatorAuthoredWhere(account) : {}),
  };
  const remainingUnanalyzed = await db.interaction.count({ where: remainingWhere });

  return {
    totalEligible,
    processed: processedIds.length,
    analyzed,
    skippedUnchanged,
    skippedCreatorAuthored,
    failed,
    quotaExhausted,
    remainingUnanalyzed,
    leadsCreated,
    opportunitiesCount,
    communityMembersCount,
    notificationsCreated,
    processedIds,
    failedItems,
    records,
  };
}
