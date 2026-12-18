import { logger } from "@/lib/logger";
import { QuotaExceededError } from "@/lib/ai/provider";
import { computeAudienceDemands, type AudienceDemand } from "@/lib/demand/compute-audience-demand";
import { computePublishedPerformanceContext } from "@/lib/analytics/performance-context";
import { recommendationSystemPrompt, buildRecommendationUserMessage } from "@/lib/recommendations/prompt";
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
  // from the model's output — see attachEvidence().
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

export interface RecommendationsResult {
  recommendations: VideoRecommendation[];
  skippedReason?: "insufficient_demand_signal" | "quota_exceeded" | "invalid_output";
}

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

// Deterministically attaches scores/evidence from OUR OWN AudienceDemand
// data — never from anything Gemini said. A cited key we didn't actually
// send is dropped (never trusted at face value); if none of a
// recommendation's cited keys survive, the whole recommendation is dropped.
// This is the enforcement mechanism for "do not invent audience demand
// unsupported by evidence" / "must be traceable to one or more demands".
function attachEvidence(raw: GeminiRecommendation, demandsByKey: Map<string, AudienceDemand>, accountId: string): VideoRecommendation | null {
  const validKeys = raw.sourceDemandKeys.filter((k) => demandsByKey.has(k));
  if (validKeys.length === 0) return null;

  const sourceDemands = validKeys.map((k) => demandsByKey.get(k)!);
  return {
    topic: raw.topic,
    evidenceBasis: raw.evidenceBasis,
    whyAudienceWantsIt: raw.whyAudienceWantsIt,
    underlyingProblem: raw.underlyingProblem,
    suggestedAngle: raw.suggestedAngle,
    suggestedHook: raw.suggestedHook,
    sourceDemandKeys: validKeys,
    demandStrength: Math.max(...sourceDemands.map((d) => d.demandScore)),
    businessRelevance: Math.max(...sourceDemands.map((d) => d.businessRelevance)),
    evidence: sourceDemands.map(toEvidence),
    accountId,
  };
}

// Structural (not content/keyword-based) distinctness backstop: two
// recommendations built from the exact same set of source demands are, by
// definition, not meaningfully different content opportunities — keep only
// the first. This never inspects topic/hook text, only which evidence each
// recommendation actually cites.
function dedupeByExactSourceDemands(recommendations: VideoRecommendation[]): VideoRecommendation[] {
  const seen = new Set<string>();
  const result: VideoRecommendation[] = [];
  for (const rec of recommendations) {
    const signature = [...rec.sourceDemandKeys].sort().join("|");
    if (seen.has(signature)) continue;
    seen.add(signature);
    result.push(rec);
  }
  return result;
}

// The Next Video Recommendation Engine's entry point: Audience Demand Engine
// (unmodified) → top relevant demands → ONE Gemini synthesis call → 3-5
// recommendations. On-demand/read-only for v1 — nothing is persisted here.
export async function generateVideoRecommendations(
  accountId: string,
  provider: RecommendationSynthesisProvider = getConfiguredRecommendationProvider()
): Promise<RecommendationsResult> {
  const demands = await computeAudienceDemands(accountId);
  const validDemands = demands.filter(isValidDemand).sort((a, b) => b.demandScore - a.demandScore);

  if (validDemands.length < MIN_VALID_DEMANDS_TO_ATTEMPT) {
    return { recommendations: [], skippedReason: "insufficient_demand_signal" };
  }

  const candidates = validDemands.slice(0, MAX_CANDIDATE_DEMANDS);
  const demandsByKey = new Map(candidates.map((d) => [d.key, d]));
  const perfContext = await computePublishedPerformanceContext(accountId);
  const boundedPerfContext =
    perfContext.linkedPostsWithMetricsCount >= 1 ? perfContext : undefined;

  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: unknown;
    try {
      raw = await provider.synthesizeRecommendations(
        recommendationSystemPrompt(),
        buildRecommendationUserMessage(
          candidates,
          attempt > 0 ? lastError : undefined,
          boundedPerfContext
        )
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        await logger.error("ai", "Recommendation synthesis hit quota/rate limit", { accountId });
        return { recommendations: [], skippedReason: "quota_exceeded" };
      }
      lastError = err instanceof Error ? err.message : String(err);
      continue;
    }

    const parsed = GeminiRecommendationsOutputSchema.safeParse(raw);
    if (!parsed.success) {
      lastError = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      continue;
    }

    const recommendations = dedupeByExactSourceDemands(
      parsed.data.map((r) => attachEvidence(r, demandsByKey, accountId)).filter((r): r is VideoRecommendation => r !== null)
    ).slice(0, MAX_RECOMMENDATIONS);

    // With enough distinct candidate demands available, fewer than the
    // target on the FIRST attempt is treated as an under-filled/invalid
    // synthesis — give the model one explicit retry (requirement D). If the
    // retry still comes back under target, accept it: a smaller, honest
    // count beats inventing ideas to pad the list.
    if (attempt === 0 && candidates.length >= TARGET_MIN_RECOMMENDATIONS && recommendations.length < TARGET_MIN_RECOMMENDATIONS) {
      lastError = `You returned only ${recommendations.length} recommendation(s), but ${candidates.length} genuinely distinct candidate demands were supplied. Return between 3 and 5 recommendations that cover distinct candidate demands (see rules B and D) — do not combine everything into one idea, and do not invent unsupported ideas just to fill slots.`;
      continue;
    }

    return { recommendations };
  }

  await logger.error("ai", "Recommendation synthesis failed after retry", { accountId, error: lastError });
  return { recommendations: [], skippedReason: "invalid_output" };
}
