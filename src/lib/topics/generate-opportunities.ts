import { db } from "@/lib/db";
import type { TopicAnalysisEngine } from "@/lib/topics/topic-engine";

const MIN_EVIDENCE = 3;

function clamp(n: number, lo = 0, hi = 100) {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

// Deterministic aggregation over already-analyzed comments (spec §13/§15 of
// the re-alignment): component scores are stored separately, never collapsed
// into one opaque number, and every opportunity keeps its evidence
// (ClusterMember rows) so "view supporting comments" is always possible.
//
// `accountId`, when given, scopes both the evidence pool and the
// "already covered" content check to that one account — so running analysis
// for a real Instagram account never pulls in mock (or any other account's)
// comments as evidence. Omitting it preserves the original full-dataset
// behavior (e.g. the mock-data batch script). Same-named topics across
// accounts still merge into one ContentOpportunity by design (spec's
// cross-platform intelligence goal, unchanged here) — scoping controls what
// feeds a given run, not whether topics can ever merge.
export async function generateContentOpportunities(engine: TopicAnalysisEngine, options?: { accountId?: string }) {
  const accountId = options?.accountId;
  const analyses = await db.commentAnalysis.findMany({
    where: { topic: { not: null }, ...(accountId ? { interaction: { accountId } } : {}) },
    select: {
      interactionId: true,
      topic: true,
      businessSignal: true,
      interaction: {
        select: {
          platform: true,
          contentId: true,
          likeCount: true,
          publishedAt: true,
        },
      },
    },
  });

  const groups = engine.group(
    analyses.filter((a) => a.topic).map((a) => ({ interactionId: a.interactionId, topic: a.topic! }))
  );

  const byInteraction = new Map(analyses.map((a) => [a.interactionId, a]));
  const existingTitles = (
    await db.content.findMany({ where: accountId ? { accountId } : undefined, select: { title: true, caption: true } })
  )
    .map((c) => `${c.title ?? ""} ${c.caption ?? ""}`.toLowerCase())
    .join(" | ");

  const results = [];
  for (const group of groups) {
    if (group.interactionIds.length < MIN_EVIDENCE) continue;

    const members = group.interactionIds
      .map((id) => byInteraction.get(id))
      .filter((m): m is NonNullable<typeof m> => Boolean(m));

    const platforms = new Set(members.map((m) => m.interaction.platform));
    const totalLikes = members.reduce((sum, m) => sum + m.interaction.likeCount, 0);
    const businessCount = members.filter((m) => m.businessSignal).length;
    const mostRecent = members
      .map((m) => m.interaction.publishedAt)
      .filter((d): d is Date => Boolean(d))
      .sort((a, b) => b.getTime() - a.getTime())[0];

    const demandScore = clamp(group.interactionIds.length * 8);
    const crossPlatformScore = clamp(platforms.size * 33);
    const engagementScore = clamp(totalLikes * 2);
    const businessRelevanceScore = clamp((businessCount / members.length) * 100);

    let recencyScore = 15;
    if (mostRecent) {
      const days = (Date.now() - mostRecent.getTime()) / (1000 * 60 * 60 * 24);
      recencyScore = days <= 7 ? 100 : days <= 30 ? 70 : days <= 90 ? 40 : 15;
    }

    // Cheap "already covered" heuristic: do the topic's own words already
    // show up in an existing title/caption? Not semantic, just substring —
    // good enough to flag the obvious case without embeddings.
    const topicWords = group.label.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    const coveredWordHits = topicWords.filter((w) => existingTitles.includes(w)).length;
    const alreadyCovered = topicWords.length > 0 && coveredWordHits / topicWords.length >= 0.6;
    const contentGapScore = alreadyCovered ? 20 : 80;
    const alreadyCoveredPenalty = alreadyCovered ? 30 : 0;

    const totalScore = clamp(
      demandScore * 0.3 +
        recencyScore * 0.15 +
        crossPlatformScore * 0.15 +
        engagementScore * 0.1 +
        contentGapScore * 0.2 +
        businessRelevanceScore * 0.1 -
        alreadyCoveredPenalty
    );

    const opportunity = await db.contentOpportunity.upsert({
      where: { topic: group.label },
      create: {
        title: group.label,
        topic: group.label,
        demandScore,
        recencyScore,
        crossPlatformScore,
        engagementScore,
        contentGapScore,
        businessRelevanceScore,
        alreadyCoveredPenalty,
        totalScore,
      },
      update: {
        demandScore,
        recencyScore,
        crossPlatformScore,
        engagementScore,
        contentGapScore,
        businessRelevanceScore,
        alreadyCoveredPenalty,
        totalScore,
      },
    });

    const cluster = await db.topicCluster.upsert({
      where: { contentOpportunityId: opportunity.id },
      create: { label: group.label, clusteringMethod: engine.method, contentOpportunityId: opportunity.id },
      update: { label: group.label, clusteringMethod: engine.method },
    });

    // SQLite's createMany doesn't support skipDuplicates; the deleteMany
    // just above already clears any prior members, so it isn't needed.
    await db.clusterMember.deleteMany({ where: { clusterId: cluster.id } });
    await db.clusterMember.createMany({
      data: group.interactionIds.map((interactionId) => ({ clusterId: cluster.id, interactionId })),
    });

    results.push({ opportunity, evidenceCount: group.interactionIds.length });
  }

  return results;
}
