import { db } from "@/lib/db";
import { toZonedDateKey } from "@/lib/calendar/timezone";
import {
  classifyPerformanceTier,
  computeAverage,
  computeBaselineDeltaPct,
  computeCommentRateByReach,
  computeEngagementRateByReach,
  computeMedianBaseline,
  computeSaveRateByReach,
  computeShareRateByReach,
  getTotalInteractionsDetails,
  parseMetricStatusJson,
  type MetricSourceKind,
  type MetricStatusCode,
  type PerformanceTier,
} from "@/lib/analytics/metrics";
import { normalizeCanonicalFormat } from "@/lib/intelligence/performance-metrics";
import {
  evaluateAccountInsightsHealth,
  type AccountInsightsHealth,
} from "@/lib/instagram/sync-status";
import {
  parseBriefJson,
  parsePublishingAssetsJson,
  parseScriptPackageJson,
  parseSourceContextJson,
  type ScriptSection,
  type SourceRecommendationContext,
} from "@/lib/studio/schema";

export type AnalyticsDateRange = "7d" | "30d" | "90d" | "all";
export type AnalyticsLinkFilter = "all" | "linked" | "unlinked" | "standalone";
export type AnalyticsTierFilter =
  | "all"
  | "outperforming"
  | "baseline"
  | "underperforming";

export interface ScopedAccountSummary {
  id: string;
  platform: string;
  platformAccountId: string;
  username: string;
  displayName?: string | null;
  accountType?: string | null;
  status: string;
  accessTokenRef?: string | null;
  scopes?: string | null;
  tokenExpiresAt?: Date | string | null;
}

export interface AnalyticsWorkspaceFilters {
  range?: AnalyticsDateRange;
  format?: string | null;
  pillar?: string | null;
  linkStatus?: AnalyticsLinkFilter;
  performanceTier?: AnalyticsTierFilter;
  accountId?: string | null;
  now?: Date;
}

export interface ContentPerformanceRow {
  id: string;
  accountId: string;
  accountUsername: string;
  platform: string;
  platformContentId: string;
  contentType: string;
  mediaProductType: string | null;
  title: string | null;
  caption: string | null;
  url: string | null;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  publishedDateKeyIst: string | null;
  isStandalone: boolean;
  lastInsightsSyncAt: string | null;
  masterContent: {
    id: string;
    title: string;
    topic: string | null;
    contentPillar: string | null;
    format: string;
    status: string;
    sourceKind: string;
    plannedFor: string | null;
    hookPreview: string | null;
    primaryCta: string | null;
    targetDurationSec: number | null;
    sourceDemandKeys: string[];
  } | null;
  snapshotStatus: string | null;
  snapshotCapturedAt: string | null;
  snapshotErrorMessage: string | null;
  metricStatus: Partial<Record<string, MetricStatusCode>>;
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  totalInteractions: number | null;
  totalInteractionsSource: MetricSourceKind | null;
  avgWatchTimeMs: number | null;
  totalWatchTimeMs: number | null;
  engagementRateByReach: number | null;
  saveRateByReach: number | null;
  shareRateByReach: number | null;
  commentRateByReach: number | null;
  baselineDeltaPct: number | null;
  baselineSampleCount: number;
  performanceTier: PerformanceTier;
  analyzedCommentCount: number;
  topCommentCategory: string | null;
  leadCount: number;
  leadIntents: string[];
}

export interface AccountTrendPoint {
  periodDateKey: string;
  views: number | null;
  reach: number | null;
  accountsEngaged: number | null;
  totalInteractions: number | null;
  profileViews: number | null;
  profileLinksTaps: number | null;
  follows: number | null;
  unfollows: number | null;
  followerCountTotal: number | null;
  status: string;
}

export interface DimensionBreakdownItem {
  key: string;
  label: string;
  postCount: number;
  totalViews: number | null;
  avgViews: number | null;
  medianErByReach: number | null;
  medianSaveRateByReach: number | null;
  medianShareRateByReach: number | null;
  leadCount: number;
  analyzedRequestCount: number;
}

export interface AnalyticsWorkspaceData {
  range: AnalyticsDateRange;
  activeAccountIds: string[];
  kpis: {
    totalViews: number | null;
    viewsCoverage: { withData: number; total: number };
    postReachTotal: number | null;
    reachCoverage: { withData: number; total: number };
    accountPeriodUniqueReach: number | null;
    accountPeriodUniqueReachStatus: MetricStatusCode | null;
    accountPeriodViews: number | null;
    accountPeriodViewsStatus: MetricStatusCode | null;
    accountPeriodAccountsEngaged: number | null;
    accountPeriodAccountsEngagedStatus: MetricStatusCode | null;
    accountPeriodTotalInteractions: number | null;
    accountPeriodTotalInteractionsStatus: MetricStatusCode | null;
    accountPeriodProfileLinksTaps: number | null;
    accountPeriodProfileLinksTapsStatus: MetricStatusCode | null;
    accountPeriodRangeDays: number | null;
    accountPeriodCapturedAt: string | null;
    accountPeriodDateKeyStart: string | null;
    accountPeriodDateKeyEnd: string | null;
    accountAvgDailyReach: number | null;
    accountDailyReachSampleCount: number;
    accountHasDailyViews: boolean;
    latestFollowerCount: number | null;
    totalPostInteractions: number | null;
    medianEngagementRateByReach: number | null;
    medianErSampleCount: number;
    avgViewsPerReel: number | null;
    avgViewsPerReelSampleCount: number;
    publishedPostsCount: number;
    linkedPostsCount: number;
    unlinkedQueueCount: number;
    standaloneCount: number;
    totalAttributedLeads: number;
  };
  accountTrend: AccountTrendPoint[];
  rows: ContentPerformanceRow[];
  availablePillars: string[];
  availableFormats: string[];
  pillarRollups: DimensionBreakdownItem[];
  formatBreakdowns: DimensionBreakdownItem[];
  durationBreakdowns: DimensionBreakdownItem[];
  sourceKindBreakdowns: DimensionBreakdownItem[];
  attributionSummary: {
    postsWithLeadsCount: number;
    totalLeadsCount: number;
    leadsByIntent: Array<{ intent: string; count: number }>;
    leadsByStatus: Array<{ status: string; count: number }>;
  };
  accountsHealth: Array<{
    accountId: string;
    username: string;
    platform: string;
    health: AccountInsightsHealth;
  }>;
  latestSyncRuns: Array<{
    id: string;
    accountId: string;
    syncType: string;
    status: string;
    objectsFetched: number;
    errorMessage: string | null;
    startedAt: string;
    finishedAt: string | null;
  }>;
}

const REQUEST_CATEGORIES = new Set([
  "RESOURCE_REQUEST",
  "TUTORIAL_REQUEST",
  "TOPIC_REQUEST",
  "USE_CASE_REQUEST",
  "NEW_VIDEO_IDEA",
  "FOLLOW_UP_QUESTION",
]);

function getRangeStart(range: AnalyticsDateRange, now: Date): Date | null {
  const days =
    range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;
  if (days === null) return null;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

function getDurationBucket(seconds: number | null): { key: string; label: string } {
  if (seconds === null || !Number.isFinite(seconds)) {
    return { key: "unspecified", label: "Duration Unspecified" };
  }
  if (seconds <= 38) return { key: "30s", label: "Short (~30s)" };
  if (seconds <= 65) return { key: "45_60s", label: "Standard (45–60s)" };
  return { key: "60_90s", label: "Deep (60–90s)" };
}

function buildBreakdown(
  rows: ContentPerformanceRow[],
  groupFn: (row: ContentPerformanceRow) => { key: string; label: string }
): DimensionBreakdownItem[] {
  const groups = new Map<
    string,
    { label: string; items: ContentPerformanceRow[] }
  >();
  for (const row of rows) {
    const { key, label } = groupFn(row);
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(row);
    } else {
      groups.set(key, { label, items: [row] });
    }
  }

  return [...groups.entries()]
    .map(([key, { label, items }]) => {
      const viewsValues = items
        .map((i) => i.views)
        .filter((v): v is number => v !== null);
      const totalViews =
        viewsValues.length > 0
          ? viewsValues.reduce((acc, n) => acc + n, 0)
          : null;
      const avgViews = computeAverage(viewsValues).average;
      const medianErByReach = computeMedianBaseline(
        items.map((i) => i.engagementRateByReach),
        1
      ).median;
      const medianSaveRateByReach = computeMedianBaseline(
        items.map((i) => i.saveRateByReach),
        1
      ).median;
      const medianShareRateByReach = computeMedianBaseline(
        items.map((i) => i.shareRateByReach),
        1
      ).median;
      const leadCount = items.reduce((acc, i) => acc + i.leadCount, 0);
      const analyzedRequestCount = items.reduce(
        (acc, i) => acc + i.analyzedCommentCount,
        0
      );

      return {
        key,
        label,
        postCount: items.length,
        totalViews,
        avgViews,
        medianErByReach,
        medianSaveRateByReach,
        medianShareRateByReach,
        leadCount,
        analyzedRequestCount,
      };
    })
    .sort((a, b) => {
      if (b.leadCount !== a.leadCount) return b.leadCount - a.leadCount;
      return (b.totalViews ?? -1) - (a.totalViews ?? -1);
    });
}

function extractMasterHookAndAssets(master: {
  hook: string | null;
  cta: string | null;
  briefJson: string | null;
  scriptPackageJson: string | null;
  publishingAssetsJson: string | null;
  sourceContextJson: string | null;
}) {
  const brief = parseBriefJson(master.briefJson);
  const scriptPkg = parseScriptPackageJson(master.scriptPackageJson);
  const assets = parsePublishingAssetsJson(master.publishingAssetsJson);
  const sourceContext = parseSourceContextJson(master.sourceContextJson);

  const hookFromSection =
    scriptPkg?.sections.find((s) => s.key === "hook")?.text ?? null;
  const hookPreview = hookFromSection ?? master.hook ?? null;
  const primaryCta = assets?.primaryCta ?? master.cta ?? null;

  return {
    brief,
    scriptPkg,
    assets,
    sourceContext,
    hookPreview,
    primaryCta,
  };
}

/**
 * Queries scoped analytics KPIs, account daily trend, post performance table,
 * topic/pillar/format breakdowns, business attribution, and sync freshness.
 */
export async function getAnalyticsWorkspaceData(
  scopedAccounts: readonly ScopedAccountSummary[],
  filters: AnalyticsWorkspaceFilters = {}
): Promise<AnalyticsWorkspaceData> {
  const now = filters.now ?? new Date();
  const range: AnalyticsDateRange = filters.range ?? "30d";
  const rangeStart = getRangeStart(range, now);

  const scopedIds = scopedAccounts.map((a) => a.id);
  const activeAccountIds =
    filters.accountId && scopedIds.includes(filters.accountId)
      ? [filters.accountId]
      : scopedIds;

  const accountById = new Map(scopedAccounts.map((a) => [a.id, a]));

  const accountsHealth = scopedAccounts
    .filter((a) => activeAccountIds.includes(a.id) && a.platform === "instagram")
    .map((a) => ({
      accountId: a.id,
      username: a.username,
      platform: a.platform,
      health: evaluateAccountInsightsHealth(
        {
          status: a.status,
          accessTokenRef: a.accessTokenRef ?? null,
          tokenExpiresAt: a.tokenExpiresAt ?? null,
          scopes: a.scopes ?? null,
        },
        now
      ),
    }));

  if (activeAccountIds.length === 0) {
    return {
      range,
      activeAccountIds: [],
      kpis: {
        totalViews: null,
        viewsCoverage: { withData: 0, total: 0 },
        postReachTotal: null,
        reachCoverage: { withData: 0, total: 0 },
        accountPeriodUniqueReach: null,
        accountPeriodUniqueReachStatus: null,
        accountPeriodViews: null,
        accountPeriodViewsStatus: null,
        accountPeriodAccountsEngaged: null,
        accountPeriodAccountsEngagedStatus: null,
        accountPeriodTotalInteractions: null,
        accountPeriodTotalInteractionsStatus: null,
        accountPeriodProfileLinksTaps: null,
        accountPeriodProfileLinksTapsStatus: null,
        accountPeriodRangeDays: null,
        accountPeriodCapturedAt: null,
        accountPeriodDateKeyStart: null,
        accountPeriodDateKeyEnd: null,
        accountAvgDailyReach: null,
        accountDailyReachSampleCount: 0,
        accountHasDailyViews: false,
        latestFollowerCount: null,
        totalPostInteractions: null,
        medianEngagementRateByReach: null,
        medianErSampleCount: 0,
        avgViewsPerReel: null,
        avgViewsPerReelSampleCount: 0,
        publishedPostsCount: 0,
        linkedPostsCount: 0,
        unlinkedQueueCount: 0,
        standaloneCount: 0,
        totalAttributedLeads: 0,
      },
      accountTrend: [],
      rows: [],
      availablePillars: [],
      availableFormats: [],
      pillarRollups: [],
      formatBreakdowns: [],
      durationBreakdowns: [],
      sourceKindBreakdowns: [],
      attributionSummary: {
        postsWithLeadsCount: 0,
        totalLeadsCount: 0,
        leadsByIntent: [],
        leadsByStatus: [],
      },
      accountsHealth,
      latestSyncRuns: [],
    };
  }

  const requestedRangeDays =
    range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;

  const [allContent, accountSnapshots, accountPeriodSnapshots, latestSyncRunsRaw] =
    await Promise.all([
    db.content.findMany({
      where: {
        accountId: { in: activeAccountIds },
      },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      include: {
        masterContent: {
          select: {
            id: true,
            title: true,
            topic: true,
            contentPillar: true,
            format: true,
            status: true,
            sourceKind: true,
            plannedFor: true,
            hook: true,
            cta: true,
            briefJson: true,
            scriptPackageJson: true,
            publishingAssetsJson: true,
            sourceContextJson: true,
          },
        },
        snapshots: {
          orderBy: { capturedAt: "desc" },
          take: 5,
        },
        interactions: {
          where: { analysis: { isNot: null } },
          select: {
            analysis: {
              select: {
                primaryCategory: true,
              },
            },
          },
        },
        leads: {
          select: {
            id: true,
            intent: true,
            status: true,
          },
        },
      },
    }),
    db.accountAnalyticsSnapshot.findMany({
      where: {
        accountId: { in: activeAccountIds },
        ...(rangeStart ? { periodEnd: { gte: rangeStart } } : {}),
      },
      orderBy: { periodDateKey: "asc" },
    }),
    db.accountAnalyticsPeriodSnapshot.findMany({
      where: {
        accountId: { in: activeAccountIds },
        ...(requestedRangeDays !== null ? { rangeDays: requestedRangeDays } : {}),
      },
      orderBy: { capturedAt: "desc" },
      take: 10,
    }),
    db.syncRun.findMany({
      where: {
        accountId: { in: activeAccountIds },
        syncType: { in: ["insights_account", "insights_media"] },
      },
      orderBy: { startedAt: "desc" },
      take: 8,
    }),
  ]);

  // Compute same-format baselines across all posts for each (accountId, contentType)
  const formatViewBuckets = new Map<string, Array<number | null>>();
  for (const item of allContent) {
    const latestNumeric =
      item.snapshots.find(
        (s) => s.views !== null || s.reach !== null
      ) ?? item.snapshots[0];
    const bucketKey = `${item.accountId}:${item.contentType}`;
    const arr = formatViewBuckets.get(bucketKey) ?? [];
    arr.push(latestNumeric?.views ?? null);
    formatViewBuckets.set(bucketKey, arr);
  }

  const baselineByBucket = new Map<
    string,
    { median: number | null; sampleCount: number }
  >();
  for (const [key, values] of formatViewBuckets.entries()) {
    baselineByBucket.set(key, computeMedianBaseline(values, 5));
  }

  // Filter content by range
  const rangeFilteredContent = rangeStart
    ? allContent.filter((c) => c.publishedAt && c.publishedAt >= rangeStart)
    : allContent;

  const builtRows: ContentPerformanceRow[] = rangeFilteredContent.map((item) => {
    const latestSnap = item.snapshots[0] ?? null;
    const numericSnap =
      item.snapshots.find(
        (s) =>
          s.views !== null ||
          s.reach !== null ||
          s.likes !== null ||
          s.comments !== null ||
          s.saves !== null ||
          s.shares !== null
      ) ?? latestSnap;

    const interactionsInfo = getTotalInteractionsDetails(numericSnap);
    const er = computeEngagementRateByReach(numericSnap);
    const saveRate = computeSaveRateByReach(numericSnap);
    const shareRate = computeShareRateByReach(numericSnap);
    const commentRate = computeCommentRateByReach(numericSnap);

    const baseline = baselineByBucket.get(`${item.accountId}:${item.contentType}`) ?? {
      median: null,
      sampleCount: 0,
    };
    const deltaPct = computeBaselineDeltaPct(numericSnap?.views, baseline.median);
    const tier = classifyPerformanceTier(deltaPct);

    const categoryCounts = new Map<string, number>();
    let requestCommentCount = 0;
    for (const inter of item.interactions) {
      const cat = inter.analysis?.primaryCategory;
      if (cat) {
        categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
        if (REQUEST_CATEGORIES.has(cat)) {
          requestCommentCount += 1;
        }
      }
    }
    const topCategory =
      [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    const leadIntents = [
      ...new Set(
        item.leads
          .map((l) => l.intent)
          .filter((intent): intent is string => Boolean(intent))
      ),
    ];

    const masterDetails = item.masterContent
      ? extractMasterHookAndAssets(item.masterContent)
      : null;

    return {
      id: item.id,
      accountId: item.accountId,
      accountUsername: accountById.get(item.accountId)?.username ?? "unknown",
      platform: item.platform,
      platformContentId: item.platformContentId,
      contentType: item.contentType,
      mediaProductType: item.mediaProductType,
      title: item.title,
      caption: item.caption,
      url: item.url,
      thumbnailUrl: item.thumbnailUrl,
      publishedAt: item.publishedAt ? item.publishedAt.toISOString() : null,
      publishedDateKeyIst: item.publishedAt
        ? toZonedDateKey(item.publishedAt, "Asia/Kolkata")
        : null,
      isStandalone: item.isStandalone,
      lastInsightsSyncAt: item.lastInsightsSyncAt
        ? item.lastInsightsSyncAt.toISOString()
        : null,
      masterContent: item.masterContent
        ? {
            id: item.masterContent.id,
            title: item.masterContent.title,
            topic: item.masterContent.topic,
            contentPillar: item.masterContent.contentPillar,
            format: item.masterContent.format,
            status: item.masterContent.status,
            sourceKind: item.masterContent.sourceKind,
            plannedFor: item.masterContent.plannedFor
              ? item.masterContent.plannedFor.toISOString()
              : null,
            hookPreview: masterDetails?.hookPreview ?? null,
            primaryCta: masterDetails?.primaryCta ?? null,
            targetDurationSec: masterDetails?.brief?.targetDurationSec ?? null,
            sourceDemandKeys: masterDetails?.sourceContext?.sourceDemandKeys ?? [],
          }
        : null,
      snapshotStatus: latestSnap?.status ?? null,
      snapshotCapturedAt: latestSnap?.capturedAt
        ? latestSnap.capturedAt.toISOString()
        : null,
      snapshotErrorMessage: latestSnap?.errorMessage ?? null,
      metricStatus: parseMetricStatusJson(latestSnap?.metricStatusJson),
      views: numericSnap?.views ?? null,
      reach: numericSnap?.reach ?? null,
      likes: numericSnap?.likes ?? null,
      comments: numericSnap?.comments ?? null,
      shares: numericSnap?.shares ?? null,
      saves: numericSnap?.saves ?? null,
      totalInteractions: interactionsInfo.value,
      totalInteractionsSource: interactionsInfo.source,
      avgWatchTimeMs: numericSnap?.avgWatchTimeMs ?? null,
      totalWatchTimeMs: numericSnap?.totalWatchTimeMs ?? null,
      engagementRateByReach: er,
      saveRateByReach: saveRate,
      shareRateByReach: shareRate,
      commentRateByReach: commentRate,
      baselineDeltaPct: deltaPct,
      baselineSampleCount: baseline.sampleCount,
      performanceTier: tier,
      analyzedCommentCount: requestCommentCount,
      topCommentCategory: topCategory,
      leadCount: item.leads.length,
      leadIntents,
    };
  });

  const availablePillars = [
    ...new Set(
      builtRows
        .map((r) => r.masterContent?.contentPillar)
        .filter((p): p is string => Boolean(p))
    ),
  ].sort();

  const availableFormats = [
    ...new Set(builtRows.map((r) => r.contentType)),
  ].sort();

  const filteredRows = builtRows.filter((row) => {
    if (filters.format && filters.format !== "all" && row.contentType !== filters.format) {
      return false;
    }
    if (
      filters.pillar &&
      filters.pillar !== "all" &&
      (row.masterContent?.contentPillar ?? "Unassigned") !== filters.pillar
    ) {
      return false;
    }
    if (filters.linkStatus === "linked" && !row.masterContent) return false;
    if (
      filters.linkStatus === "unlinked" &&
      (row.masterContent !== null || row.isStandalone)
    ) {
      return false;
    }
    if (filters.linkStatus === "standalone" && !row.isStandalone) return false;
    if (
      filters.performanceTier &&
      filters.performanceTier !== "all" &&
      row.performanceTier !== filters.performanceTier
    ) {
      return false;
    }
    return true;
  });

  // KPIs
  const nonNullViews = filteredRows
    .map((r) => r.views)
    .filter((v): v is number => v !== null);
  const nonNullReach = filteredRows
    .map((r) => r.reach)
    .filter((v): v is number => v !== null);
  const nonNullInteractions = filteredRows
    .map((r) => r.totalInteractions)
    .filter((v): v is number => v !== null);

  const erMedian = computeMedianBaseline(
    filteredRows.map((r) => r.engagementRateByReach),
    1
  );
  const reelAvg = computeAverage(
    filteredRows
      .filter((r) => r.contentType === "reel" || r.mediaProductType === "REELS")
      .map((r) => r.views)
  );

  // Account-level daily trend aggregation (if multiple accounts active, aggregate per dateKey)
  const trendByDate = new Map<string, AccountTrendPoint>();
  let latestFollowerCount: number | null = null;
  for (const snap of accountSnapshots) {
    if (snap.followerCountTotal !== null) {
      latestFollowerCount = snap.followerCountTotal;
    }
    const existing = trendByDate.get(snap.periodDateKey);
    if (!existing) {
      trendByDate.set(snap.periodDateKey, {
        periodDateKey: snap.periodDateKey,
        views: snap.views,
        reach: snap.reach,
        accountsEngaged: snap.accountsEngaged,
        totalInteractions: snap.totalInteractions,
        profileViews: snap.profileViews,
        profileLinksTaps: snap.profileLinksTaps,
        follows: snap.follows,
        unfollows: snap.unfollows,
        followerCountTotal: snap.followerCountTotal,
        status: snap.status,
      });
    } else {
      const sumOpt = (a: number | null, b: number | null) =>
        a === null && b === null ? null : (a ?? 0) + (b ?? 0);
      existing.views = sumOpt(existing.views, snap.views);
      existing.reach = sumOpt(existing.reach, snap.reach);
      existing.accountsEngaged = sumOpt(
        existing.accountsEngaged,
        snap.accountsEngaged
      );
      existing.totalInteractions = sumOpt(
        existing.totalInteractions,
        snap.totalInteractions
      );
      existing.profileViews = sumOpt(existing.profileViews, snap.profileViews);
      existing.profileLinksTaps = sumOpt(
        existing.profileLinksTaps,
        snap.profileLinksTaps
      );
      existing.follows = sumOpt(existing.follows, snap.follows);
      existing.unfollows = sumOpt(existing.unfollows, snap.unfollows);
      existing.followerCountTotal =
        snap.followerCountTotal ?? existing.followerCountTotal;
    }
  }

  const accountTrend = [...trendByDate.values()].sort((a, b) =>
    a.periodDateKey.localeCompare(b.periodDateKey)
  );

  const accountReachAvg = computeAverage(
    accountTrend.map((d) => d.reach)
  );
  const accountHasDailyViews = accountTrend.some((d) => d.views !== null);

  // Period-level aggregates (`metric_type=total_value`) — only exposed when backed by a verified
  // AccountAnalyticsPeriodSnapshot for a single account & exact matching range (never summed daily reach).
  const matchedPeriodSnap =
    activeAccountIds.length === 1 && requestedRangeDays !== null
      ? accountPeriodSnapshots.find(
          (p) =>
            p.accountId === activeAccountIds[0] &&
            p.rangeDays === requestedRangeDays
        ) ?? null
      : null;
  const periodMetricStatus = parseMetricStatusJson(
    matchedPeriodSnap?.metricStatusJson
  );
  if (
    latestFollowerCount === null &&
    matchedPeriodSnap?.followerCountTotal !== null &&
    matchedPeriodSnap?.followerCountTotal !== undefined
  ) {
    latestFollowerCount = matchedPeriodSnap.followerCountTotal;
  } else if (
    matchedPeriodSnap?.followerCountTotal !== null &&
    matchedPeriodSnap?.followerCountTotal !== undefined &&
    accountSnapshots.length > 0
  ) {
    const latestDailyCapturedAt =
      accountSnapshots[accountSnapshots.length - 1]?.capturedAt?.getTime() ?? 0;
    if (matchedPeriodSnap.capturedAt.getTime() >= latestDailyCapturedAt) {
      latestFollowerCount = matchedPeriodSnap.followerCountTotal;
    }
  }

  // Attribution rollups across filtered posts
  const filteredContentIds = new Set(filteredRows.map((r) => r.id));
  const intentCountMap = new Map<string, number>();
  const statusCountMap = new Map<string, number>();
  let totalLeadsCount = 0;
  let postsWithLeadsCount = 0;

  for (const c of rangeFilteredContent) {
    if (!filteredContentIds.has(c.id)) continue;
    if (c.leads.length > 0) postsWithLeadsCount += 1;
    for (const lead of c.leads) {
      totalLeadsCount += 1;
      const intentKey = lead.intent ?? "UNSPECIFIED";
      intentCountMap.set(intentKey, (intentCountMap.get(intentKey) ?? 0) + 1);
      statusCountMap.set(lead.status, (statusCountMap.get(lead.status) ?? 0) + 1);
    }
  }

  return {
    range,
    activeAccountIds,
    kpis: {
      totalViews:
        nonNullViews.length > 0
          ? nonNullViews.reduce((acc, n) => acc + n, 0)
          : null,
      viewsCoverage: { withData: nonNullViews.length, total: filteredRows.length },
      postReachTotal:
        nonNullReach.length > 0
          ? nonNullReach.reduce((acc, n) => acc + n, 0)
          : null,
      reachCoverage: { withData: nonNullReach.length, total: filteredRows.length },
      accountPeriodUniqueReach: matchedPeriodSnap?.uniqueReach ?? null,
      accountPeriodUniqueReachStatus:
        periodMetricStatus.uniqueReach ?? null,
      accountPeriodViews: matchedPeriodSnap?.views ?? null,
      accountPeriodViewsStatus: periodMetricStatus.views ?? null,
      accountPeriodAccountsEngaged:
        matchedPeriodSnap?.accountsEngaged ?? null,
      accountPeriodAccountsEngagedStatus:
        periodMetricStatus.accountsEngaged ?? null,
      accountPeriodTotalInteractions:
        matchedPeriodSnap?.totalInteractions ?? null,
      accountPeriodTotalInteractionsStatus:
        periodMetricStatus.totalInteractions ?? null,
      accountPeriodProfileLinksTaps:
        matchedPeriodSnap?.profileLinksTaps ?? null,
      accountPeriodProfileLinksTapsStatus:
        periodMetricStatus.profileLinksTaps ?? null,
      accountPeriodRangeDays: matchedPeriodSnap?.rangeDays ?? null,
      accountPeriodCapturedAt: matchedPeriodSnap
        ? matchedPeriodSnap.capturedAt.toISOString()
        : null,
      accountPeriodDateKeyStart:
        matchedPeriodSnap?.periodDateKeyStart ?? null,
      accountPeriodDateKeyEnd:
        matchedPeriodSnap?.periodDateKeyEnd ?? null,
      accountAvgDailyReach: accountReachAvg.average,
      accountDailyReachSampleCount: accountReachAvg.sampleCount,
      accountHasDailyViews,
      latestFollowerCount,
      totalPostInteractions:
        nonNullInteractions.length > 0
          ? nonNullInteractions.reduce((acc, n) => acc + n, 0)
          : null,
      medianEngagementRateByReach: erMedian.median,
      medianErSampleCount: erMedian.sampleCount,
      avgViewsPerReel: reelAvg.average,
      avgViewsPerReelSampleCount: reelAvg.sampleCount,
      publishedPostsCount: filteredRows.length,
      linkedPostsCount: filteredRows.filter((r) => Boolean(r.masterContent)).length,
      unlinkedQueueCount: builtRows.filter(
        (r) => !r.masterContent && !r.isStandalone
      ).length,
      standaloneCount: filteredRows.filter((r) => r.isStandalone).length,
      totalAttributedLeads: totalLeadsCount,
    },
    accountTrend,
    rows: filteredRows,
    availablePillars,
    availableFormats,
    pillarRollups: buildBreakdown(filteredRows, (r) => {
      const pillar = r.masterContent?.contentPillar?.trim();
      return pillar
        ? { key: pillar, label: pillar }
        : { key: "unlinked_or_unassigned", label: "Unassigned / Unlinked" };
    }),
    formatBreakdowns: buildBreakdown(filteredRows, (r) => ({
      key: r.mediaProductType ?? r.contentType,
      label: r.mediaProductType ?? r.contentType.toUpperCase(),
    })),
    durationBreakdowns: buildBreakdown(filteredRows, (r) =>
      getDurationBucket(r.masterContent?.targetDurationSec ?? null)
    ),
    sourceKindBreakdowns: buildBreakdown(filteredRows, (r) => {
      if (!r.masterContent) return { key: "unlinked", label: "Unlinked IG Post" };
      return r.masterContent.sourceKind === "recommendation"
        ? { key: "recommendation", label: "From Audience Recommendation" }
        : { key: "manual", label: "Manual Studio Topic" };
    }),
    attributionSummary: {
      postsWithLeadsCount,
      totalLeadsCount,
      leadsByIntent: [...intentCountMap.entries()]
        .map(([intent, count]) => ({ intent, count }))
        .sort((a, b) => b.count - a.count),
      leadsByStatus: [...statusCountMap.entries()]
        .map(([status, count]) => ({ status, count }))
        .sort((a, b) => b.count - a.count),
    },
    accountsHealth,
    latestSyncRuns: latestSyncRunsRaw.map((run) => ({
      id: run.id,
      accountId: run.accountId,
      syncType: run.syncType,
      status: run.status,
      objectsFetched: run.objectsFetched,
      errorMessage: run.errorMessage,
      startedAt: run.startedAt.toISOString(),
      finishedAt: run.finishedAt ? run.finishedAt.toISOString() : null,
    })),
  };
}

export interface ContentPerformanceDetail {
  post: {
    id: string;
    accountId: string;
    accountUsername: string;
    platform: string;
    platformContentId: string;
    contentType: string;
    mediaProductType: string | null;
    title: string | null;
    caption: string | null;
    url: string | null;
    thumbnailUrl: string | null;
    publishedAt: string | null;
    publishedDateKeyIst: string | null;
    isStandalone: boolean;
    lastInsightsSyncAt: string | null;
  };
  latestMetrics: {
    snapshotStatus: string | null;
    capturedAt: string | null;
    errorMessage: string | null;
    metricStatus: Partial<Record<string, MetricStatusCode>>;
    views: number | null;
    reach: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    saves: number | null;
    totalInteractions: number | null;
    totalInteractionsSource: MetricSourceKind | null;
    avgWatchTimeMs: number | null;
    totalWatchTimeMs: number | null;
    profileVisits: number | null;
    followsGained: number | null;
    engagementRateByReach: number | null;
    saveRateByReach: number | null;
    shareRateByReach: number | null;
    commentRateByReach: number | null;
    baselineMedianViews: number | null;
    baselineDeltaPct: number | null;
    baselineSampleCount: number;
    performanceTier: PerformanceTier;
  };
  snapshotTimeline: Array<{
    id: string;
    capturedAt: string;
    snapshotDateKey: string;
    status: string;
    views: number | null;
    reach: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    saves: number | null;
    totalInteractions: number | null;
    engagementRateByReach: number | null;
    avgWatchTimeMs: number | null;
    totalWatchTimeMs: number | null;
  }>;
  linkedMasterContent: {
    id: string;
    title: string;
    topic: string | null;
    contentPillar: string | null;
    format: string;
    status: string;
    reviewStatus: string;
    sourceKind: string;
    plannedFor: string | null;
    plannedTimezone: string | null;
    hook: string | null;
    primaryCta: string | null;
    caption: string | null;
    sections: ScriptSection[];
    sourceContext: SourceRecommendationContext | null;
  } | null;
  topComments: Array<{
    interactionId: string;
    authorUsername: string | null;
    text: string;
    likeCount: number;
    publishedAt: string | null;
    primaryCategory: string;
    sentiment: string | null;
    businessSignal: boolean;
  }>;
  attributedLeads: Array<{
    id: string;
    authorUsername: string | null;
    authorDisplayName: string | null;
    intent: string | null;
    stage: string;
    status: string;
    score: number;
    scoreFactors: string[];
    createdAt: string;
  }>;
}

export async function getContentPerformanceDetail(
  contentId: string,
  scopedAccountIds: readonly string[],
  now: Date = new Date()
): Promise<ContentPerformanceDetail | null> {
  void now;
  const content = await db.content.findUnique({
    where: { id: contentId },
    include: {
      account: { select: { id: true, username: true } },
      masterContent: true,
      snapshots: {
        orderBy: { capturedAt: "asc" },
      },
      interactions: {
        where: { analysis: { isNot: null } },
        orderBy: [{ likeCount: "desc" }, { publishedAt: "desc" }],
        take: 20,
        include: {
          analysis: {
            select: {
              primaryCategory: true,
              sentiment: true,
              businessSignal: true,
            },
          },
        },
      },
      leads: {
        orderBy: [{ score: "desc" }, { createdAt: "desc" }],
        include: {
          audienceMember: {
            select: { username: true, displayName: true },
          },
        },
      },
    },
  });

  if (!content || !scopedAccountIds.includes(content.accountId)) {
    return null;
  }

  // Same canonical-format leave-one-out median baseline across this account/platform
  const targetCanonicalFormat = normalizeCanonicalFormat(
    content.mediaProductType,
    content.contentType
  );
  const peerContents = await db.content.findMany({
    where: {
      accountId: content.accountId,
      platform: content.platform,
    },
    select: {
      id: true,
      contentType: true,
      mediaProductType: true,
      snapshots: {
        orderBy: { capturedAt: "desc" },
        take: 3,
        select: { views: true },
      },
    },
  });
  const peerViews = peerContents
    .filter(
      (p) =>
        p.id !== content.id &&
        normalizeCanonicalFormat(p.mediaProductType, p.contentType) ===
          targetCanonicalFormat
    )
    .map((p) => p.snapshots.find((s) => s.views !== null)?.views ?? null);
  const baseline = computeMedianBaseline(peerViews, 3);

  const timelineDesc = [...content.snapshots].reverse();
  const latestSnap = timelineDesc[0] ?? null;
  const numericSnap =
    timelineDesc.find(
      (s) =>
        s.views !== null ||
        s.reach !== null ||
        s.likes !== null ||
        s.comments !== null ||
        s.saves !== null ||
        s.shares !== null
    ) ?? latestSnap;

  const interactionsInfo = getTotalInteractionsDetails(numericSnap);
  const er = computeEngagementRateByReach(numericSnap);
  const deltaPct = computeBaselineDeltaPct(numericSnap?.views, baseline.median);

  const master = content.masterContent;
  const masterExtracted = master ? extractMasterHookAndAssets(master) : null;

  return {
    post: {
      id: content.id,
      accountId: content.accountId,
      accountUsername: content.account.username,
      platform: content.platform,
      platformContentId: content.platformContentId,
      contentType: content.contentType,
      mediaProductType: content.mediaProductType,
      title: content.title,
      caption: content.caption,
      url: content.url,
      thumbnailUrl: content.thumbnailUrl,
      publishedAt: content.publishedAt
        ? content.publishedAt.toISOString()
        : null,
      publishedDateKeyIst: content.publishedAt
        ? toZonedDateKey(content.publishedAt, "Asia/Kolkata")
        : null,
      isStandalone: content.isStandalone,
      lastInsightsSyncAt: content.lastInsightsSyncAt
        ? content.lastInsightsSyncAt.toISOString()
        : null,
    },
    latestMetrics: {
      snapshotStatus: latestSnap?.status ?? null,
      capturedAt: latestSnap?.capturedAt
        ? latestSnap.capturedAt.toISOString()
        : null,
      errorMessage: latestSnap?.errorMessage ?? null,
      metricStatus: parseMetricStatusJson(latestSnap?.metricStatusJson),
      views: numericSnap?.views ?? null,
      reach: numericSnap?.reach ?? null,
      likes: numericSnap?.likes ?? null,
      comments: numericSnap?.comments ?? null,
      shares: numericSnap?.shares ?? null,
      saves: numericSnap?.saves ?? null,
      totalInteractions: interactionsInfo.value,
      totalInteractionsSource: interactionsInfo.source,
      avgWatchTimeMs: numericSnap?.avgWatchTimeMs ?? null,
      totalWatchTimeMs: numericSnap?.totalWatchTimeMs ?? null,
      profileVisits: numericSnap?.profileVisits ?? null,
      followsGained: numericSnap?.followsGained ?? null,
      engagementRateByReach: er,
      saveRateByReach: computeSaveRateByReach(numericSnap),
      shareRateByReach: computeShareRateByReach(numericSnap),
      commentRateByReach: computeCommentRateByReach(numericSnap),
      baselineMedianViews: baseline.median,
      baselineDeltaPct: deltaPct,
      baselineSampleCount: baseline.sampleCount,
      performanceTier: classifyPerformanceTier(deltaPct),
    },
    snapshotTimeline: content.snapshots.map((s) => ({
      id: s.id,
      capturedAt: s.capturedAt.toISOString(),
      snapshotDateKey: s.snapshotDateKey,
      status: s.status,
      views: s.views,
      reach: s.reach,
      likes: s.likes,
      comments: s.comments,
      shares: s.shares,
      saves: s.saves,
      totalInteractions: getTotalInteractionsDetails(s).value,
      engagementRateByReach: computeEngagementRateByReach(s),
      avgWatchTimeMs: s.avgWatchTimeMs,
      totalWatchTimeMs: s.totalWatchTimeMs,
    })),
    linkedMasterContent: master
      ? {
          id: master.id,
          title: master.title,
          topic: master.topic,
          contentPillar: master.contentPillar,
          format: master.format,
          status: master.status,
          reviewStatus: master.reviewStatus,
          sourceKind: master.sourceKind,
          plannedFor: master.plannedFor ? master.plannedFor.toISOString() : null,
          plannedTimezone: master.plannedTimezone,
          hook: masterExtracted?.hookPreview ?? null,
          primaryCta: masterExtracted?.primaryCta ?? null,
          caption: masterExtracted?.assets?.caption ?? null,
          sections: masterExtracted?.scriptPkg?.sections ?? [],
          sourceContext: masterExtracted?.sourceContext ?? null,
        }
      : null,
    topComments: content.interactions
      .filter((i) => Boolean(i.analysis))
      .map((i) => ({
        interactionId: i.id,
        authorUsername: i.authorUsername,
        text: i.text,
        likeCount: i.likeCount,
        publishedAt: i.publishedAt ? i.publishedAt.toISOString() : null,
        primaryCategory: i.analysis!.primaryCategory,
        sentiment: i.analysis!.sentiment,
        businessSignal: i.analysis!.businessSignal,
      })),
    attributedLeads: content.leads.map((l) => {
      let factors: string[] = [];
      if (l.scoreFactors) {
        try {
          const parsed = JSON.parse(l.scoreFactors) as unknown;
          if (Array.isArray(parsed)) {
            factors = parsed.filter((f): f is string => typeof f === "string");
          }
        } catch {
          factors = [];
        }
      }
      return {
        id: l.id,
        authorUsername: l.audienceMember?.username ?? null,
        authorDisplayName: l.audienceMember?.displayName ?? null,
        intent: l.intent,
        stage: l.stage,
        status: l.status,
        score: l.score,
        scoreFactors: factors,
        createdAt: l.createdAt.toISOString(),
      };
    }),
  };
}

export interface LinkedMasterPostSummary {
  contentId: string;
  platform: string;
  contentType: string;
  mediaProductType: string | null;
  url: string | null;
  caption: string | null;
  publishedAt: string | null;
  lastInsightsSyncAt: string | null;
  views: number | null;
  reach: number | null;
  saves: number | null;
  shares: number | null;
  likes: number | null;
  comments: number | null;
  engagementRateByReach: number | null;
  saveRateByReach: number | null;
  shareRateByReach: number | null;
  snapshotStatus: string | null;
  baselineMedianViews: number | null;
  leadCount: number;
}

export async function getLinkedPostsForMasterContent(
  masterContentId: string,
  scopedAccountIds: readonly string[]
): Promise<LinkedMasterPostSummary[]> {
  if (scopedAccountIds.length === 0) return [];
  const master = await db.masterContent.findUnique({
    where: { id: masterContentId },
    select: { id: true, accountId: true },
  });
  if (!master || !scopedAccountIds.includes(master.accountId)) {
    return [];
  }

  const posts = await db.content.findMany({
    where: {
      masterContentId: master.id,
      accountId: master.accountId,
      platform: "instagram",
    },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    include: {
      snapshots: {
        orderBy: { capturedAt: "desc" },
        take: 3,
      },
      _count: {
        select: { leads: true },
      },
    },
  });

  const peerContents =
    posts.length > 0
      ? await db.content.findMany({
          where: {
            accountId: master.accountId,
            platform: "instagram",
          },
          select: {
            id: true,
            contentType: true,
            mediaProductType: true,
            snapshots: {
              orderBy: { capturedAt: "desc" },
              take: 3,
              select: { views: true },
            },
          },
        })
      : [];

  return posts.map((post) => {
    const latestSnap = post.snapshots[0] ?? null;
    const snap =
      post.snapshots.find((s) => s.views !== null || s.reach !== null) ??
      latestSnap;
    const targetFormat = normalizeCanonicalFormat(
      post.mediaProductType,
      post.contentType
    );
    const leaveOneOutPeerViews = peerContents
      .filter(
        (peer) =>
          peer.id !== post.id &&
          normalizeCanonicalFormat(peer.mediaProductType, peer.contentType) ===
            targetFormat
      )
      .map((peer) => peer.snapshots.find((s) => s.views !== null)?.views ?? null);
    const baseline = computeMedianBaseline(leaveOneOutPeerViews, 3);

    return {
      contentId: post.id,
      platform: post.platform,
      contentType: post.contentType,
      mediaProductType: post.mediaProductType,
      url: post.url,
      caption: post.caption,
      publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
      lastInsightsSyncAt: post.lastInsightsSyncAt
        ? post.lastInsightsSyncAt.toISOString()
        : null,
      views: snap?.views ?? null,
      reach: snap?.reach ?? null,
      saves: snap?.saves ?? null,
      shares: snap?.shares ?? null,
      likes: snap?.likes ?? null,
      comments: snap?.comments ?? null,
      engagementRateByReach: computeEngagementRateByReach(snap),
      saveRateByReach: computeSaveRateByReach(snap),
      shareRateByReach: computeShareRateByReach(snap),
      snapshotStatus: latestSnap?.status ?? null,
      baselineMedianViews: baseline.median,
      leadCount: post._count.leads,
    };
  });
}
