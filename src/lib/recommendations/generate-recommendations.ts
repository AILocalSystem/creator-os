import { randomUUID } from "node:crypto";
import type { ContentRecommendation } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { QuotaExceededError } from "@/lib/ai/provider";
import { computeAudienceDemands, type AudienceDemand } from "@/lib/demand/compute-audience-demand";
import { computePublishedPerformanceContext } from "@/lib/analytics/performance-context";
import {
  getPerformanceIntelligenceData,
  type PostPerformanceIntelligence,
} from "@/lib/intelligence/performance-intelligence";
import {
  discoverContentPatterns,
  type ContentPatternDiscoveryResult,
  type PatternGroup,
} from "@/lib/intelligence/pattern-discovery";
import {
  RecommendationBusinessEvidenceSchema,
  RecommendationConfidenceLevelSchema,
  RecommendationExperimentContextSchema,
  RecommendationPerformanceEvidenceSchema,
  SourceDemandEvidenceSchema,
  type RecommendationBusinessEvidence,
  type RecommendationConfidenceLevel,
  type RecommendationExperimentContext,
  type RecommendationPerformanceEvidence,
} from "@/lib/studio/schema";
import {
  recommendationSystemPrompt,
  buildRecommendationUserMessage,
  type PreviouslyGeneratedIdeaSummary,
  type PromptPerformanceSummary,
} from "@/lib/recommendations/prompt";
import { GeminiRecommendationsOutputSchema, type GeminiRecommendation } from "@/lib/recommendations/schema";
import { getConfiguredRecommendationProvider, type RecommendationSynthesisProvider } from "@/lib/recommendations/provider";

// A demand needs more than one supporting comment to count as a real,
// recurring pattern worth building a video around — matches the codebase's
// existing "a single comment must not become an opportunity" convention
// (src/lib/topics/generate-opportunities.test.ts).
const MIN_SUPPORTING_COMMENTS = 2;
// Top-N demands sent into the ONE synthesis call — keeps the prompt small
// and focused, per spec ("a small number of representative comments/evidence
// from each demand", not every demand the account has ever produced).
const MAX_CANDIDATE_DEMANDS = 8;
// Fewer than this and there isn't enough distinct, evidence-backed demand to
// responsibly ask for 3-5 recommendations — skip the Gemini call entirely
// rather than padding with invented ideas.
const MIN_VALID_DEMANDS_TO_ATTEMPT = 3;
// Same floor, but for the OUTPUT side: with enough candidate demands
// available, returning fewer than this on the first attempt is treated as
// an under-filled/invalid synthesis (see the retry gate below), not quietly
// accepted.
const TARGET_MIN_RECOMMENDATIONS = 3;
const MAX_RECOMMENDATIONS = 5;

const DEFAULT_EXPERIMENT_DISCLAIMER =
  "Based on your audience demand and past verified posts — outcomes vary and aren't guaranteed.";

const RecommendationStatusSchema = z.enum(["active", "saved", "dismissed", "archived"]);
export type RecommendationStatus = z.infer<typeof RecommendationStatusSchema>;

export interface VideoRecommendation {
  topic: string;
  // Gemini's own literal restatement of what the cited demand data shows —
  // kept separate from the narrative/creative fields below so the UI can
  // show "what the evidence says" distinctly from "what Creator OS suggests"
  // (never presenting the creative angle as an observed audience fact).
  evidenceBasis: string;
  whyAudienceWantsIt: string;
  underlyingProblem: string;
  suggestedAngle: string;
  suggestedHook: string;
  sourceDemandKeys: string[];
  // Always looked up from our own AudienceDemand data below, never taken
  // from the model's output — see attachThreeSignalEvidence().
  demandStrength: number;
  businessRelevance: number;
  evidence: Array<{
    demandLabel: string;
    supportingCommentCount: number;
    uniqueAudienceCount: number;
    representativeComments: AudienceDemand["representativeComments"];
  }>;
  accountId: string;
}

export interface PersistedRecommendationItem extends VideoRecommendation {
  id: string;
  batchId: string;
  status: RecommendationStatus;
  mainTopic: string | null;
  whyRelevant: string;
  suggestedVideoStyle: string | null;
  performanceEvidence: RecommendationPerformanceEvidence | null;
  businessEvidence: RecommendationBusinessEvidence | null;
  experiment: RecommendationExperimentContext | null;
  confidenceLevel: RecommendationConfidenceLevel;
  limitationsNote: string | null;
  signatureKey: string;
  modelProvider: string | null;
  modelName: string | null;
  savedMasterContentId: string | null;
  savedAt: string | null;
  dismissedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecommendationsResult {
  recommendations: PersistedRecommendationItem[];
  skippedReason?: "insufficient_demand_signal" | "quota_exceeded" | "invalid_output";
  batchId?: string;
  newCount?: number;
  duplicateSkippedCount?: number;
}

interface DraftRecommendationCandidate extends VideoRecommendation {
  mainTopic: string | null;
  whyRelevant: string;
  suggestedVideoStyle: string | null;
  performanceEvidence: RecommendationPerformanceEvidence;
  businessEvidence: RecommendationBusinessEvidence;
  experiment: RecommendationExperimentContext | null;
  confidenceLevel: RecommendationConfidenceLevel;
  limitationsNote: string | null;
  signatureKey: string;
}

const SourceDemandKeysJsonSchema = z.array(z.string().min(1));
const DemandEvidenceListJsonSchema = z.array(SourceDemandEvidenceSchema);

function isValidDemand(d: AudienceDemand): boolean {
  return d.supportingCommentCount >= MIN_SUPPORTING_COMMENTS;
}

function toEvidence(demand: AudienceDemand): VideoRecommendation["evidence"][number] {
  return {
    demandLabel: demand.label,
    supportingCommentCount: demand.supportingCommentCount,
    uniqueAudienceCount: demand.uniqueAudienceCount,
    representativeComments: demand.representativeComments,
  };
}

/**
 * Deterministic deduplication key: normalized sorted demand keys + topic slug.
 * Format: "sortedKeys|normalizedTopicSlug".
 */
export function computeRecommendationSignature(
  sourceDemandKeys: readonly string[],
  topic: string
): string {
  const sortedKeys = [
    ...new Set(sourceDemandKeys.map((k) => k.trim().toLowerCase()).filter(Boolean)),
  ].sort();
  const normalizedTopicSlug = topic
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, "-");
  return `${sortedKeys.join(",")}|${normalizedTopicSlug}`;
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

function formatWholeNumber(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function formatPct(value: number): string {
  return `${Math.round(value * 10) / 10}%`;
}

function tokenizeTopicWords(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .map((token) => token.trim())
      .filter((token) => token.length >= 3)
  );
}

function matchTopicPatternGroup(
  raw: GeminiRecommendation,
  sourceDemands: readonly AudienceDemand[],
  topicGroups: readonly PatternGroup[]
): PatternGroup | null {
  if (topicGroups.length === 0) return null;

  // If Gemini explicitly cited a performance topic, honor ONLY exact match
  // against verified pattern groups — never fall back to fuzzy matching
  // a different topic when an unverified or hallucinated citation fails.
  const explicitCitation = raw.citedPerformanceTopic?.trim().toLowerCase() ?? "";
  if (explicitCitation) {
    return (
      topicGroups.find(
        (g) =>
          g.label.trim().toLowerCase() === explicitCitation ||
          g.key.trim().toLowerCase() === explicitCitation
      ) ?? null
    );
  }

  const mainTopicCandidate = raw.mainTopic?.trim().toLowerCase() ?? "";
  if (mainTopicCandidate) {
    const exactMain = topicGroups.find(
      (g) =>
        g.label.trim().toLowerCase() === mainTopicCandidate ||
        g.key.trim().toLowerCase() === mainTopicCandidate
    );
    if (exactMain) return exactMain;
  }

  // Word-boundary overlap match only against verified pattern group labels
  // (never raw substring inclusion, so "app" cannot match "approvals").
  const candidateTokenSets = [
    raw.mainTopic,
    raw.topic,
    ...sourceDemands.map((d) => d.label),
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => tokenizeTopicWords(v));

  let bestMatch: PatternGroup | null = null;
  let bestOverlap = 0;

  for (const group of topicGroups) {
    const groupTokens = tokenizeTopicWords(group.label);
    if (groupTokens.size === 0) continue;

    for (const tokens of candidateTokenSets) {
      let overlap = 0;
      for (const token of groupTokens) {
        if (tokens.has(token)) overlap += 1;
      }
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestMatch = group;
      }
    }
  }

  return bestMatch;
}

function buildPerformanceSummaryForPrompt(
  verifiedPostsWithInsights: readonly PostPerformanceIntelligence[],
  totalPosts: number,
  verifiedPostsCount: number,
  patterns: ContentPatternDiscoveryResult
): PromptPerformanceSummary {
  const availability = resolveAvailability(verifiedPostsWithInsights.length);
  const videoStyleVerifiedCount = patterns.groups.videoStyle.classifiedCount;
  const limitations: string[] = [];
  if (availability === "limited") {
    limitations.push(
      `Only ${verifiedPostsWithInsights.length} verified post(s) with Insights available (fewer than 3); rely primarily on Audience Demand.`
    );
  }
  if (videoStyleVerifiedCount === 0) {
    limitations.push(
      "0 posts have a confirmed Video Style tag; leave suggestedVideoStyle null unless clearly optional."
    );
  }

  const topVerifiedPosts = [...verifiedPostsWithInsights]
    .sort((a, b) => (b.discovery.views ?? -1) - (a.discovery.views ?? -1))
    .slice(0, 8)
    .map((p) => ({
      snippet: (p.classification.hookText || p.title || p.caption || "Untitled post")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80),
      pillar: p.classification.verifiedPillar,
      views: p.discovery.views,
      saveRateByReach: p.resonance.saveRateByReach,
      attributedLeadCount: p.business.attributedLeadCount,
    }));

  return {
    availability,
    totalPosts,
    verifiedPosts: verifiedPostsCount,
    postsWithInsights: verifiedPostsWithInsights.length,
    videoStyleVerifiedCount,
    baseline: {
      canonicalFormatLabel: patterns.summary.baseline.canonicalFormatLabel,
      sampleCount: patterns.summary.baseline.sampleCount,
      medianViews: patterns.summary.baseline.medianViews,
      medianReach: patterns.summary.baseline.medianReach,
      medianEngagementRateByReach: patterns.summary.baseline.medianEngagementRateByReach,
      medianSaveRateByReach: patterns.summary.baseline.medianSaveRateByReach,
    },
    totalAttributedEnquiries: patterns.summary.totalEnquiriesAcrossVerified,
    postsWithEnquiries: patterns.summary.verifiedPostsWithEnquiries,
    limitationNote: limitations.length > 0 ? limitations.join(" ") : null,
    topVerifiedPosts,
  };
}

function buildPerformanceEvidenceSummary(params: {
  matchedGroup: PatternGroup | null;
  availability: "sufficient" | "early" | "limited";
  verifiedPostsWithInsightsCount: number;
}): string {
  const { matchedGroup, availability, verifiedPostsWithInsightsCount } = params;

  if (!matchedGroup) {
    if (verifiedPostsWithInsightsCount === 0) {
      return "No verified post Insights are available yet — relying on Audience Demand.";
    }
    return "No matching verified Reels yet — relying on Audience Demand.";
  }

  const unit = matchedGroup.isAllReels
    ? matchedGroup.reelCount === 1
      ? "Reel"
      : "Reels"
    : matchedGroup.reelCount === 1
      ? "post"
      : "posts";
  const parts: string[] = [
    `Matched ${matchedGroup.reelCount} verified ${unit} in "${matchedGroup.label}"`,
  ];
  if (matchedGroup.metrics.medianViews !== null) {
    parts.push(`median ${formatWholeNumber(matchedGroup.metrics.medianViews)} views`);
  }
  if (matchedGroup.metrics.medianSaveRateByReach !== null) {
    parts.push(`${formatPct(matchedGroup.metrics.medianSaveRateByReach)} median save rate`);
  }
  if (matchedGroup.outlierCheck.isSkewedBySinglePost) {
    parts.push("skewed by a single standout post");
  } else if (availability === "limited") {
    parts.push("account performance history is still limited");
  }

  return `${parts.join(" · ")}.`;
}

function buildBusinessEvidenceSummary(params: {
  matchedGroup: PatternGroup | null;
  matchedTopicEnquiries: number;
  matchedTopicPostsWithEnquiries: number;
  matchedTopicHighIntentEnquiries: number;
  accountTotalEnquiries: number;
  demandBusinessRelevance: number;
}): string {
  const {
    matchedGroup,
    matchedTopicEnquiries,
    matchedTopicPostsWithEnquiries,
    matchedTopicHighIntentEnquiries,
    accountTotalEnquiries,
    demandBusinessRelevance,
  } = params;

  if (matchedGroup && matchedTopicEnquiries > 0) {
    const enquiryWord = matchedTopicEnquiries === 1 ? "enquiry" : "enquiries";
    const postWord = matchedTopicPostsWithEnquiries === 1 ? "post" : "posts";
    const highIntentNote =
      matchedTopicHighIntentEnquiries > 0
        ? ` (${matchedTopicHighIntentEnquiries} high-intent)`
        : "";
    return `${matchedTopicEnquiries} attributed comment ${enquiryWord}${highIntentNote} across ${matchedTopicPostsWithEnquiries} past "${matchedGroup.label}" ${postWord} (${accountTotalEnquiries} total across verified posts); ${demandBusinessRelevance}% demand business-signal share.`;
  }

  if (matchedGroup) {
    return `0 attributed comment enquiries on past "${matchedGroup.label}" posts (${accountTotalEnquiries} total across verified posts); ${demandBusinessRelevance}% demand business-signal share.`;
  }

  return `No matching verified topic posts for enquiry attribution yet (${accountTotalEnquiries} total enquiries across verified posts); ${demandBusinessRelevance}% demand business-signal share.`;
}

// Deterministically attaches ALL evidence from our own AudienceDemand,
// Phase 7B Performance Intelligence, and Phase 7C Pattern Discovery — never
// trusting any numbers or unverified labels from Gemini.
function attachThreeSignalEvidence(params: {
  raw: GeminiRecommendation;
  demandsByKey: Map<string, AudienceDemand>;
  accountId: string;
  patterns: ContentPatternDiscoveryResult;
  postById: Map<string, PostPerformanceIntelligence>;
  verifiedPostsWithInsightsCount: number;
}): DraftRecommendationCandidate | null {
  const {
    raw,
    demandsByKey,
    accountId,
    patterns,
    postById,
    verifiedPostsWithInsightsCount,
  } = params;

  const validKeys = [
    ...new Set(
      raw.sourceDemandKeys
        .map((k) => k.trim())
        .filter((k) => demandsByKey.has(k))
    ),
  ];
  if (validKeys.length === 0) return null;

  const sourceDemands = validKeys.map((k) => demandsByKey.get(k)!);
  const demandStrength = Math.max(...sourceDemands.map((d) => d.demandScore));
  const businessRelevance = Math.max(...sourceDemands.map((d) => d.businessRelevance));

  const matchedGroup = matchTopicPatternGroup(
    raw,
    sourceDemands,
    patterns.groups.topic.groups
  );

  const availability = resolveAvailability(verifiedPostsWithInsightsCount);
  const matchedPostsWithInsights = matchedGroup
    ? matchedGroup.supportingPosts.filter((sp) => {
        const fullPost = postById.get(sp.id);
        return fullPost ? postHasInsights(fullPost) : false;
      }).length
    : 0;

  const performanceEvidence: RecommendationPerformanceEvidence = {
    hasVerifiedData: verifiedPostsWithInsightsCount > 0,
    availability,
    matchedMainTopic: matchedGroup ? matchedGroup.label : null,
    matchedPostCount: matchedGroup ? matchedGroup.reelCount : 0,
    accountBaselinePosts: patterns.summary.baseline.sampleCount,
    medianViews: matchedGroup ? matchedGroup.metrics.medianViews : null,
    medianReach: matchedGroup ? matchedGroup.metrics.medianReach : null,
    medianEngagementRateByReach: matchedGroup
      ? matchedGroup.metrics.medianEngagementRateByReach
      : null,
    medianSaveRateByReach: matchedGroup
      ? matchedGroup.metrics.medianSaveRateByReach
      : null,
    usualMedianViews: patterns.summary.baseline.medianViews,
    usualMedianSaveRateByReach: patterns.summary.baseline.medianSaveRateByReach,
    outlierWarning:
      matchedGroup?.outlierCheck.isSkewedBySinglePost
        ? matchedGroup.outlierCheck.note
        : null,
    supportingPosts: matchedGroup
      ? matchedGroup.supportingPosts.slice(0, 3).map((sp) => ({
          id: sp.id,
          snippet: sp.snippet,
          views: sp.views,
          saveRateByReach: sp.saveRateByReach,
          attributedLeadCount: sp.attributedLeadCount,
        }))
      : [],
    summaryText: buildPerformanceEvidenceSummary({
      matchedGroup,
      availability,
      verifiedPostsWithInsightsCount,
    }),
  };

  const matchedTopicEnquiries = matchedGroup ? matchedGroup.metrics.totalEnquiries : 0;
  const matchedTopicPostsWithEnquiries = matchedGroup
    ? matchedGroup.metrics.postsWithEnquiries
    : 0;
  const matchedTopicHighIntentEnquiries = matchedGroup
    ? matchedGroup.metrics.highIntentEnquiries
    : 0;
  const accountTotalEnquiries = patterns.summary.totalEnquiriesAcrossVerified;

  const businessEvidence: RecommendationBusinessEvidence = {
    matchedTopicEnquiries,
    matchedTopicPostsWithEnquiries,
    matchedTopicHighIntentEnquiries,
    accountTotalEnquiries,
    demandBusinessRelevance: businessRelevance,
    summaryText: buildBusinessEvidenceSummary({
      matchedGroup,
      matchedTopicEnquiries,
      matchedTopicPostsWithEnquiries,
      matchedTopicHighIntentEnquiries,
      accountTotalEnquiries,
      demandBusinessRelevance: businessRelevance,
    }),
  };

  const suggestedVideoStyle = raw.suggestedVideoStyle ?? null;
  let experiment: RecommendationExperimentContext | null = null;
  if (raw.experiment) {
    experiment = {
      whatToChangeOrTest: raw.experiment.whatToChangeOrTest,
      whatToObserve: raw.experiment.whatToObserve,
      suggestedVideoStyle,
      supportingPostIds: matchedGroup
        ? matchedGroup.supportingPosts.slice(0, 3).map((p) => p.id)
        : [],
      disclaimer: DEFAULT_EXPERIMENT_DISCLAIMER,
    };
  } else if (matchedGroup) {
    const matchedDeterministicExp = patterns.experiments.find((exp) => {
      const pillar = exp.studioPrefill.pillar?.trim().toLowerCase();
      if (!pillar) return false;
      return (
        pillar === matchedGroup.key.trim().toLowerCase() ||
        pillar === matchedGroup.label.trim().toLowerCase()
      );
    });
    if (matchedDeterministicExp) {
      experiment = {
        whatToChangeOrTest: matchedDeterministicExp.whatToChangeOrTest,
        whatToObserve: matchedDeterministicExp.whatToObserve,
        suggestedVideoStyle,
        supportingPostIds: matchedDeterministicExp.supportingPosts
          .slice(0, 3)
          .map((p) => p.id),
        disclaimer: matchedDeterministicExp.disclaimer,
      };
    }
  }

  let confidenceLevel: RecommendationConfidenceLevel;
  if (
    verifiedPostsWithInsightsCount < 3 ||
    !matchedGroup ||
    matchedPostsWithInsights < 1
  ) {
    confidenceLevel = "limited";
  } else if (demandStrength >= 50 && matchedPostsWithInsights >= 3) {
    confidenceLevel = "strong";
  } else {
    confidenceLevel = "moderate";
  }

  const limitationParts: string[] = [];
  if (verifiedPostsWithInsightsCount < 3) {
    limitationParts.push(
      "Performance history is still limited (fewer than 3 verified posts with Insights), so this idea leans mainly on Audience Demand."
    );
  } else if (!matchedGroup) {
    limitationParts.push(
      "No matching verified past Reels for this topic yet, so this idea leans mainly on Audience Demand."
    );
  } else if (matchedPostsWithInsights < 3) {
    limitationParts.push(
      `Only ${matchedPostsWithInsights} verified post(s) with Insights match "${matchedGroup.label}" so far — treat this pattern as early.`
    );
  }
  if (matchedGroup?.outlierCheck.isSkewedBySinglePost && matchedGroup.outlierCheck.note) {
    limitationParts.push(matchedGroup.outlierCheck.note);
  }
  if (patterns.groups.videoStyle.classifiedCount === 0) {
    limitationParts.push(
      "No posts have a confirmed Video Style tag yet, so format suggestions are optional."
    );
  }
  const limitationsNote = limitationParts.length > 0 ? limitationParts.join(" ") : null;

  const resolvedMainTopic = matchedGroup ? matchedGroup.label : (raw.mainTopic?.trim() || null);
  const whyRelevant =
    raw.whyRelevant?.trim() ||
    (matchedGroup
      ? `Connects recurring audience demand with ${matchedGroup.reelCount} verified past ${matchedGroup.isAllReels ? "Reel(s)" : "post(s)"} in "${matchedGroup.label}".`
      : "Directly addresses recurring questions and requests in your Audience Demand data.");

  return {
    topic: raw.topic,
    mainTopic: resolvedMainTopic,
    evidenceBasis: raw.evidenceBasis,
    whyAudienceWantsIt: raw.whyAudienceWantsIt,
    underlyingProblem: raw.underlyingProblem,
    suggestedAngle: raw.suggestedAngle,
    suggestedHook: raw.suggestedHook,
    suggestedVideoStyle,
    whyRelevant,
    sourceDemandKeys: validKeys,
    demandStrength,
    businessRelevance,
    evidence: sourceDemands.map(toEvidence),
    performanceEvidence,
    businessEvidence,
    experiment,
    confidenceLevel,
    limitationsNote,
    signatureKey: computeRecommendationSignature(validKeys, raw.topic),
    accountId,
  };
}

// Structural (not content/keyword-based) distinctness backstop: two
// recommendations built from the exact same set of source demands or exact
// normalized signatureKey collapse to the first item in the batch.
function dedupeWithinBatch(
  recommendations: DraftRecommendationCandidate[]
): DraftRecommendationCandidate[] {
  const seenDemandSets = new Set<string>();
  const seenSignatures = new Set<string>();
  const result: DraftRecommendationCandidate[] = [];
  for (const rec of recommendations) {
    const demandSetKey = [...rec.sourceDemandKeys].sort().join("|");
    if (seenDemandSets.has(demandSetKey) || seenSignatures.has(rec.signatureKey)) {
      continue;
    }
    seenDemandSets.add(demandSetKey);
    seenSignatures.add(rec.signatureKey);
    result.push(rec);
  }
  return result;
}

function parseJsonField<T>(
  raw: string | null | undefined,
  schema: z.ZodType<T>
): T | null {
  if (!raw) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function toPersistedRecommendationItem(
  row: ContentRecommendation
): PersistedRecommendationItem {
  const statusParsed = RecommendationStatusSchema.safeParse(row.status);
  const confidenceParsed = RecommendationConfidenceLevelSchema.safeParse(
    row.confidenceLevel
  );
  const sourceDemandKeys =
    parseJsonField(row.sourceDemandKeysJson, SourceDemandKeysJsonSchema) ?? [];
  const rawEvidence =
    parseJsonField(row.demandEvidenceJson, DemandEvidenceListJsonSchema) ?? [];

  const evidence: VideoRecommendation["evidence"] = rawEvidence.map((item) => ({
    demandLabel: item.demandLabel,
    supportingCommentCount: item.supportingCommentCount,
    uniqueAudienceCount: item.uniqueAudienceCount,
    representativeComments: item.representativeComments.map((c) => ({
      interactionId: c.interactionId ?? "",
      text: c.text,
      authorUsername: c.authorUsername ?? null,
    })),
  }));

  return {
    id: row.id,
    accountId: row.accountId,
    batchId: row.batchId,
    status: statusParsed.success ? statusParsed.data : "active",
    topic: row.topic,
    mainTopic: row.mainTopic ?? null,
    evidenceBasis: row.evidenceBasis,
    whyAudienceWantsIt: row.whyAudienceWantsIt,
    underlyingProblem: row.underlyingProblem,
    suggestedAngle: row.suggestedAngle,
    suggestedHook: row.suggestedHook,
    suggestedVideoStyle: row.suggestedVideoStyle ?? null,
    whyRelevant: row.whyRelevant,
    sourceDemandKeys,
    demandStrength: row.demandStrength,
    businessRelevance: row.businessRelevance,
    evidence,
    performanceEvidence: parseJsonField(
      row.performanceEvidenceJson,
      RecommendationPerformanceEvidenceSchema
    ),
    businessEvidence: parseJsonField(
      row.businessEvidenceJson,
      RecommendationBusinessEvidenceSchema
    ),
    experiment: parseJsonField(
      row.experimentJson,
      RecommendationExperimentContextSchema
    ),
    confidenceLevel: confidenceParsed.success ? confidenceParsed.data : "limited",
    limitationsNote: row.limitationsNote ?? null,
    signatureKey: row.signatureKey,
    modelProvider: row.modelProvider ?? null,
    modelName: row.modelName ?? null,
    savedMasterContentId: row.savedMasterContentId ?? null,
    savedAt: row.savedAt ? row.savedAt.toISOString() : null,
    dismissedAt: row.dismissedAt ? row.dismissedAt.toISOString() : null,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function readProviderMetadata(provider: RecommendationSynthesisProvider): {
  modelProvider: string | null;
  modelName: string | null;
} {
  const candidate = provider as {
    modelProvider?: unknown;
    modelName?: unknown;
    model?: unknown;
  };
  return {
    modelProvider:
      typeof candidate.modelProvider === "string" ? candidate.modelProvider : null,
    modelName:
      typeof candidate.modelName === "string"
        ? candidate.modelName
        : typeof candidate.model === "string"
          ? candidate.model
          : null,
  };
}

// Phase 7D Next Content Ideas Engine entry point:
// 1. Audience Demand Engine (unmodified)
// 2. Phase 7B Performance Intelligence (verified posts incl. standalone Reels)
// 3. Phase 7C Pattern Discovery & Practical Experiments
// -> ONE synthesis call -> deterministic evidence attachment -> in-batch &
// persisted deduplication -> persist under shared batchId.
export async function generateVideoRecommendations(
  accountId: string,
  provider: RecommendationSynthesisProvider = getConfiguredRecommendationProvider()
): Promise<RecommendationsResult> {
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
    return { recommendations: [], skippedReason: "insufficient_demand_signal" };
  }

  const demands = await computeAudienceDemands(accountId);
  const validDemands = demands
    .filter(isValidDemand)
    .sort((a, b) => b.demandScore - a.demandScore);

  if (validDemands.length < MIN_VALID_DEMANDS_TO_ATTEMPT) {
    return { recommendations: [], skippedReason: "insufficient_demand_signal" };
  }

  const candidates = validDemands.slice(0, MAX_CANDIDATE_DEMANDS);
  const demandsByKey = new Map(candidates.map((d) => [d.key, d]));

  const [intelligenceData, legacyPerfContext, existingRows] = await Promise.all([
    getPerformanceIntelligenceData([account], { range: "all", accountId }),
    computePublishedPerformanceContext(accountId),
    db.contentRecommendation.findMany({
      where: {
        accountId,
        status: { in: ["active", "saved", "dismissed"] },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        topic: true,
        status: true,
        sourceDemandKeysJson: true,
        signatureKey: true,
      },
    }),
  ]);

  const patterns = discoverContentPatterns(intelligenceData, { accountId });
  const postById = new Map(intelligenceData.posts.map((p) => [p.id, p]));
  const verifiedPosts = intelligenceData.posts.filter(
    (p) => p.classification.verified === true
  );
  const verifiedPostsWithInsights = verifiedPosts.filter(postHasInsights);

  const performanceSummary = buildPerformanceSummaryForPrompt(
    verifiedPostsWithInsights,
    intelligenceData.posts.length,
    verifiedPosts.length,
    patterns
  );

  const boundedPerfContext =
    legacyPerfContext.linkedPostsWithMetricsCount >= 1
      ? legacyPerfContext
      : undefined;

  const existingSignatures = new Set(existingRows.map((row) => row.signatureKey));
  const previouslyGeneratedIdeas: PreviouslyGeneratedIdeaSummary[] = existingRows
    .slice(0, 25)
    .map((row) => ({
      topic: row.topic,
      status: row.status,
      sourceDemandKeys:
        parseJsonField(row.sourceDemandKeysJson, SourceDemandKeysJsonSchema) ?? [],
    }));

  const { modelProvider, modelName } = readProviderMetadata(provider);

  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: unknown;
    try {
      raw = await provider.synthesizeRecommendations(
        recommendationSystemPrompt(),
        buildRecommendationUserMessage(
          candidates,
          attempt > 0 ? lastError : undefined,
          boundedPerfContext,
          {
            performanceSummary,
            patternSummary: patterns,
            previouslyGeneratedIdeas,
          }
        )
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        await logger.error("ai", "Recommendation synthesis hit quota/rate limit", {
          accountId,
        });
        return { recommendations: [], skippedReason: "quota_exceeded" };
      }
      lastError = err instanceof Error ? err.message : String(err);
      continue;
    }

    const parsed = GeminiRecommendationsOutputSchema.safeParse(raw);
    if (!parsed.success) {
      lastError = parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ");
      continue;
    }

    const batchUnique = dedupeWithinBatch(
      parsed.data
        .map((r) =>
          attachThreeSignalEvidence({
            raw: r,
            demandsByKey,
            accountId,
            patterns,
            postById,
            verifiedPostsWithInsightsCount: verifiedPostsWithInsights.length,
          })
        )
        .filter((r): r is DraftRecommendationCandidate => r !== null)
    ).slice(0, MAX_RECOMMENDATIONS);

    // With enough distinct candidate demands available, fewer than the
    // target on the FIRST attempt is treated as an under-filled/invalid
    // synthesis — give the model one explicit retry. If the retry still
    // comes back under target, accept it honestly.
    if (
      attempt === 0 &&
      candidates.length >= TARGET_MIN_RECOMMENDATIONS &&
      batchUnique.length < TARGET_MIN_RECOMMENDATIONS
    ) {
      lastError = `You returned only ${batchUnique.length} recommendation(s), but ${candidates.length} genuinely distinct candidate demands were supplied. Return between 3 and 5 recommendations that cover distinct candidate demands (see rules B and D) — do not combine everything into one idea, and do not invent unsupported ideas just to fill slots.`;
      continue;
    }

    const batchId = randomUUID();
    const survivingCandidates: DraftRecommendationCandidate[] = [];
    let duplicateSkippedCount = 0;

    for (const candidate of batchUnique) {
      if (existingSignatures.has(candidate.signatureKey)) {
        duplicateSkippedCount += 1;
        continue;
      }
      existingSignatures.add(candidate.signatureKey);
      survivingCandidates.push(candidate);
    }

    const persisted: PersistedRecommendationItem[] = [];
    for (const candidate of survivingCandidates) {
      const created = await db.contentRecommendation.create({
        data: {
          accountId,
          batchId,
          status: "active",
          topic: candidate.topic,
          mainTopic: candidate.mainTopic,
          suggestedAngle: candidate.suggestedAngle,
          suggestedHook: candidate.suggestedHook,
          suggestedVideoStyle: candidate.suggestedVideoStyle,
          whyRelevant: candidate.whyRelevant,
          evidenceBasis: candidate.evidenceBasis,
          whyAudienceWantsIt: candidate.whyAudienceWantsIt,
          underlyingProblem: candidate.underlyingProblem,
          demandStrength: candidate.demandStrength,
          businessRelevance: candidate.businessRelevance,
          sourceDemandKeysJson: JSON.stringify(candidate.sourceDemandKeys),
          demandEvidenceJson: JSON.stringify(candidate.evidence),
          performanceEvidenceJson: JSON.stringify(candidate.performanceEvidence),
          businessEvidenceJson: JSON.stringify(candidate.businessEvidence),
          experimentJson: candidate.experiment
            ? JSON.stringify(candidate.experiment)
            : null,
          confidenceLevel: candidate.confidenceLevel,
          limitationsNote: candidate.limitationsNote,
          signatureKey: candidate.signatureKey,
          modelProvider,
          modelName,
        },
      });
      persisted.push(toPersistedRecommendationItem(created));
    }

    return {
      recommendations: persisted,
      batchId,
      newCount: persisted.length,
      duplicateSkippedCount,
    };
  }

  await logger.error("ai", "Recommendation synthesis failed after retry", {
    accountId,
    error: lastError,
  });
  return { recommendations: [], skippedReason: "invalid_output" };
}

export async function listPersistedRecommendations(
  accountId: string
): Promise<PersistedRecommendationItem[]> {
  const rows = await db.contentRecommendation.findMany({
    where: { accountId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return rows.map(toPersistedRecommendationItem);
}

export async function getPersistedRecommendationById(
  accountId: string,
  recommendationId: string
): Promise<PersistedRecommendationItem | null> {
  const row = await db.contentRecommendation.findFirst({
    where: { id: recommendationId, accountId },
  });
  return row ? toPersistedRecommendationItem(row) : null;
}

export async function markRecommendationReviewed(
  accountId: string,
  recommendationId: string
): Promise<PersistedRecommendationItem | null> {
  const existing = await db.contentRecommendation.findFirst({
    where: { id: recommendationId, accountId },
  });
  if (!existing) return null;

  await db.contentRecommendation.updateMany({
    where: { id: recommendationId, accountId },
    data: { reviewedAt: existing.reviewedAt ?? new Date() },
  });

  const updated = await db.contentRecommendation.findFirst({
    where: { id: recommendationId, accountId },
  });
  return updated ? toPersistedRecommendationItem(updated) : null;
}

export async function dismissRecommendation(
  accountId: string,
  recommendationId: string
): Promise<PersistedRecommendationItem | null> {
  const existing = await db.contentRecommendation.findFirst({
    where: { id: recommendationId, accountId },
  });
  if (!existing) return null;

  const now = new Date();
  await db.contentRecommendation.updateMany({
    where: { id: recommendationId, accountId },
    data: {
      status: "dismissed",
      dismissedAt: now,
      reviewedAt: existing.reviewedAt ?? now,
    },
  });

  const updated = await db.contentRecommendation.findFirst({
    where: { id: recommendationId, accountId },
  });
  return updated ? toPersistedRecommendationItem(updated) : null;
}

export async function restoreRecommendation(
  accountId: string,
  recommendationId: string
): Promise<PersistedRecommendationItem | null> {
  const existing = await db.contentRecommendation.findFirst({
    where: { id: recommendationId, accountId },
  });
  if (!existing) return null;

  const nextStatus: RecommendationStatus = existing.savedMasterContentId
    ? "saved"
    : "active";
  await db.contentRecommendation.updateMany({
    where: { id: recommendationId, accountId },
    data: {
      status: nextStatus,
      dismissedAt: null,
    },
  });

  const updated = await db.contentRecommendation.findFirst({
    where: { id: recommendationId, accountId },
  });
  return updated ? toPersistedRecommendationItem(updated) : null;
}

export async function markRecommendationSaved(
  accountId: string,
  recommendationId: string,
  masterContentId: string,
  expectedExistingMasterContentId?: string | null
): Promise<PersistedRecommendationItem | null> {
  const [existing, masterContent] = await Promise.all([
    db.contentRecommendation.findFirst({
      where: { id: recommendationId, accountId },
    }),
    db.masterContent.findFirst({
      where: { id: masterContentId, accountId },
      select: { id: true },
    }),
  ]);
  if (!existing || !masterContent) return null;

  const expectedSavedId =
    expectedExistingMasterContentId !== undefined
      ? expectedExistingMasterContentId
      : existing.savedMasterContentId;

  const now = new Date();
  const claim = await db.contentRecommendation.updateMany({
    where: {
      id: recommendationId,
      accountId,
      savedMasterContentId: expectedSavedId,
    },
    data: {
      status: "saved",
      savedMasterContentId: masterContent.id,
      savedAt: now,
      dismissedAt: null,
      reviewedAt: existing.reviewedAt ?? now,
    },
  });
  if (claim.count === 0) return null;

  const updated = await db.contentRecommendation.findFirst({
    where: { id: recommendationId, accountId },
  });
  return updated ? toPersistedRecommendationItem(updated) : null;
}
