// Pure, client-safe Phase 6 performance metric definitions & calculators.
// Never import `@/lib/db`, `@/lib/env`, `@prisma/client`, or Node-only modules here.

export type AnalyticsMetricKey =
  | "views"
  | "reach"
  | "likes"
  | "comments"
  | "shares"
  | "saves"
  | "totalInteractions"
  | "avgWatchTimeMs"
  | "totalWatchTimeMs"
  | "profileVisits"
  | "followsGained"
  | "accountsEngaged"
  | "profileViews"
  | "profileLinksTaps"
  | "follows"
  | "unfollows"
  | "followerCountTotal"
  | "engagementRateByReach"
  | "saveRateByReach"
  | "shareRateByReach"
  | "commentRateByReach"
  | "avgViewsPerReel"
  | "baselineDeltaPct";

export type MetricStatusCode =
  | "ok"
  | "null_pending"
  | "unsupported"
  | "permission_denied"
  | "threshold_unmet"
  | "retention_expired"
  | "error";

export type MetricSourceKind = "official" | "calculated";

export interface AnalyticsMetricDefinition {
  key: AnalyticsMetricKey;
  label: string;
  sourceKind: MetricSourceKind;
  formula: string;
  denominator: string | null;
  sourceFields: string[];
  crossFormatComparable: boolean;
  notes: string;
}

export const ANALYTICS_METRIC_DEFINITIONS: Record<
  AnalyticsMetricKey,
  AnalyticsMetricDefinition
> = {
  views: {
    key: "views",
    label: "Views",
    sourceKind: "official",
    formula: "Official Instagram views (plays/displays including repeats)",
    denominator: null,
    sourceFields: ["AnalyticsSnapshot.views", "AccountAnalyticsSnapshot.views"],
    crossFormatComparable: true,
    notes: "Meta v22.0+ unified replacement for deprecated impressions and plays.",
  },
  reach: {
    key: "reach",
    label: "Reach",
    sourceKind: "official",
    formula: "Unique accounts that viewed content at least once",
    denominator: null,
    sourceFields: ["AnalyticsSnapshot.reach", "AccountAnalyticsSnapshot.reach"],
    crossFormatComparable: true,
    notes: "Post reach totals cannot be summed into unique account reach because viewers overlap.",
  },
  likes: {
    key: "likes",
    label: "Likes",
    sourceKind: "official",
    formula: "Organic likes minus unlikes",
    denominator: null,
    sourceFields: ["AnalyticsSnapshot.likes"],
    crossFormatComparable: true,
    notes: "Official media insight.",
  },
  comments: {
    key: "comments",
    label: "Comments",
    sourceKind: "official",
    formula: "Organic comments minus deletions",
    denominator: null,
    sourceFields: ["AnalyticsSnapshot.comments"],
    crossFormatComparable: true,
    notes: "Official media insight.",
  },
  shares: {
    key: "shares",
    label: "Shares",
    sourceKind: "official",
    formula: "Organic shares count",
    denominator: null,
    sourceFields: ["AnalyticsSnapshot.shares"],
    crossFormatComparable: true,
    notes: "Official media insight.",
  },
  saves: {
    key: "saves",
    label: "Saves",
    sourceKind: "official",
    formula: "Unique saves/bookmarks (IG API `saved`)",
    denominator: null,
    sourceFields: ["AnalyticsSnapshot.saves"],
    crossFormatComparable: true,
    notes: "High-intent signal for educational/workflow posts.",
  },
  totalInteractions: {
    key: "totalInteractions",
    label: "Total Interactions",
    sourceKind: "official",
    formula: "totalInteractions ?? (likes + comments + shares + saves)",
    denominator: null,
    sourceFields: [
      "AnalyticsSnapshot.totalInteractions",
      "AnalyticsSnapshot.likes",
      "AnalyticsSnapshot.comments",
      "AnalyticsSnapshot.shares",
      "AnalyticsSnapshot.saves",
    ],
    crossFormatComparable: true,
    notes: "Uses Meta official total_interactions when returned; falls back to explicit component sum only when components exist.",
  },
  avgWatchTimeMs: {
    key: "avgWatchTimeMs",
    label: "Avg Watch Time",
    sourceKind: "official",
    formula: "ig_reels_avg_watch_time (ms)",
    denominator: "Reels plays",
    sourceFields: ["AnalyticsSnapshot.avgWatchTimeMs"],
    crossFormatComparable: false,
    notes: "Reels only; marked unsupported on Feed images and Carousels.",
  },
  totalWatchTimeMs: {
    key: "totalWatchTimeMs",
    label: "Total Watch Time",
    sourceKind: "official",
    formula: "ig_reels_video_view_total_time (ms)",
    denominator: null,
    sourceFields: ["AnalyticsSnapshot.totalWatchTimeMs"],
    crossFormatComparable: false,
    notes: "Reels only; cumulative watch time across plays.",
  },
  profileVisits: {
    key: "profileVisits",
    label: "Profile Visits",
    sourceKind: "official",
    formula: "Profile visits attributed to a post",
    denominator: null,
    sourceFields: ["AnalyticsSnapshot.profileVisits"],
    crossFormatComparable: false,
    notes: "Optional/version-dependent media insight.",
  },
  followsGained: {
    key: "followsGained",
    label: "Follows Gained",
    sourceKind: "official",
    formula: "Follows attributed to a post",
    denominator: null,
    sourceFields: ["AnalyticsSnapshot.followsGained"],
    crossFormatComparable: false,
    notes: "Optional/version-dependent media insight.",
  },
  accountsEngaged: {
    key: "accountsEngaged",
    label: "Accounts Engaged",
    sourceKind: "official",
    formula: "Unique accounts interacting across account content",
    denominator: null,
    sourceFields: ["AccountAnalyticsSnapshot.accountsEngaged"],
    crossFormatComparable: true,
    notes: "Account-level daily metric (90-day Meta retention).",
  },
  profileViews: {
    key: "profileViews",
    label: "Profile Views",
    sourceKind: "official",
    formula: "Times the account profile screen was viewed",
    denominator: null,
    sourceFields: ["AccountAnalyticsSnapshot.profileViews"],
    crossFormatComparable: true,
    notes: "Optional account-level metric; tolerated as unsupported if deprecated on endpoint.",
  },
  profileLinksTaps: {
    key: "profileLinksTaps",
    label: "Profile Link Taps",
    sourceKind: "official",
    formula: "Taps on contact/profile action buttons",
    denominator: null,
    sourceFields: ["AccountAnalyticsSnapshot.profileLinksTaps"],
    crossFormatComparable: true,
    notes: "Account-level daily metric.",
  },
  follows: {
    key: "follows",
    label: "Follows",
    sourceKind: "official",
    formula: "Follower gains over daily window",
    denominator: null,
    sourceFields: ["AccountAnalyticsSnapshot.follows"],
    crossFormatComparable: true,
    notes: "Requires >= 100 followers on Meta Insights.",
  },
  unfollows: {
    key: "unfollows",
    label: "Unfollows",
    sourceKind: "official",
    formula: "Unfollows over daily window",
    denominator: null,
    sourceFields: ["AccountAnalyticsSnapshot.unfollows"],
    crossFormatComparable: true,
    notes: "Requires >= 100 followers on Meta Insights.",
  },
  followerCountTotal: {
    key: "followerCountTotal",
    label: "Followers",
    sourceKind: "official",
    formula: "Profile followers_count snapshot",
    denominator: null,
    sourceFields: ["AccountAnalyticsSnapshot.followerCountTotal"],
    crossFormatComparable: true,
    notes: "Captured from profile endpoint when supported.",
  },
  engagementRateByReach: {
    key: "engagementRateByReach",
    label: "Engagement Rate by Reach",
    sourceKind: "calculated",
    formula: "(totalInteractions / reach) * 100",
    denominator: "reach",
    sourceFields: [
      "AnalyticsSnapshot.totalInteractions",
      "AnalyticsSnapshot.likes",
      "AnalyticsSnapshot.comments",
      "AnalyticsSnapshot.shares",
      "AnalyticsSnapshot.saves",
      "AnalyticsSnapshot.reach",
    ],
    crossFormatComparable: true,
    notes: "Returns null when interactions or reach are null or reach <= 0.",
  },
  saveRateByReach: {
    key: "saveRateByReach",
    label: "Save Rate by Reach",
    sourceKind: "calculated",
    formula: "(saves / reach) * 100",
    denominator: "reach",
    sourceFields: ["AnalyticsSnapshot.saves", "AnalyticsSnapshot.reach"],
    crossFormatComparable: true,
    notes: "Returns null when saves or reach are null or reach <= 0.",
  },
  shareRateByReach: {
    key: "shareRateByReach",
    label: "Share Rate by Reach",
    sourceKind: "calculated",
    formula: "(shares / reach) * 100",
    denominator: "reach",
    sourceFields: ["AnalyticsSnapshot.shares", "AnalyticsSnapshot.reach"],
    crossFormatComparable: true,
    notes: "Returns null when shares or reach are null or reach <= 0.",
  },
  commentRateByReach: {
    key: "commentRateByReach",
    label: "Comment Rate by Reach",
    sourceKind: "calculated",
    formula: "(comments / reach) * 100",
    denominator: "reach",
    sourceFields: ["AnalyticsSnapshot.comments", "AnalyticsSnapshot.reach"],
    crossFormatComparable: true,
    notes: "Returns null when comments or reach are null or reach <= 0.",
  },
  avgViewsPerReel: {
    key: "avgViewsPerReel",
    label: "Avg Views / Reel",
    sourceKind: "calculated",
    formula: "sum(reel.views) / count(reels with non-null views)",
    denominator: "Reels with non-null views",
    sourceFields: ["AnalyticsSnapshot.views", "Content.contentType"],
    crossFormatComparable: false,
    notes: "Reels only; excludes pending/null reels from denominator.",
  },
  baselineDeltaPct: {
    key: "baselineDeltaPct",
    label: "Baseline Delta (%)",
    sourceKind: "calculated",
    formula: "((postMetric - creatorMedianBaseline) / creatorMedianBaseline) * 100",
    denominator: "Same-format account median (>= 5 non-null posts)",
    sourceFields: ["AnalyticsSnapshot.views", "AnalyticsSnapshot.reach"],
    crossFormatComparable: false,
    notes: "Returns null when sampleCount < 5 or median <= 0.",
  },
};

export interface InteractionSnapshotLike {
  totalInteractions?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  saves?: number | null;
  reach?: number | null;
}

export function getTotalInteractionsDetails(
  snapshot: InteractionSnapshotLike | null | undefined
): { value: number | null; source: MetricSourceKind | null } {
  if (!snapshot) {
    return { value: null, source: null };
  }
  if (
    snapshot.totalInteractions !== null &&
    snapshot.totalInteractions !== undefined &&
    Number.isFinite(snapshot.totalInteractions)
  ) {
    return { value: snapshot.totalInteractions, source: "official" };
  }

  const parts = [
    snapshot.likes,
    snapshot.comments,
    snapshot.shares,
    snapshot.saves,
  ].filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));

  if (parts.length === 0) {
    return { value: null, source: null };
  }

  return {
    value: parts.reduce((acc, n) => acc + n, 0),
    source: "calculated",
  };
}

/**
 * Computes total interactions from official `totalInteractions` when available,
 * otherwise summing present component counts (`likes`, `comments`, `shares`, `saves`).
 * Returns `null` when no interaction fields are present (never coerces missing to 0).
 */
export function computeTotalInteractions(
  snapshot: InteractionSnapshotLike | null | undefined
): number | null {
  return getTotalInteractionsDetails(snapshot).value;
}

/**
 * Computes a percentage rate `(numerator / reach) * 100`.
 * Returns `null` when numerator or reach is missing, non-finite, or `reach <= 0`.
 */
export function computeRateByReach(
  numerator: number | null | undefined,
  reach: number | null | undefined
): number | null {
  if (
    numerator === null ||
    numerator === undefined ||
    !Number.isFinite(numerator) ||
    reach === null ||
    reach === undefined ||
    !Number.isFinite(reach) ||
    reach <= 0
  ) {
    return null;
  }
  return (numerator / reach) * 100;
}

export function computeEngagementRateByReach(
  snapshot: InteractionSnapshotLike | null | undefined
): number | null {
  if (!snapshot) return null;
  const total = computeTotalInteractions(snapshot);
  return computeRateByReach(total, snapshot.reach);
}

export function computeSaveRateByReach(
  snapshot: InteractionSnapshotLike | null | undefined
): number | null {
  if (!snapshot) return null;
  return computeRateByReach(snapshot.saves, snapshot.reach);
}

export function computeShareRateByReach(
  snapshot: InteractionSnapshotLike | null | undefined
): number | null {
  if (!snapshot) return null;
  return computeRateByReach(snapshot.shares, snapshot.reach);
}

export function computeCommentRateByReach(
  snapshot: InteractionSnapshotLike | null | undefined
): number | null {
  if (!snapshot) return null;
  return computeRateByReach(snapshot.comments, snapshot.reach);
}

export function computeMedianBaseline(
  values: ReadonlyArray<number | null | undefined>,
  minSample = 5
): { median: number | null; sampleCount: number } {
  const valid = values
    .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v))
    .sort((a, b) => a - b);

  const sampleCount = valid.length;
  if (sampleCount === 0 || sampleCount < minSample) {
    return { median: null, sampleCount };
  }

  const mid = Math.floor(sampleCount / 2);
  const median =
    sampleCount % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;

  return { median, sampleCount };
}

export function computeBaselineDeltaPct(
  value: number | null | undefined,
  baseline: number | null | undefined
): number | null {
  if (
    value === null ||
    value === undefined ||
    !Number.isFinite(value) ||
    baseline === null ||
    baseline === undefined ||
    !Number.isFinite(baseline) ||
    baseline <= 0
  ) {
    return null;
  }
  return ((value - baseline) / baseline) * 100;
}

export function computeAverage(
  values: ReadonlyArray<number | null | undefined>
): { average: number | null; sampleCount: number } {
  const valid = values.filter(
    (v): v is number => v !== null && v !== undefined && Number.isFinite(v)
  );
  if (valid.length === 0) {
    return { average: null, sampleCount: 0 };
  }
  const sum = valid.reduce((acc, n) => acc + n, 0);
  return { average: sum / valid.length, sampleCount: valid.length };
}

export type PerformanceTier =
  | "outperforming"
  | "baseline"
  | "underperforming"
  | "insufficient_baseline";

export function classifyPerformanceTier(
  deltaPct: number | null | undefined
): PerformanceTier {
  if (deltaPct === null || deltaPct === undefined || !Number.isFinite(deltaPct)) {
    return "insufficient_baseline";
  }
  if (deltaPct >= 20) return "outperforming";
  if (deltaPct <= -20) return "underperforming";
  return "baseline";
}

export function parseMetricStatusJson(
  raw: string | null | undefined
): Partial<Record<string, MetricStatusCode>> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Partial<Record<string, MetricStatusCode>> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") {
        result[k] = v as MetricStatusCode;
      }
    }
    return result;
  } catch {
    return {};
  }
}
