import { db } from "@/lib/db";
import {
  getPerformanceIntelligenceData,
  type PostPerformanceIntelligence,
} from "@/lib/intelligence/performance-intelligence";
import {
  discoverContentPatterns,
  type PatternBaselineMetrics,
  type PatternGroup,
} from "@/lib/intelligence/pattern-discovery";
import {
  SourceRecommendationContextSchema,
  type RecommendationBusinessEvidence,
  type RecommendationConfidenceLevel,
  type RecommendationPerformanceEvidence,
  type SourceRecommendationContext,
} from "@/lib/studio/schema";

export interface ResolveExperimentStudioContextInput {
  experimentId?: string | null;
  sourcePostId?: string | null;
}

function cleanText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed.length > 0 ? trimmed : null;
}

function truncateText(raw: string, maxLength = 80): string {
  const compact = raw.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLength) return compact;
  return `${compact.slice(0, maxLength - 1).trimEnd()}…`;
}

function formatWholeNumber(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function formatPct(value: number): string {
  return `${Math.round(value * 10) / 10}%`;
}

function postHasInsights(post: PostPerformanceIntelligence): boolean {
  return (
    post.discovery.views !== null ||
    post.discovery.reach !== null ||
    post.engagement.totalInteractions !== null ||
    post.engagement.likes !== null ||
    post.engagement.comments !== null ||
    post.resonance.saves !== null ||
    post.resonance.shares !== null
  );
}

function resolveAvailability(
  verifiedPostsWithInsightsCount: number
): "sufficient" | "early" | "limited" {
  if (verifiedPostsWithInsightsCount >= 5) return "sufficient";
  if (verifiedPostsWithInsightsCount >= 3) return "early";
  return "limited";
}

function resolveConfidenceLevel(params: {
  verifiedPostsWithInsightsCount: number;
  matchedGroup: PatternGroup | null;
}): RecommendationConfidenceLevel {
  if (params.verifiedPostsWithInsightsCount < 3 || !params.matchedGroup) {
    return "limited";
  }
  if (params.matchedGroup.reelCount >= 3) {
    return "moderate";
  }
  return "limited";
}

function buildPostSnippet(post: PostPerformanceIntelligence): string {
  const hook = cleanText(post.classification.hookText);
  if (hook) return truncateText(hook);

  const title = cleanText(post.title);
  if (title) return truncateText(title);

  const masterTitle = cleanText(post.masterContentTitle);
  if (masterTitle) return truncateText(masterTitle);

  const captionFirstLine = cleanText(post.caption)?.split(/\r?\n/)[0];
  if (captionFirstLine) return truncateText(captionFirstLine);

  return "Untitled post";
}

function findMatchingTopicGroup(
  pillar: string | null | undefined,
  topicGroups: readonly PatternGroup[]
): PatternGroup | null {
  const needle = cleanText(pillar)?.toLowerCase();
  if (!needle) return null;
  return (
    topicGroups.find(
      (g) =>
        g.key.trim().toLowerCase() === needle ||
        g.label.trim().toLowerCase() === needle
    ) ?? null
  );
}

function buildTopicOrBaselineSummary(params: {
  matchedGroup: PatternGroup | null;
  baseline: PatternBaselineMetrics;
  verifiedPostsWithInsightsCount: number;
  fallbackLabel: string;
}): string {
  const { matchedGroup, baseline, verifiedPostsWithInsightsCount, fallbackLabel } =
    params;

  if (matchedGroup) {
    const unit = matchedGroup.isAllReels
      ? matchedGroup.reelCount === 1
        ? "Reel"
        : "Reels"
      : matchedGroup.reelCount === 1
        ? "post"
        : "posts";
    const parts: string[] = [
      `Matched ${matchedGroup.reelCount} confirmed ${unit} in "${matchedGroup.label}"`,
    ];
    if (matchedGroup.metrics.medianViews !== null) {
      parts.push(`median ${formatWholeNumber(matchedGroup.metrics.medianViews)} views`);
    }
    if (matchedGroup.metrics.medianSaveRateByReach !== null) {
      parts.push(
        `${formatPct(matchedGroup.metrics.medianSaveRateByReach)} median save rate`
      );
    }
    if (matchedGroup.outlierCheck.isSkewedBySinglePost) {
      parts.push("skewed by a single standout post");
    }
    return `${parts.join(" · ")}.`;
  }

  if (baseline.medianViews !== null) {
    const parts: string[] = [
      `${fallbackLabel} · Account baseline across ${baseline.sampleCount} ${baseline.sampleCount === 1 ? "post" : "posts"}`,
      `median ${formatWholeNumber(baseline.medianViews)} views`,
    ];
    if (baseline.medianSaveRateByReach !== null) {
      parts.push(`${formatPct(baseline.medianSaveRateByReach)} median save rate`);
    }
    return `${parts.join(" · ")}.`;
  }

  if (verifiedPostsWithInsightsCount === 0) {
    return `${fallbackLabel} · No confirmed post Insights history available yet.`;
  }
  return `${fallbackLabel} · Account baseline history is still limited.`;
}

function buildTopicBusinessEvidence(params: {
  matchedGroup: PatternGroup;
  accountTotalEnquiries: number;
}): RecommendationBusinessEvidence {
  const { matchedGroup, accountTotalEnquiries } = params;
  const enquiries = matchedGroup.metrics.totalEnquiries;
  const postsWithEnquiries = matchedGroup.metrics.postsWithEnquiries;
  const highIntent = matchedGroup.metrics.highIntentEnquiries;
  const enquiryWord = enquiries === 1 ? "enquiry" : "enquiries";
  const postWord = postsWithEnquiries === 1 ? "post" : "posts";
  const highIntentNote = highIntent > 0 ? ` (${highIntent} high-intent)` : "";

  return {
    matchedTopicEnquiries: enquiries,
    matchedTopicPostsWithEnquiries: postsWithEnquiries,
    matchedTopicHighIntentEnquiries: highIntent,
    accountTotalEnquiries,
    demandBusinessRelevance: 0,
    summaryText: `${enquiries} attributed comment ${enquiryWord}${highIntentNote} across ${postsWithEnquiries} past "${matchedGroup.label}" ${postWord} (${accountTotalEnquiries} total across confirmed posts).`,
  };
}

/**
 * Resolves a genuine, account-scoped `SourceRecommendationContext` for Studio
 * drafts launched from Analytics ("What Can I Learn?" experiments or "Try
 * Similar Idea in Studio" on a past post). Never fabricates comments, demand
 * keys, or fake baseline numbers.
 */
export async function resolveExperimentStudioContext(
  accountId: string,
  input: ResolveExperimentStudioContextInput
): Promise<SourceRecommendationContext | null> {
  const experimentId = cleanText(input.experimentId);
  const sourcePostId = cleanText(input.sourcePostId);
  if (!experimentId && !sourcePostId) {
    return null;
  }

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
    return null;
  }

  const intel = await getPerformanceIntelligenceData([account], {
    range: "all",
    accountId,
  });
  const patterns = discoverContentPatterns(intel, { accountId });
  const verifiedPostsWithInsightsCount = intel.posts.filter(
    (p) => p.classification.verified && postHasInsights(p)
  ).length;
  const availability = resolveAvailability(verifiedPostsWithInsightsCount);
  const nowIso = new Date().toISOString();

  if (experimentId) {
    const exp = patterns.experiments.find((item) => item.id === experimentId);
    if (exp) {
      const matchedGroup = findMatchingTopicGroup(
        exp.studioPrefill.pillar,
        patterns.groups.topic.groups
      );
      const mainTopic =
        cleanText(exp.studioPrefill.pillar) ?? matchedGroup?.label ?? null;

      const supportingPosts = (
        matchedGroup ? matchedGroup.supportingPosts : exp.supportingPosts
      )
        .slice(0, 3)
        .map((sp) => ({
          id: sp.id,
          snippet: sp.snippet,
          views: sp.views,
          saveRateByReach: sp.saveRateByReach,
          attributedLeadCount: sp.attributedLeadCount,
        }));

      const performanceEvidence: RecommendationPerformanceEvidence = {
        hasVerifiedData: verifiedPostsWithInsightsCount > 0,
        availability,
        matchedMainTopic: matchedGroup ? matchedGroup.label : null,
        matchedPostCount: matchedGroup ? matchedGroup.reelCount : 0,
        accountBaselinePosts: patterns.summary.baseline.sampleCount,
        medianViews: matchedGroup
          ? matchedGroup.metrics.medianViews
          : patterns.summary.baseline.medianViews,
        medianReach: matchedGroup
          ? matchedGroup.metrics.medianReach
          : patterns.summary.baseline.medianReach,
        medianEngagementRateByReach: matchedGroup
          ? matchedGroup.metrics.medianEngagementRateByReach
          : patterns.summary.baseline.medianEngagementRateByReach,
        medianSaveRateByReach: matchedGroup
          ? matchedGroup.metrics.medianSaveRateByReach
          : patterns.summary.baseline.medianSaveRateByReach,
        usualMedianViews: patterns.summary.baseline.medianViews,
        usualMedianSaveRateByReach:
          patterns.summary.baseline.medianSaveRateByReach,
        outlierWarning: matchedGroup?.outlierCheck.isSkewedBySinglePost
          ? matchedGroup.outlierCheck.note
          : null,
        supportingPosts,
        summaryText: buildTopicOrBaselineSummary({
          matchedGroup,
          baseline: patterns.summary.baseline,
          verifiedPostsWithInsightsCount,
          fallbackLabel: exp.title,
        }),
      };

      const businessEvidence =
        matchedGroup && matchedGroup.metrics.totalEnquiries > 0
          ? buildTopicBusinessEvidence({
              matchedGroup,
              accountTotalEnquiries:
                patterns.summary.totalEnquiriesAcrossVerified,
            })
          : null;

      return SourceRecommendationContextSchema.parse({
        topic: cleanText(exp.studioPrefill.topic) ?? exp.title,
        evidenceBasis: "Experiment from What Can I Learn?",
        whyRelevant: exp.whySuggested,
        suggestedAngle: exp.whatToCreate,
        sourceDemandKeys: [],
        evidence: [],
        capturedAt: nowIso,
        mainTopic,
        confidenceLevel: resolveConfidenceLevel({
          verifiedPostsWithInsightsCount,
          matchedGroup,
        }),
        limitationsNote: exp.disclaimer,
        performanceEvidence,
        businessEvidence,
        experiment: {
          whatToChangeOrTest: exp.whatToChangeOrTest,
          whatToObserve: exp.whatToObserve,
          suggestedVideoStyle: null,
          supportingPostIds: exp.supportingPosts.slice(0, 3).map((p) => p.id),
          disclaimer: exp.disclaimer,
        },
      });
    }
  }

  if (sourcePostId) {
    const post = intel.posts.find((p) => p.id === sourcePostId);
    if (post) {
      const postSnippet = buildPostSnippet(post);
      const verifiedMainTopic =
        post.classification.verified &&
        cleanText(post.classification.verifiedPillar)
          ? cleanText(post.classification.verifiedPillar)
          : null;

      const matchedGroup = findMatchingTopicGroup(
        verifiedMainTopic,
        patterns.groups.topic.groups
      );
      const formatBaseline =
        intel.accountPeerBaselines.find(
          (b) =>
            b.accountId === accountId &&
            b.canonicalFormat === post.canonicalFormat
        ) ?? null;

      const usualMedianViews =
        formatBaseline?.metrics.views.median ??
        patterns.summary.baseline.medianViews;
      const usualMedianReach =
        formatBaseline?.metrics.reach.median ??
        patterns.summary.baseline.medianReach;
      const usualMedianEr =
        formatBaseline?.metrics.engagementRateByReach.median ??
        patterns.summary.baseline.medianEngagementRateByReach;
      const usualMedianSaveRate =
        formatBaseline?.metrics.saveRateByReach.median ??
        patterns.summary.baseline.medianSaveRateByReach;
      const accountBaselinePosts = formatBaseline
        ? formatBaseline.totalPosts
        : patterns.summary.baseline.sampleCount;

      const postSupporting = {
        id: post.id,
        snippet: postSnippet,
        views: post.discovery.views,
        saveRateByReach: post.resonance.saveRateByReach,
        attributedLeadCount: post.business.attributedLeadCount,
      };
      const topicSupporting = matchedGroup
        ? matchedGroup.supportingPosts
            .filter((sp) => sp.id !== post.id)
            .slice(0, 2)
            .map((sp) => ({
              id: sp.id,
              snippet: sp.snippet,
              views: sp.views,
              saveRateByReach: sp.saveRateByReach,
              attributedLeadCount: sp.attributedLeadCount,
            }))
        : [];
      const supportingPosts = [postSupporting, ...topicSupporting];

      const performanceEvidence: RecommendationPerformanceEvidence = {
        hasVerifiedData:
          verifiedPostsWithInsightsCount > 0 || postHasInsights(post),
        availability,
        matchedMainTopic: matchedGroup ? matchedGroup.label : null,
        matchedPostCount: matchedGroup ? matchedGroup.reelCount : 0,
        accountBaselinePosts,
        medianViews: matchedGroup
          ? matchedGroup.metrics.medianViews
          : usualMedianViews,
        medianReach: matchedGroup
          ? matchedGroup.metrics.medianReach
          : usualMedianReach,
        medianEngagementRateByReach: matchedGroup
          ? matchedGroup.metrics.medianEngagementRateByReach
          : usualMedianEr,
        medianSaveRateByReach: matchedGroup
          ? matchedGroup.metrics.medianSaveRateByReach
          : usualMedianSaveRate,
        usualMedianViews,
        usualMedianSaveRateByReach: usualMedianSaveRate,
        outlierWarning: matchedGroup?.outlierCheck.isSkewedBySinglePost
          ? matchedGroup.outlierCheck.note
          : null,
        supportingPosts,
        summaryText: buildTopicOrBaselineSummary({
          matchedGroup,
          baseline: {
            ...patterns.summary.baseline,
            sampleCount: accountBaselinePosts,
            medianViews: usualMedianViews,
            medianReach: usualMedianReach,
            medianEngagementRateByReach: usualMedianEr,
            medianSaveRateByReach: usualMedianSaveRate,
          },
          verifiedPostsWithInsightsCount,
          fallbackLabel: `Inspired by "${postSnippet}"`,
        }),
      };

      let businessEvidence: RecommendationBusinessEvidence | null = null;
      if (matchedGroup && matchedGroup.metrics.totalEnquiries > 0) {
        businessEvidence = buildTopicBusinessEvidence({
          matchedGroup,
          accountTotalEnquiries:
            patterns.summary.totalEnquiriesAcrossVerified,
        });
      } else if (post.business.attributedLeadCount > 0) {
        const count = post.business.attributedLeadCount;
        const highIntent = post.business.highIntentLeadCount;
        businessEvidence = {
          matchedTopicEnquiries: count,
          matchedTopicPostsWithEnquiries: 1,
          matchedTopicHighIntentEnquiries: highIntent,
          accountTotalEnquiries:
            patterns.summary.totalEnquiriesAcrossVerified,
          demandBusinessRelevance: 0,
          summaryText: `${count} attributed comment ${count === 1 ? "enquiry" : "enquiries"}${highIntent > 0 ? ` (${highIntent} high-intent)` : ""} on the reference post.`,
        };
      }

      const suggestedVideoStyle =
        post.classification.verified && post.classification.verifiedFormat
          ? post.classification.verifiedFormat
          : null;

      const statBits: string[] = [];
      if (post.discovery.views !== null) {
        statBits.push(`${formatWholeNumber(post.discovery.views)} views`);
      }
      if (post.resonance.saveRateByReach !== null) {
        statBits.push(`${formatPct(post.resonance.saveRateByReach)} save rate`);
      }
      if (post.business.attributedLeadCount > 0) {
        statBits.push(
          `${post.business.attributedLeadCount} ${post.business.attributedLeadCount === 1 ? "enquiry" : "enquiries"}`
        );
      }

      return SourceRecommendationContextSchema.parse({
        topic: postSnippet,
        evidenceBasis: "Inspired by past post",
        whyRelevant:
          statBits.length > 0
            ? `Reference post had ${statBits.join(", ")}.`
            : "Follow-up idea building on a past published post.",
        sourceDemandKeys: [],
        evidence: [],
        capturedAt: nowIso,
        mainTopic: verifiedMainTopic,
        suggestedVideoStyle,
        confidenceLevel: resolveConfidenceLevel({
          verifiedPostsWithInsightsCount,
          matchedGroup,
        }),
        limitationsNote:
          "Observed past post metrics don't guarantee the follow-up will perform identically.",
        performanceEvidence,
        businessEvidence,
        experiment: {
          whatToChangeOrTest:
            "Create a fresh follow-up or variation building on this past post.",
          whatToObserve:
            "Views, reach, save rate, and enquiries compared with your baseline.",
          suggestedVideoStyle,
          supportingPostIds: [post.id],
          disclaimer:
            "Observed past post metrics don't guarantee the follow-up will perform identically.",
        },
      });
    }
  }

  return null;
}
