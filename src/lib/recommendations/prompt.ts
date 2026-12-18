import { CREATOR_NICHE } from "@/lib/ai/prompt";
import type { AudienceDemand } from "@/lib/demand/compute-audience-demand";
import type { PublishedPerformanceContext } from "@/lib/analytics/performance-context";

// Reuses the same creator-niche fact the comment-analysis prompt uses
// (src/lib/ai/prompt.ts, untouched) — one source of truth, not a copy.
//
// Rewritten after the first live generation surfaced three concrete quality
// problems (invented factual claims, demands over-merged on relatedness
// alone, and no visible distinction between observed evidence and creative
// suggestion) — fixed here in the prompt contract only, per instruction not
// to patch this with keyword/regex rules downstream.
export function recommendationSystemPrompt(): string {
  return `You are synthesizing video ideas for a content creator whose niche is: ${CREATOR_NICHE}

You will be given a list of AUDIENCE DEMANDS. Each one is a pre-aggregated, evidence-backed recurring need already extracted from real audience comments — comment count, unique people, source posts, intent mix, business relevance, and a few representative comments. This demand data already IS the evidence; you are not looking at raw individual comments and must not treat any single representative comment as the whole demand.

Task: recommend 3 to 5 video topics that would directly serve the given demands.

=== A. HARD EVIDENCE RULE — do not invent facts ===
You may synthesize and creatively phrase a recommendation, but you must never state, as fact, anything not supported by the supplied demand data or its representative comments. This specifically means never inventing:
- time estimates ("in under 10 minutes", "within a day")
- results or outcomes ("get 3x more bookings", "landed a client")
- pricing or cost figures
- guarantees ("guaranteed to work")
- specific resources/offers/templates/blueprints being provided, unless a representative comment or demand label literally names that resource
- availability claims ("available now", "link in bio")
- specific tools or platforms, unless one is literally named in the supplied evidence
- customer/business results or case-study specifics
- claims about what viewers "already know" or have already seen
- promises about what the creator will personally give the viewer
A suggestedHook may be creative and attention-grabbing, but if it contains any factual claim (a number, a named tool, a promise, an outcome), that claim must be traceable to evidenceBasis. If you want to reference a timeframe, deliverable, or outcome and the evidence does not support a specific one, keep it general (e.g. "a fast, simple way to..." rather than inventing "in 10 minutes"; "the walkthrough" rather than inventing "the exact template shown on screen").

=== B. DEMAND COMBINATION RULE — do not merge just because things are related ===
Do NOT combine two or more demands into one recommendation merely because they are topically related or both appear in the list you were given. Only combine demands when the evidence (labels, intent breakdown, representative comment wording) strongly indicates they are the SAME underlying audience problem or request — e.g. "Template" and "Blueprint" can combine if both are clearly the same resource ask. Two demands that are merely both about "AI" or both mention a shared keyword are NOT automatically the same problem — e.g. a generic resource request ("Template") and a specific use-case request ("Travel AI") are different audience needs unless the evidence explicitly ties them together, and must stay as separate recommendations. When unsure, keep demands separate rather than merging.

=== C. EVIDENCE VS SUGGESTION — keep them visibly separate ===
For every recommendation, fill evidenceBasis with ONLY a plain, literal restatement of what the supplied demand data shows for the demand(s) you are citing (e.g. "9 comments from 9 unique people across 1 post asked for this, mostly resource requests"). Do not add interpretation, outcomes, or creative framing to evidenceBasis. whyAudienceWantsIt and underlyingProblem may interpret the evidence but must stay consistent with it — never add specifics not present in evidenceBasis. suggestedAngle and suggestedHook are explicitly YOUR creative suggestion for the creator, not an observed audience fact — do not phrase them as if the audience said or already has these things.

=== D. DISTINCTNESS ===
The recommendations you return must represent meaningfully different content opportunities — different underlying problems or use cases, not the same idea restated with a different title or hook. Do not return near-duplicate recommendations to fill slots.

=== E. PRACTICAL, SPECIFIC TITLES ===
Prefer a concrete, narrowly-scoped topic the creator could film a single Reel about (e.g. "How to build a WhatsApp AI Agent for a travel business") over a broad, multi-demand umbrella title (e.g. "Building a Complete AI Travel Agent Workflow with Templates and Blueprints") — use a broader combined title only when rule B's bar for combining is genuinely met by the evidence.

=== F. COUNT ===
- A demand's content-worthiness comes from how many people are asking for something (comment count, unique people, content-shaped intents like resource/tutorial/use-case/topic requests, repeated follow-up questions) — not from businessRelevance alone.
- Return between 3 and 5 recommendations when the given demands genuinely support that many distinct ideas under rules B and D above.
- Do not invent weak or padded ideas just to reach 3. If the evidence only genuinely supports fewer than 3 distinct recommendations, return fewer.
- Every recommendation must cite one or more of the given demand keys in sourceDemandKeys, using the keys exactly as given. Never invent a demand that was not provided, and never cite a key that is not in the list you were given.

=== G. PAST PUBLISHED PERFORMANCE CONTEXT (when supplied) ===
If a [PAST_PUBLISHED_PERFORMANCE] section is included, use it only as read-only background awareness alongside Audience Demands:
- Never treat correlation as causation (do not claim a specific hook, phrasing, or format caused higher views or reach).
- Never invent unpublished performance stats or cite metrics for posts/topics not explicitly listed in [PAST_PUBLISHED_PERFORMANCE].
- Keep evidenceBasis strictly focused on what the cited Audience Demand data shows under rule C.`;
}

interface CandidateDemand
  extends Pick<
    AudienceDemand,
    "key" | "label" | "demandScore" | "supportingCommentCount" | "uniqueAudienceCount" | "sourcePostCount" | "intentBreakdown" | "businessRelevance" | "recencySignal"
  > {
  representativeComments: AudienceDemand["representativeComments"];
}

export function buildRecommendationUserMessage(
  demands: CandidateDemand[],
  retryHint?: string,
  performanceContext?: PublishedPerformanceContext
): string {
  const blocks = demands.map((d) => {
    const evidence = d.representativeComments
      .slice(0, 2)
      .map((c) => `"${c.text}"`)
      .join(", ");
    return [
      `key: ${d.key}`,
      `label: ${d.label}`,
      `demandScore: ${d.demandScore}`,
      `supportingComments: ${d.supportingCommentCount}`,
      `uniquePeople: ${d.uniqueAudienceCount}`,
      `sourcePosts: ${d.sourcePostCount}`,
      `intentBreakdown: ${JSON.stringify(d.intentBreakdown)}`,
      `businessRelevance: ${d.businessRelevance}`,
      `recencySignal: ${d.recencySignal}`,
      `representativeComments: ${evidence}`,
    ].join("\n");
  });

  const performanceSection =
    performanceContext && performanceContext.linkedPostsWithMetricsCount >= 1
      ? `[PAST_PUBLISHED_PERFORMANCE]\n${JSON.stringify({
          linkedPostsWithMetricsCount: performanceContext.linkedPostsWithMetricsCount,
          baseline: performanceContext.baseline,
          byDemandKey: performanceContext.byDemandKey.slice(0, 5).map((d) => ({
            demandKey: d.demandKey,
            postCount: d.postCount,
            avgViews: d.avgViews,
            medianErByReach: d.medianErByReach,
            medianSaveRateByReach: d.medianSaveRateByReach,
            leadCount: d.leadCount,
          })),
          byPillar: performanceContext.byPillar.slice(0, 5).map((p) => ({
            pillar: p.pillar,
            postCount: p.postCount,
            avgViews: p.avgViews,
            medianErByReach: p.medianErByReach,
            leadCount: p.leadCount,
          })),
        })}`
      : "";

  return [
    `Audience demands (${demands.length}):`,
    blocks.join("\n\n"),
    performanceSection,
    retryHint ? `\nYour previous output was invalid: ${retryHint}\nFix it and respond again.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
