import { db } from "@/lib/db";
import { computeAudienceDemands, type AudienceDemand } from "@/lib/demand/compute-audience-demand";
import { getPerformanceIntelligenceData } from "@/lib/intelligence/performance-intelligence";
import {
  discoverContentPatterns,
  type PatternGroup,
} from "@/lib/intelligence/pattern-discovery";

export interface StudioLearningTopicItem {
  label: string;
  reelCount: number;
  medianViews: number | null;
  medianSaveRateByReach: number | null;
  totalEnquiries: number;
  vsUsualViewsPct: number | null;
}

export interface StudioLearningStyleItem {
  label: string;
  reelCount: number;
  medianViews: number | null;
  medianSaveRateByReach: number | null;
  totalEnquiries: number;
}

export interface StudioLearningDemandItem {
  label: string;
  supportingCommentCount: number;
  uniqueAudienceCount: number;
  businessRelevance: number;
  isTopicMatch: boolean;
}

/**
 * Strictly JSON-serializable summary of verified account learnings and
 * recurring audience demand for Studio UI and opt-in prompt framing.
 */
export interface StudioAccountLearningContext {
  accountId: string;
  verifiedPostCount: number;
  hasEnoughHistory: boolean;
  topVerifiedTopics: StudioLearningTopicItem[];
  topOpeningStyles: StudioLearningStyleItem[];
  topViewerActions: StudioLearningStyleItem[];
  relevantDemands: StudioLearningDemandItem[];
  summaryLines: string[];
  limitationsNote: string;
}

const MAX_ITEMS_PER_GROUP = 5;
const MAX_RELEVANT_DEMANDS = 3;
const MIN_SUPPORTING_COMMENTS = 2;

const MATCH_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "how",
  "why",
  "what",
  "your",
  "about",
  "using",
  "use",
  "best",
  "guide",
  "reel",
  "video",
  "post",
]);

function buildEmptyContext(
  accountId: string,
  limitationsNote: string
): StudioAccountLearningContext {
  return {
    accountId,
    verifiedPostCount: 0,
    hasEnoughHistory: false,
    topVerifiedTopics: [],
    topOpeningStyles: [],
    topViewerActions: [],
    relevantDemands: [],
    summaryLines: [],
    limitationsNote,
  };
}

function sortEligibleGroups(groups: readonly PatternGroup[]): PatternGroup[] {
  return groups
    .filter((group) => group.isWinnerEligible && group.reelCount >= 3)
    .sort((a, b) => {
      if (b.metrics.totalEnquiries !== a.metrics.totalEnquiries) {
        return b.metrics.totalEnquiries - a.metrics.totalEnquiries;
      }
      const aDelta = a.vsUsual.viewsDeltaPct;
      const bDelta = b.vsUsual.viewsDeltaPct;
      if (aDelta !== null && bDelta !== null && aDelta !== bDelta) {
        return bDelta - aDelta;
      }
      if ((aDelta !== null) !== (bDelta !== null)) {
        return bDelta !== null ? 1 : -1;
      }
      const aViews = a.metrics.medianViews;
      const bViews = b.metrics.medianViews;
      if (aViews !== null && bViews !== null && aViews !== bViews) {
        return bViews - aViews;
      }
      if ((aViews !== null) !== (bViews !== null)) {
        return bViews !== null ? 1 : -1;
      }
      const aSave = a.metrics.medianSaveRateByReach;
      const bSave = b.metrics.medianSaveRateByReach;
      if (aSave !== null && bSave !== null && aSave !== bSave) {
        return bSave - aSave;
      }
      if ((aSave !== null) !== (bSave !== null)) {
        return bSave !== null ? 1 : -1;
      }
      if (b.reelCount !== a.reelCount) {
        return b.reelCount - a.reelCount;
      }
      return a.label.localeCompare(b.label);
    });
}

function tokenizeQuery(values: ReadonlyArray<string | null | undefined>): string[] {
  const tokens = new Set<string>();
  for (const raw of values) {
    if (!raw) continue;
    const words = raw
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !MATCH_STOPWORDS.has(w));
    for (const word of words) {
      tokens.add(word);
    }
  }
  return [...tokens];
}

function selectRelevantDemands(
  demands: readonly AudienceDemand[],
  queryTokens: readonly string[]
): StudioLearningDemandItem[] {
  const eligibleDemands = demands.filter(
    (demand) => demand.supportingCommentCount >= MIN_SUPPORTING_COMMENTS
  );
  if (eligibleDemands.length === 0) return [];

  const pickedKeys = new Set<string>();
  const picked: StudioLearningDemandItem[] = [];

  if (queryTokens.length > 0) {
    const scored = eligibleDemands
      .map((demand) => {
        const haystack = `${demand.label} ${demand.key}`.toLowerCase();
        const matchScore = queryTokens.reduce(
          (acc, token) => acc + (haystack.includes(token) ? 1 : 0),
          0
        );
        return { demand, matchScore };
      })
      .filter((entry) => entry.matchScore > 0)
      .sort((a, b) => {
        if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
        if (b.demand.demandScore !== a.demand.demandScore) {
          return b.demand.demandScore - a.demand.demandScore;
        }
        return b.demand.supportingCommentCount - a.demand.supportingCommentCount;
      });

    for (const entry of scored) {
      if (picked.length >= MAX_RELEVANT_DEMANDS) break;
      pickedKeys.add(entry.demand.key);
      picked.push({
        label: entry.demand.label,
        supportingCommentCount: entry.demand.supportingCommentCount,
        uniqueAudienceCount: entry.demand.uniqueAudienceCount,
        businessRelevance: entry.demand.businessRelevance,
        isTopicMatch: true,
      });
    }
  }

  if (picked.length < MAX_RELEVANT_DEMANDS) {
    const fallbackSorted = [...eligibleDemands].sort((a, b) => {
      if (b.demandScore !== a.demandScore) return b.demandScore - a.demandScore;
      return b.supportingCommentCount - a.supportingCommentCount;
    });

    for (const demand of fallbackSorted) {
      if (picked.length >= MAX_RELEVANT_DEMANDS) break;
      if (pickedKeys.has(demand.key)) continue;
      pickedKeys.add(demand.key);
      picked.push({
        label: demand.label,
        supportingCommentCount: demand.supportingCommentCount,
        uniqueAudienceCount: demand.uniqueAudienceCount,
        businessRelevance: demand.businessRelevance,
        isTopicMatch: false,
      });
    }
  }

  return picked;
}

function buildLimitationsNote(params: {
  verifiedPostCount: number;
  unverifiedPostCount: number;
  videoStyleVerifiedCount: number;
  spokenLanguageVerifiedCount: number;
}): string {
  const parts: string[] = [];

  if (params.verifiedPostCount === 0) {
    parts.push(
      "No verified post history exists for this account yet, so unverified or staged AI tags are excluded and no past style winners are used."
    );
  } else if (params.verifiedPostCount < 3) {
    parts.push(
      `Only ${params.verifiedPostCount} verified ${params.verifiedPostCount === 1 ? "post exists" : "posts exist"} yet (3+ verified posts per group are needed before treating any pattern as reliable).`
    );
  }

  const missingTags: string[] = [];
  if (params.videoStyleVerifiedCount === 0) {
    missingTags.push("video style");
  }
  if (params.spokenLanguageVerifiedCount === 0) {
    missingTags.push("spoken language");
  }
  if (missingTags.length > 0) {
    parts.push(
      `${missingTags.join(" and ")} ${missingTags.length === 1 ? "has" : "have"} 0 verified posts yet, so no ${missingTags.join(" or ")} pattern is assumed.`
    );
  }

  if (params.unverifiedPostCount > 0 && params.verifiedPostCount > 0) {
    parts.push(
      `${params.unverifiedPostCount} unverified ${params.unverifiedPostCount === 1 ? "post is" : "posts are"} excluded.`
    );
  }

  if (parts.length === 0) {
    return "Patterns come only from verified posts and show what lined up historically — they don't guarantee future results.";
  }

  return parts.join(" ");
}

function buildSummaryLines(params: {
  verifiedPostCount: number;
  topVerifiedTopics: readonly StudioLearningTopicItem[];
  topOpeningStyles: readonly StudioLearningStyleItem[];
  topViewerActions: readonly StudioLearningStyleItem[];
  relevantDemands: readonly StudioLearningDemandItem[];
}): string[] {
  if (params.verifiedPostCount === 0) {
    return [];
  }

  const lines: string[] = [];

  const topic = params.topVerifiedTopics[0];
  if (topic) {
    const details = [
      `${topic.reelCount} verified posts`,
      topic.medianViews !== null
        ? `median ${Math.round(topic.medianViews).toLocaleString("en-US")} views`
        : null,
      topic.vsUsualViewsPct !== null
        ? `${topic.vsUsualViewsPct > 0 ? "+" : ""}${Math.round(topic.vsUsualViewsPct)}% vs usual`
        : null,
      topic.totalEnquiries > 0
        ? `${topic.totalEnquiries} ${topic.totalEnquiries === 1 ? "enquiry" : "enquiries"}`
        : null,
    ]
      .filter(Boolean)
      .join(", ");
    lines.push(`Top verified topic: ${topic.label} (${details}).`);
  }

  const opening = params.topOpeningStyles[0];
  if (opening) {
    const details = [
      `${opening.reelCount} verified posts`,
      opening.medianSaveRateByReach !== null
        ? `${opening.medianSaveRateByReach.toFixed(1)}% median save rate`
        : null,
      opening.totalEnquiries > 0
        ? `${opening.totalEnquiries} ${opening.totalEnquiries === 1 ? "enquiry" : "enquiries"}`
        : null,
    ]
      .filter(Boolean)
      .join(", ");
    lines.push(`Strongest observed opening style: ${opening.label} (${details}).`);
  }

  const action = params.topViewerActions[0];
  if (action) {
    const details = [
      `${action.reelCount} verified posts`,
      action.totalEnquiries > 0
        ? `${action.totalEnquiries} ${action.totalEnquiries === 1 ? "enquiry" : "enquiries"}`
        : null,
      action.medianSaveRateByReach !== null
        ? `${action.medianSaveRateByReach.toFixed(1)}% median save rate`
        : null,
    ]
      .filter(Boolean)
      .join(", ");
    lines.push(`Most-proven viewer action: ${action.label} (${details}).`);
  }

  if (lines.length === 0) {
    lines.push(
      `${params.verifiedPostCount} verified ${params.verifiedPostCount === 1 ? "post is" : "posts are"} tagged so far, with no single group reaching 3+ posts yet.`
    );
  }

  if (params.relevantDemands.length > 0) {
    const topicMatched = params.relevantDemands.filter((d) => d.isTopicMatch);
    const chosen = topicMatched.length > 0 ? topicMatched : params.relevantDemands;
    const prefix =
      topicMatched.length > 0
        ? "Matching audience demand"
        : "Broader recurring audience demand";
    const demandSummary = chosen
      .slice(0, 2)
      .map((d) => `${d.label} (${d.supportingCommentCount} comments)`)
      .join("; ");
    lines.push(`${prefix}: ${demandSummary}.`);
  }

  return lines;
}

/**
 * Loads strictly verified, account-scoped historical learnings and recurring
 * audience demand deterministically (zero Gemini calls).
 */
export async function loadStudioAccountLearningContext(
  accountId: string,
  options?: { pillar?: string | null; topic?: string | null }
): Promise<StudioAccountLearningContext> {
  const account = await db.account.findUnique({
    where: { id: accountId },
    select: {
      id: true,
      platform: true,
      platformAccountId: true,
      username: true,
      displayName: true,
      accountType: true,
      status: true,
      accessTokenRef: true,
      scopes: true,
      tokenExpiresAt: true,
    },
  });

  if (!account) {
    return buildEmptyContext(
      accountId,
      "Account not found — no verified account learnings are available."
    );
  }

  const [intel, demands] = await Promise.all([
    getPerformanceIntelligenceData([account], { range: "all", accountId }),
    computeAudienceDemands(accountId),
  ]);

  const patterns = discoverContentPatterns(intel, { accountId });
  const verifiedPostCount = patterns.summary.verifiedPostCount;
  const hasEnoughHistory = verifiedPostCount >= 3;

  const topVerifiedTopics: StudioLearningTopicItem[] = sortEligibleGroups(
    patterns.groups.topic.groups
  )
    .slice(0, MAX_ITEMS_PER_GROUP)
    .map((group) => ({
      label: group.label,
      reelCount: group.reelCount,
      medianViews: group.metrics.medianViews,
      medianSaveRateByReach: group.metrics.medianSaveRateByReach,
      totalEnquiries: group.metrics.totalEnquiries,
      vsUsualViewsPct: group.vsUsual.viewsDeltaPct,
    }));

  const topOpeningStyles: StudioLearningStyleItem[] = sortEligibleGroups(
    patterns.groups.openingStyle.groups
  )
    .slice(0, MAX_ITEMS_PER_GROUP)
    .map((group) => ({
      label: group.label,
      reelCount: group.reelCount,
      medianViews: group.metrics.medianViews,
      medianSaveRateByReach: group.metrics.medianSaveRateByReach,
      totalEnquiries: group.metrics.totalEnquiries,
    }));

  const topViewerActions: StudioLearningStyleItem[] = sortEligibleGroups(
    patterns.groups.viewerAction.groups
  )
    .slice(0, MAX_ITEMS_PER_GROUP)
    .map((group) => ({
      label: group.label,
      reelCount: group.reelCount,
      medianViews: group.metrics.medianViews,
      totalEnquiries: group.metrics.totalEnquiries,
      medianSaveRateByReach: group.metrics.medianSaveRateByReach,
    }));

  const queryTokens = tokenizeQuery([options?.pillar, options?.topic]);
  const relevantDemands = selectRelevantDemands(demands, queryTokens);

  const summaryLines = buildSummaryLines({
    verifiedPostCount,
    topVerifiedTopics,
    topOpeningStyles,
    topViewerActions,
    relevantDemands,
  });

  const limitationsNote = buildLimitationsNote({
    verifiedPostCount,
    unverifiedPostCount: patterns.summary.unverifiedPostCount,
    videoStyleVerifiedCount: patterns.groups.videoStyle.classifiedCount,
    spokenLanguageVerifiedCount: patterns.groups.spokenLanguage.classifiedCount,
  });

  return {
    accountId: account.id,
    verifiedPostCount,
    hasEnoughHistory,
    topVerifiedTopics,
    topOpeningStyles,
    topViewerActions,
    relevantDemands,
    summaryLines,
    limitationsNote,
  };
}
