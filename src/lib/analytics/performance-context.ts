import { db } from "@/lib/db";
import {
  computeAverage,
  computeEngagementRateByReach,
  computeMedianBaseline,
  computeSaveRateByReach,
} from "@/lib/analytics/metrics";
import { parseSourceContextJson } from "@/lib/studio/schema";

export interface DemandKeyPerformanceSummary {
  demandKey: string;
  postCount: number;
  avgViews: number | null;
  medianErByReach: number | null;
  medianSaveRateByReach: number | null;
  totalSaves: number | null;
  leadCount: number;
  leadIntents: string[];
  summaryText: string;
}

export interface PillarPerformanceSummary {
  pillar: string;
  postCount: number;
  avgViews: number | null;
  medianErByReach: number | null;
  medianSaveRateByReach: number | null;
  totalSaves: number | null;
  leadCount: number;
  summaryText: string;
}

export interface FormatPerformanceSummary {
  format: string;
  postCount: number;
  avgViews: number | null;
  medianErByReach: number | null;
  medianSaveRateByReach: number | null;
  leadCount: number;
}

export interface PublishedPerformanceContext {
  accountId: string;
  linkedPostsWithMetricsCount: number;
  baseline: {
    avgViews: number | null;
    medianErByReach: number | null;
    medianSaveRateByReach: number | null;
    totalAttributedLeads: number;
  };
  byDemandKey: DemandKeyPerformanceSummary[];
  byPillar: PillarPerformanceSummary[];
  byFormat: FormatPerformanceSummary[];
}

interface LinkedPostMetricSample {
  contentId: string;
  format: string;
  pillar: string | null;
  sourceDemandKeys: string[];
  views: number | null;
  reach: number | null;
  saves: number | null;
  erByReach: number | null;
  saveRateByReach: number | null;
  leadCount: number;
  leadIntents: string[];
}

function summarizeGroupMetrics(
  label: string,
  items: LinkedPostMetricSample[]
): {
  postCount: number;
  avgViews: number | null;
  medianErByReach: number | null;
  medianSaveRateByReach: number | null;
  totalSaves: number | null;
  leadCount: number;
  leadIntents: string[];
  summaryText: string;
} {
  const avgViews = computeAverage(items.map((i) => i.views)).average;
  const medianErByReach = computeMedianBaseline(
    items.map((i) => i.erByReach),
    1
  ).median;
  const medianSaveRateByReach = computeMedianBaseline(
    items.map((i) => i.saveRateByReach),
    1
  ).median;
  const nonNullSaves = items
    .map((i) => i.saves)
    .filter((v): v is number => v !== null);
  const totalSaves =
    nonNullSaves.length > 0
      ? nonNullSaves.reduce((acc, n) => acc + n, 0)
      : null;
  const leadCount = items.reduce((acc, i) => acc + i.leadCount, 0);
  const leadIntents = [
    ...new Set(items.flatMap((i) => i.leadIntents)),
  ].sort();

  const parts: string[] = [
    `${items.length} published post(s) linked to "${label}"`,
  ];
  if (avgViews !== null) parts.push(`avg ${Math.round(avgViews)} views`);
  if (medianErByReach !== null) {
    parts.push(`median ${medianErByReach.toFixed(1)}% ER by reach`);
  }
  if (totalSaves !== null) parts.push(`${totalSaves} total saves`);
  if (leadCount > 0) {
    const intentSuffix =
      leadIntents.length > 0 ? ` (${leadIntents.join(", ")})` : "";
    parts.push(`${leadCount} attributed lead(s)${intentSuffix}`);
  }

  return {
    postCount: items.length,
    avgViews: avgViews !== null ? Math.round(avgViews) : null,
    medianErByReach:
      medianErByReach !== null ? Number(medianErByReach.toFixed(2)) : null,
    medianSaveRateByReach:
      medianSaveRateByReach !== null
        ? Number(medianSaveRateByReach.toFixed(2))
        : null,
    totalSaves,
    leadCount,
    leadIntents,
    summaryText: parts.join(", ") + ".",
  };
}

/**
 * Computes factual, account-scoped published performance context grouped by
 * `sourceDemandKeys`, `contentPillar`, and `format`. Strictly read-only and
 * separate from `computeAudienceDemands()`.
 */
export async function computePublishedPerformanceContext(
  accountId: string
): Promise<PublishedPerformanceContext> {
  const linkedPosts = await db.content.findMany({
    where: {
      accountId,
      masterContentId: { not: null },
    },
    include: {
      masterContent: {
        select: {
          contentPillar: true,
          format: true,
          sourceContextJson: true,
        },
      },
      snapshots: {
        orderBy: { capturedAt: "desc" },
        take: 3,
      },
      leads: {
        select: { intent: true },
      },
    },
  });

  const samples: LinkedPostMetricSample[] = [];
  for (const post of linkedPosts) {
    if (!post.masterContent) continue;
    const snap =
      post.snapshots.find(
        (s) =>
          s.views !== null ||
          s.reach !== null ||
          s.saves !== null ||
          s.shares !== null ||
          s.likes !== null ||
          s.comments !== null ||
          s.totalInteractions !== null
      ) ?? null;
    if (!snap) continue;

    const sourceContext = parseSourceContextJson(
      post.masterContent.sourceContextJson
    );
    samples.push({
      contentId: post.id,
      format: post.mediaProductType ?? post.contentType,
      pillar: post.masterContent.contentPillar?.trim() || null,
      sourceDemandKeys: sourceContext?.sourceDemandKeys ?? [],
      views: snap.views,
      reach: snap.reach,
      saves: snap.saves,
      erByReach: computeEngagementRateByReach(snap),
      saveRateByReach: computeSaveRateByReach(snap),
      leadCount: post.leads.length,
      leadIntents: post.leads
        .map((l) => l.intent)
        .filter((i): i is string => Boolean(i)),
    });
  }

  if (samples.length === 0) {
    return {
      accountId,
      linkedPostsWithMetricsCount: 0,
      baseline: {
        avgViews: null,
        medianErByReach: null,
        medianSaveRateByReach: null,
        totalAttributedLeads: 0,
      },
      byDemandKey: [],
      byPillar: [],
      byFormat: [],
    };
  }

  const demandGroups = new Map<string, LinkedPostMetricSample[]>();
  const pillarGroups = new Map<string, LinkedPostMetricSample[]>();
  const formatGroups = new Map<string, LinkedPostMetricSample[]>();

  for (const sample of samples) {
    for (const key of sample.sourceDemandKeys) {
      const arr = demandGroups.get(key) ?? [];
      arr.push(sample);
      demandGroups.set(key, arr);
    }
    if (sample.pillar) {
      const arr = pillarGroups.get(sample.pillar) ?? [];
      arr.push(sample);
      pillarGroups.set(sample.pillar, arr);
    }
    const fmtArr = formatGroups.get(sample.format) ?? [];
    fmtArr.push(sample);
    formatGroups.set(sample.format, fmtArr);
  }

  const byDemandKey: DemandKeyPerformanceSummary[] = [
    ...demandGroups.entries(),
  ]
    .map(([demandKey, items]) => ({
      demandKey,
      ...summarizeGroupMetrics(demandKey, items),
    }))
    .sort((a, b) => b.postCount - a.postCount || b.leadCount - a.leadCount);

  const byPillar: PillarPerformanceSummary[] = [...pillarGroups.entries()]
    .map(([pillar, items]) => {
      const summary = summarizeGroupMetrics(pillar, items);
      return {
        pillar,
        postCount: summary.postCount,
        avgViews: summary.avgViews,
        medianErByReach: summary.medianErByReach,
        medianSaveRateByReach: summary.medianSaveRateByReach,
        totalSaves: summary.totalSaves,
        leadCount: summary.leadCount,
        summaryText: summary.summaryText,
      };
    })
    .sort((a, b) => b.postCount - a.postCount || b.leadCount - a.leadCount);

  const byFormat: FormatPerformanceSummary[] = [...formatGroups.entries()]
    .map(([format, items]) => {
      const summary = summarizeGroupMetrics(format, items);
      return {
        format,
        postCount: summary.postCount,
        avgViews: summary.avgViews,
        medianErByReach: summary.medianErByReach,
        medianSaveRateByReach: summary.medianSaveRateByReach,
        leadCount: summary.leadCount,
      };
    })
    .sort((a, b) => b.postCount - a.postCount);

  const baselineSummary = summarizeGroupMetrics("all linked", samples);

  return {
    accountId,
    linkedPostsWithMetricsCount: samples.length,
    baseline: {
      avgViews: baselineSummary.avgViews,
      medianErByReach: baselineSummary.medianErByReach,
      medianSaveRateByReach: baselineSummary.medianSaveRateByReach,
      totalAttributedLeads: baselineSummary.leadCount,
    },
    byDemandKey,
    byPillar,
    byFormat,
  };
}
