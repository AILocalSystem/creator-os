"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Film,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  refreshAccountInsightsAction,
  refreshContentInsightsAction,
  refreshEligibleMediaInsightsAction,
} from "@/app/analytics/actions";
import {
  BaselineDeltaBadge,
  formatContentFormatLabel,
  formatIstShortDate,
  formatIstTimestamp,
  formatNullableInteger,
  formatNullablePercent,
  resolveMissingMetricLabel,
} from "@/components/analytics/analytics-badges";
import { AttributionInsightsPanel } from "@/components/analytics/attribution-insights-panel";
import {
  PerformanceIntelligencePanel,
  type PerformanceIntelligenceFilterState,
} from "@/components/analytics/performance-intelligence-panel";
import { PerformanceTrendChart } from "@/components/analytics/performance-trend-chart";
import { ReadinessClassificationPanel } from "@/components/analytics/readiness-classification-panel";
import { ReconcileContentDialog } from "@/components/analytics/reconcile-content-dialog";
import { ReconcileQueuePanel } from "@/components/analytics/reconcile-queue-panel";
import type {
  AnalyticsDateRange,
  AnalyticsLinkFilter,
  AnalyticsTierFilter,
  AnalyticsWorkspaceData,
  ContentPerformanceRow,
} from "@/lib/analytics/queries";
import type { InsightsSyncOutcome } from "@/lib/analytics/sync-insights";
import type { PerformanceIntelligenceData } from "@/lib/intelligence/performance-intelligence";
import type { ContentPatternDiscoveryResult } from "@/lib/intelligence/pattern-discovery";
import type { Phase7ReadinessWorkspaceData } from "@/lib/intelligence/readiness";

export type AnalyticsTabKey =
  | "overview"
  | "content"
  | "attribution"
  | "reconcile"
  | "readiness"
  | "intelligence";
type ContentSortKey = "newest" | "views" | "reach" | "saves" | "er" | "leads";

export interface AnalyticsAccountOption {
  id: string;
  username: string;
  platform: string;
  isDemo: boolean;
  hasInsightsPermission: boolean;
  canSyncInsights: boolean;
  status: string;
}

export interface AnalyticsFilterState {
  tab: AnalyticsTabKey;
  range: AnalyticsDateRange;
  format: string;
  pillar: string;
  linkStatus: AnalyticsLinkFilter;
  performanceTier: AnalyticsTierFilter;
  accountId: string;
}

const RANGE_LABELS: Record<AnalyticsDateRange, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  all: "All time",
};

const LINK_FILTER_LABELS: Record<AnalyticsLinkFilter, string> = {
  all: "All link states",
  linked: "Linked to Studio",
  unlinked: "Unlinked",
  standalone: "Spontaneous Post",
};

const TIER_FILTER_LABELS: Record<AnalyticsTierFilter, string> = {
  all: "All tiers",
  outperforming: "Outperforming (>= +20%)",
  baseline: "Baseline (-20% to +20%)",
  underperforming: "Underperforming (<= -20%)",
};

const SORT_LABELS: Record<ContentSortKey, string> = {
  newest: "Newest published",
  views: "Highest views",
  reach: "Highest reach",
  saves: "Most saves",
  er: "Highest engagement rate",
  leads: "Most enquiries",
};

function renderFormatIcon(mediaProductType: string | null, contentType: string) {
  const key = (mediaProductType ?? contentType).toUpperCase();
  if (key === "REELS" || key === "REEL") {
    return <Film className="size-4 text-muted-foreground" />;
  }
  if (key === "CAROUSEL_ALBUM" || key === "CAROUSEL") {
    return <Layers className="size-4 text-muted-foreground" />;
  }
  return <ImageIcon className="size-4 text-muted-foreground" />;
}

function renderRefreshOutcomeNotice(outcome: InsightsSyncOutcome) {
  if (outcome.status === "success") {
    const processed = outcome.daysSynced ?? outcome.mediaProcessed ?? 0;
    const created = outcome.snapshotsCreated ?? 0;
    const updated = outcome.snapshotsUpdated ?? 0;
    const unchanged = outcome.snapshotsSkippedUnchanged ?? 0;
    return (
      <div className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
        <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
        <span>
          {outcome.message ??
            `Insights refreshed (${processed} processed, ${created} created, ${updated} updated${unchanged > 0 ? `, ${unchanged} unchanged` : ""}).`}
        </span>
      </div>
    );
  }
  if (
    outcome.status === "permission_missing" ||
    outcome.status === "cooldown_active" ||
    outcome.status === "demo_skipped" ||
    outcome.status === "rate_limited"
  ) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-400/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
        <AlertTriangle className="size-4 shrink-0 mt-0.5" />
        <span>{outcome.message}</span>
      </div>
    );
  }
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/5 px-3 py-2 text-xs text-destructive"
    >
      <AlertTriangle className="size-4 shrink-0 mt-0.5" />
      <span>{outcome.message}</span>
    </div>
  );
}

export function AnalyticsWorkspace({
  data,
  readiness,
  intelligenceData,
  patternDiscovery,
  accounts,
  filters,
  intelligenceFilters,
}: {
  data: AnalyticsWorkspaceData;
  readiness: Phase7ReadinessWorkspaceData;
  intelligenceData: PerformanceIntelligenceData;
  patternDiscovery: ContentPatternDiscoveryResult;
  accounts: AnalyticsAccountOption[];
  filters: AnalyticsFilterState;
  intelligenceFilters: PerformanceIntelligenceFilterState;
}) {
  const router = useRouter();
  const pathname = usePathname();

  const [refreshingAction, setRefreshingAction] = useState<string | null>(null);
  const [refreshingPostId, setRefreshingPostId] = useState<string | null>(null);
  const [refreshOutcome, setRefreshOutcome] = useState<InsightsSyncOutcome | null>(
    null
  );
  const [sortBy, setSortBy] = useState<ContentSortKey>("newest");
  const [reconcileContentId, setReconcileContentId] = useState<string | null>(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const igAccounts = useMemo(
    () => accounts.filter((a) => a.platform === "instagram"),
    [accounts]
  );

  const missingInsightsAccount = useMemo(
    () =>
      igAccounts.find(
        (a) => !a.isDemo && a.status !== "disconnected" && !a.hasInsightsPermission
      ) ?? null,
    [igAccounts]
  );

  const targetRefreshAccount = useMemo(() => {
    if (filters.accountId !== "all") {
      return igAccounts.find((a) => a.id === filters.accountId) ?? igAccounts[0] ?? null;
    }
    return igAccounts.find((a) => !a.isDemo) ?? igAccounts[0] ?? null;
  }, [filters.accountId, igAccounts]);

  const isDemoWorkspace =
    igAccounts.length > 0 && igAccounts.every((a) => a.isDemo);

  const latestAccountRun = data.latestSyncRuns.find(
    (r) => r.syncType === "insights_account"
  );
  const latestMediaRun = data.latestSyncRuns.find(
    (r) => r.syncType === "insights_media"
  );
  const latestAnyRun = data.latestSyncRuns[0] ?? null;

  function pushUrlParams(
    nextFilters: AnalyticsFilterState,
    nextIntelFilters: PerformanceIntelligenceFilterState
  ) {
    const params = new URLSearchParams();
    if (nextFilters.tab !== "overview") params.set("tab", nextFilters.tab);
    if (nextFilters.range !== "30d") params.set("range", nextFilters.range);
    if (nextFilters.format && nextFilters.format !== "all") {
      params.set("format", nextFilters.format);
    }
    if (nextFilters.pillar && nextFilters.pillar !== "all") {
      params.set("pillar", nextFilters.pillar);
    }
    if (nextFilters.linkStatus && nextFilters.linkStatus !== "all") {
      params.set("link", nextFilters.linkStatus);
    }
    if (nextFilters.performanceTier && nextFilters.performanceTier !== "all") {
      params.set("tier", nextFilters.performanceTier);
    }
    if (nextFilters.accountId && nextFilters.accountId !== "all") {
      params.set("accountId", nextFilters.accountId);
    }
    if (nextIntelFilters.intelRange && nextIntelFilters.intelRange !== "all") {
      params.set("intelRange", nextIntelFilters.intelRange);
    }
    if (nextIntelFilters.vPillar && nextIntelFilters.vPillar !== "all") {
      params.set("vPillar", nextIntelFilters.vPillar);
    }
    if (nextIntelFilters.vFormat && nextIntelFilters.vFormat !== "all") {
      params.set("vFormat", nextIntelFilters.vFormat);
    }
    if (nextIntelFilters.vLanguage && nextIntelFilters.vLanguage !== "all") {
      params.set("vLanguage", nextIntelFilters.vLanguage);
    }
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  function updateSearchParams(patch: Partial<AnalyticsFilterState>) {
    pushUrlParams({ ...filters, ...patch }, intelligenceFilters);
  }

  function updateIntelligenceSearchParams(
    patch: Partial<PerformanceIntelligenceFilterState>
  ) {
    pushUrlParams(filters, { ...intelligenceFilters, ...patch });
  }

  async function handleRefreshAccount() {
    if (!targetRefreshAccount) return;
    setRefreshingAction("account");
    setRefreshOutcome(null);
    const lookbackDays =
      filters.range === "7d" ? 7 : filters.range === "90d" ? 90 : 30;
    try {
      const res = await refreshAccountInsightsAction({
        accountId: targetRefreshAccount.id,
        lookbackDays,
      });
      setRefreshOutcome(res);
      if (res.status === "success") {
        router.refresh();
      }
    } catch (err) {
      setRefreshOutcome({
        status: "error",
        message:
          err instanceof Error ? err.message : "Failed to refresh account insights.",
      });
    } finally {
      setRefreshingAction(null);
    }
  }

  async function handleRefreshBulkMedia() {
    if (!targetRefreshAccount) return;
    setRefreshingAction("media");
    setRefreshOutcome(null);
    try {
      const res = await refreshEligibleMediaInsightsAction({
        accountId: targetRefreshAccount.id,
        limit: 15,
      });
      setRefreshOutcome(res);
      if (res.status === "success") {
        router.refresh();
      }
    } catch (err) {
      setRefreshOutcome({
        status: "error",
        message:
          err instanceof Error ? err.message : "Failed to refresh recent post insights.",
      });
    } finally {
      setRefreshingAction(null);
    }
  }

  async function handleRefreshSinglePost(contentId: string) {
    setRefreshingPostId(contentId);
    setRefreshOutcome(null);
    try {
      const res = await refreshContentInsightsAction({ contentId });
      setRefreshOutcome(res);
      if (res.status === "success") {
        router.refresh();
      }
    } catch (err) {
      setRefreshOutcome({
        status: "error",
        message:
          err instanceof Error ? err.message : "Failed to refresh post insights.",
      });
    } finally {
      setRefreshingPostId(null);
    }
  }

  const sortedRows = useMemo(() => {
    const copy = [...data.rows];
    copy.sort((a, b) => {
      if (sortBy === "views") return (b.views ?? -1) - (a.views ?? -1);
      if (sortBy === "reach") return (b.reach ?? -1) - (a.reach ?? -1);
      if (sortBy === "saves") return (b.saves ?? -1) - (a.saves ?? -1);
      if (sortBy === "er") {
        return (b.engagementRateByReach ?? -1) - (a.engagementRateByReach ?? -1);
      }
      if (sortBy === "leads") return b.leadCount - a.leadCount;
      const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
      const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
      return bTime - aTime;
    });
    return copy;
  }, [data.rows, sortBy]);

  const activeFilterCount = [
    filters.range !== "30d",
    filters.format !== "all",
    filters.pillar !== "all",
    filters.linkStatus !== "all",
    filters.performanceTier !== "all",
    filters.accountId !== "all",
  ].filter(Boolean).length;
  const hasNonDefaultFilters = activeFilterCount > 0;
  const showGlobalFilterBar =
    filters.tab !== "intelligence" && filters.tab !== "readiness";

  const { kpis } = data;

  return (
    <div className="flex flex-col gap-6">
      {/* Header + Manual Refresh Controls */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                Performance Analytics
              </h1>
              {isDemoWorkspace && (
                <Badge variant="outline">Demo Dataset</Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Official Instagram Insights, Studio script linking, and comment-originated enquiries.
            </p>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-2">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={
                  !targetRefreshAccount ||
                  targetRefreshAccount.isDemo ||
                  !targetRefreshAccount.canSyncInsights ||
                  refreshingAction !== null
                }
                onClick={() => void handleRefreshAccount()}
                className="w-full sm:w-auto"
              >
                {refreshingAction === "account" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <RefreshCw />
                )}
                Refresh Account Insights
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={
                  !targetRefreshAccount ||
                  targetRefreshAccount.isDemo ||
                  !targetRefreshAccount.canSyncInsights ||
                  refreshingAction !== null
                }
                onClick={() => void handleRefreshBulkMedia()}
                className="w-full sm:w-auto"
              >
                {refreshingAction === "media" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <RefreshCw />
                )}
                Refresh Recent Posts
              </Button>
            </div>

            {targetRefreshAccount?.isDemo ? (
              <span className="text-xs text-muted-foreground">
                Demo account (@{targetRefreshAccount.username}): manual Meta Insights sync is disabled. Showing seeded snapshots.
              </span>
            ) : latestAnyRun ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>
                  Last Insights sync ({latestAnyRun.syncType === "insights_account" ? "Account" : "Posts"}):{" "}
                  <span className="font-mono text-foreground">
                    {formatIstTimestamp(latestAnyRun.finishedAt ?? latestAnyRun.startedAt)}
                  </span>
                </span>
                <Badge
                  variant={latestAnyRun.status === "error" ? "destructive" : "secondary"}
                >
                  {latestAnyRun.status}
                </Badge>
                {latestAccountRun && latestMediaRun && (
                  <span className="font-mono text-[11px]">
                    (Acct: {latestAccountRun.objectsFetched}d · Posts: {latestMediaRun.objectsFetched})
                  </span>
                )}
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">
                No Insights sync run recorded yet — click Refresh manually when ready.
              </span>
            )}
          </div>
        </div>

        {/* Permission Gap Banner */}
        {missingInsightsAccount && (
          <div
            role="status"
            className="rounded-lg border border-amber-400/70 bg-amber-50/80 p-3.5 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span>
                Instagram Insights permission required — go to Accounts and reconnect Instagram with Insights enabled to fetch live metrics. Existing sync &amp; Studio features remain active.
              </span>
            </div>
            <Link href="/accounts" className="shrink-0">
              <Button type="button" size="xs" variant="outline">
                Go to Accounts
              </Button>
            </Link>
          </div>
        )}

        {refreshOutcome && renderRefreshOutcomeNotice(refreshOutcome)}

        {/* Filter Bar (hidden on What's Working? and Organize Past Posts which have their own scoped controls) */}
        {showGlobalFilterBar && (
          <div className="rounded-xl border bg-card p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2 md:hidden">
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-expanded={showMobileFilters}
                onClick={() => setShowMobileFilters((prev) => !prev)}
                className="gap-1.5"
              >
                <SlidersHorizontal className="size-3.5" />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <Badge variant="secondary" className="h-4 px-1.5 font-mono text-[10px]">
                    {activeFilterCount}
                  </Badge>
                )}
                {showMobileFilters ? (
                  <ChevronUp className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
              </Button>
              {hasNonDefaultFilters && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    updateSearchParams({
                      range: "30d",
                      format: "all",
                      pillar: "all",
                      linkStatus: "all",
                      performanceTier: "all",
                      accountId: "all",
                    })
                  }
                >
                  Clear filters
                </Button>
              )}
            </div>

            <div
              className={`${
                showMobileFilters ? "grid" : "hidden"
              } grid-cols-2 md:flex md:flex-row md:flex-wrap items-stretch md:items-center gap-2.5`}
            >
              <div className="w-full md:w-auto">
                <Select
                  value={filters.range}
                  onValueChange={(v) => {
                    if (v) updateSearchParams({ range: v as AnalyticsDateRange });
                  }}
                >
                  <SelectTrigger className="w-full md:w-36" size="sm" aria-label="Date range">
                    <SelectValue>
                      {(v: string | null) =>
                        v && v in RANGE_LABELS ? RANGE_LABELS[v as AnalyticsDateRange] : "Range"
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(RANGE_LABELS) as AnalyticsDateRange[]).map((key) => (
                      <SelectItem key={key} value={key}>
                        {RANGE_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="w-full md:w-auto">
                <Select
                  value={filters.format}
                  onValueChange={(v) => {
                    if (v) updateSearchParams({ format: v });
                  }}
                >
                  <SelectTrigger className="w-full md:w-36" size="sm" aria-label="Format filter">
                    <SelectValue>
                      {(v: string | null) =>
                        !v || v === "all" ? "All formats" : formatContentFormatLabel(null, v)
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All formats</SelectItem>
                    {data.availableFormats.map((fmt) => (
                      <SelectItem key={fmt} value={fmt}>
                        {formatContentFormatLabel(null, fmt)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="w-full md:w-auto">
                <Select
                  value={filters.pillar}
                  onValueChange={(v) => {
                    if (v) updateSearchParams({ pillar: v });
                  }}
                >
                  <SelectTrigger className="w-full md:w-44" size="sm" aria-label="Main Topic filter">
                    <SelectValue>
                      {(v: string | null) => (!v || v === "all" ? "All main topics" : v)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All main topics</SelectItem>
                    {data.availablePillars.map((pillar) => (
                      <SelectItem key={pillar} value={pillar}>
                        {pillar}
                      </SelectItem>
                    ))}
                    <SelectItem value="Unassigned">Unassigned</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="w-full md:w-auto">
                <Select
                  value={filters.linkStatus}
                  onValueChange={(v) => {
                    if (v) updateSearchParams({ linkStatus: v as AnalyticsLinkFilter });
                  }}
                >
                  <SelectTrigger className="w-full md:w-44" size="sm" aria-label="Link status filter">
                    <SelectValue>
                      {(v: string | null) =>
                        v && v in LINK_FILTER_LABELS
                          ? LINK_FILTER_LABELS[v as AnalyticsLinkFilter]
                          : "All link states"
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(LINK_FILTER_LABELS) as AnalyticsLinkFilter[]).map((key) => (
                      <SelectItem key={key} value={key}>
                        {LINK_FILTER_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="w-full md:w-auto">
                <Select
                  value={filters.performanceTier}
                  onValueChange={(v) => {
                    if (v) {
                      updateSearchParams({ performanceTier: v as AnalyticsTierFilter });
                    }
                  }}
                >
                  <SelectTrigger className="w-full md:w-44" size="sm" aria-label="Performance tier filter">
                    <SelectValue>
                      {(v: string | null) =>
                        v && v in TIER_FILTER_LABELS
                          ? TIER_FILTER_LABELS[v as AnalyticsTierFilter]
                          : "All tiers"
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(TIER_FILTER_LABELS) as AnalyticsTierFilter[]).map((key) => (
                      <SelectItem key={key} value={key}>
                        {TIER_FILTER_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {accounts.length > 1 && (
                <div className="w-full md:w-auto">
                  <Select
                    value={filters.accountId}
                    onValueChange={(v) => {
                      if (v) updateSearchParams({ accountId: v });
                    }}
                  >
                    <SelectTrigger className="w-full md:w-44" size="sm" aria-label="Account filter">
                      <SelectValue>
                        {(v: string | null) => {
                          if (!v || v === "all") return "All accounts";
                          const found = accounts.find((a) => a.id === v);
                          return found ? `@${found.username}` : v;
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All accounts</SelectItem>
                      {accounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.id}>
                          @{acc.username}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {hasNonDefaultFilters && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    updateSearchParams({
                      range: "30d",
                      format: "all",
                      pillar: "all",
                      linkStatus: "all",
                      performanceTier: "all",
                      accountId: "all",
                    })
                  }
                  className="hidden md:inline-flex"
                >
                  Clear filters
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 6 Sub-Tabs */}
      <Tabs
        value={filters.tab}
        onValueChange={(v) => {
          if (v) updateSearchParams({ tab: v as AnalyticsTabKey });
        }}
      >
        <div className="w-full overflow-x-auto pb-1">
          <TabsList className="w-max min-w-full sm:w-fit">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="intelligence">
              What&apos;s Working?
            </TabsTrigger>
            <TabsTrigger value="content">
              Post Breakdown ({data.rows.length})
            </TabsTrigger>
            <TabsTrigger value="attribution">Topics &amp; Enquiries</TabsTrigger>
            <TabsTrigger value="readiness">
              Organize Past Posts
              {readiness.summary.notYetRefreshedCount > 0 ||
              readiness.summary.coreIncompleteCount > 0 ? (
                <Badge variant="secondary" className="ml-1 px-1.5 font-mono text-[11px]">
                  {readiness.summary.evaluatedTotalCount}/{readiness.summary.totalSyncedPosts}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="reconcile">
              Link Posts to Scripts
              {kpis.unlinkedQueueCount > 0 ? (
                <Badge variant="secondary" className="ml-1 px-1.5 font-mono text-[11px]">
                  {kpis.unlinkedQueueCount}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Tab 1 — Overview */}
        <TabsContent value="overview" className="mt-4 flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Sum of Post Views</CardDescription>
                <CardTitle className="text-3xl font-semibold tabular-nums font-mono">
                  {formatNullableInteger(kpis.totalViews)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Individual media total (includes replays) · Coverage {kpis.viewsCoverage.withData}/
                {kpis.viewsCoverage.total} posts
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1">
                <CardDescription>
                  {kpis.accountPeriodUniqueReach !== null
                    ? `Unique Accounts Reached (${kpis.accountPeriodRangeDays ?? 30}d)`
                    : "Average Daily Reach"}
                </CardDescription>
                <CardTitle className="text-3xl font-semibold tabular-nums font-mono">
                  {kpis.accountPeriodUniqueReach !== null
                    ? formatNullableInteger(kpis.accountPeriodUniqueReach, {
                        context: "account",
                        metricStatus: kpis.accountPeriodUniqueReachStatus ?? undefined,
                      })
                    : formatNullableInteger(kpis.accountAvgDailyReach, {
                        context: "account",
                        fallback: "Not Synced",
                      })}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {kpis.accountPeriodUniqueReach !== null ? (
                  <>
                    Official Account Insights · Avg daily reach:{" "}
                    {formatNullableInteger(kpis.accountAvgDailyReach)} ({kpis.accountDailyReachSampleCount}d) · Post sum:{" "}
                    {formatNullableInteger(kpis.postReachTotal)}
                  </>
                ) : (
                  <>
                    Account daily average ({kpis.accountDailyReachSampleCount}d) · Period unique reach:{" "}
                    {resolveMissingMetricLabel({
                      context: "account",
                      metricStatus: kpis.accountPeriodUniqueReachStatus ?? undefined,
                      fallback: "Not Synced",
                    })}{" "}
                    · Post reach sum: {formatNullableInteger(kpis.postReachTotal)}
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Total Post Interactions</CardDescription>
                <CardTitle className="text-3xl font-semibold tabular-nums font-mono">
                  {formatNullableInteger(kpis.totalPostInteractions)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Likes + comments + shares + saves
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Median Engagement Rate</CardDescription>
                <CardTitle className="text-3xl font-semibold tabular-nums font-mono">
                  {formatNullablePercent(kpis.medianEngagementRateByReach)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Interactions divided by people reached · {kpis.medianErSampleCount}{" "}
                {kpis.medianErSampleCount === 1 ? "post" : "posts"}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Avg Views / Reel</CardDescription>
                <CardTitle className="text-3xl font-semibold tabular-nums font-mono">
                  {formatNullableInteger(kpis.avgViewsPerReel)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Reels only · {kpis.avgViewsPerReelSampleCount} reels with views
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Linked Posts &amp; Comment Enquiries</CardDescription>
                <CardTitle className="text-3xl font-semibold tabular-nums font-mono">
                  {kpis.linkedPostsCount}/{kpis.publishedPostsCount} · {kpis.totalAttributedLeads}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Comment-originated enquiries · {kpis.unlinkedQueueCount} unlinked ·{" "}
                {kpis.standaloneCount} spontaneous
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle>Account-Wide Summary</CardTitle>
                <CardDescription>
                  Account-wide totals kept separate from individual post stats and daily trends.
                </CardDescription>
              </div>
              {kpis.accountPeriodDateKeyStart && kpis.accountPeriodDateKeyEnd ? (
                <Badge variant="outline" className="font-mono text-[11px] w-fit">
                  {kpis.accountPeriodRangeDays}d · {kpis.accountPeriodDateKeyStart} →{" "}
                  {kpis.accountPeriodDateKeyEnd} IST
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground text-[11px] w-fit">
                  No period snapshot for {RANGE_LABELS[filters.range]}
                </Badge>
              )}
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="rounded-lg border bg-muted/20 p-2.5 min-w-0">
                  <div className="text-[11px] text-muted-foreground">Unique Reach</div>
                  <div className="mt-0.5 text-sm sm:text-base font-semibold font-mono tabular-nums break-words">
                    {formatNullableInteger(kpis.accountPeriodUniqueReach, {
                      context: "account",
                      metricStatus: kpis.accountPeriodUniqueReachStatus ?? undefined,
                      fallback: "Not Synced",
                    })}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/20 p-2.5 min-w-0">
                  <div className="text-[11px] text-muted-foreground">Account Views</div>
                  <div className="mt-0.5 text-sm sm:text-base font-semibold font-mono tabular-nums break-words">
                    {formatNullableInteger(kpis.accountPeriodViews, {
                      context: "account",
                      metricStatus: kpis.accountPeriodViewsStatus ?? undefined,
                      fallback: "Not Synced",
                    })}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/20 p-2.5 min-w-0">
                  <div className="text-[11px] text-muted-foreground">Accounts Engaged</div>
                  <div className="mt-0.5 text-sm sm:text-base font-semibold font-mono tabular-nums break-words">
                    {formatNullableInteger(kpis.accountPeriodAccountsEngaged, {
                      context: "account",
                      metricStatus: kpis.accountPeriodAccountsEngagedStatus ?? undefined,
                      fallback: "Not Synced",
                    })}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/20 p-2.5 min-w-0">
                  <div className="text-[11px] text-muted-foreground">Total Interactions</div>
                  <div className="mt-0.5 text-sm sm:text-base font-semibold font-mono tabular-nums break-words">
                    {formatNullableInteger(kpis.accountPeriodTotalInteractions, {
                      context: "account",
                      metricStatus: kpis.accountPeriodTotalInteractionsStatus ?? undefined,
                      fallback: "Not Synced",
                    })}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/20 p-2.5 min-w-0">
                  <div className="text-[11px] text-muted-foreground">Profile Link Taps</div>
                  <div className="mt-0.5 text-sm sm:text-base font-semibold font-mono tabular-nums break-words">
                    {formatNullableInteger(kpis.accountPeriodProfileLinksTaps, {
                      context: "account",
                      metricStatus: kpis.accountPeriodProfileLinksTapsStatus ?? undefined,
                      fallback: "Not Synced",
                    })}
                  </div>
                </div>
                <div className="rounded-lg border bg-muted/20 p-2.5 min-w-0">
                  <div className="text-[11px] text-muted-foreground">Followers</div>
                  <div className="mt-0.5 text-sm sm:text-base font-semibold font-mono tabular-nums break-words">
                    {formatNullableInteger(kpis.latestFollowerCount, {
                      context: "account",
                      fallback: "Not Synced",
                    })}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <PerformanceTrendChart points={data.accountTrend} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Top Pillar Preview */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle>Top Main Topics</CardTitle>
                  <CardDescription>
                    Grouped by linked Studio draft Main Topic.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => updateSearchParams({ tab: "attribution" })}
                >
                  View All
                  <ArrowRight className="size-3" />
                </Button>
              </CardHeader>
              <CardContent>
                {data.pillarRollups.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No post performance rows in this range yet.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {data.pillarRollups.slice(0, 4).map((p) => (
                      <div
                        key={p.key}
                        className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-foreground truncate">
                            {p.label}
                          </div>
                          <div className="text-muted-foreground">
                            {p.postCount} post{p.postCount === 1 ? "" : "s"} ·{" "}
                            {p.leadCount} enquir{p.leadCount === 1 ? "y" : "ies"}
                          </div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <div className="font-medium text-foreground">
                            {formatNullableInteger(p.avgViews)} avg views
                          </div>
                          <div className="text-muted-foreground">
                            {formatNullablePercent(p.medianErByReach)} Engagement Rate
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Unlinked Queue Alert Card */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <BarChart3 className="size-4" />
                    <span>Link Posts to Scripts</span>
                  </CardTitle>
                  <CardDescription>
                    Connect published Instagram posts back to Studio scripts for topic &amp; opening attribution.
                  </CardDescription>
                </div>
                <Badge
                  variant={kpis.unlinkedQueueCount > 0 ? "secondary" : "outline"}
                  className="font-mono"
                >
                  {kpis.unlinkedQueueCount} unlinked
                </Badge>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {kpis.unlinkedQueueCount > 0 ? (
                  <div className="rounded-lg border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    {kpis.unlinkedQueueCount} published post
                    {kpis.unlinkedQueueCount === 1 ? "" : "s"} in this range{" "}
                    {kpis.unlinkedQueueCount === 1 ? "is" : "are"} not yet linked to a Studio Script or marked as a Spontaneous Post.
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                    All posts in this range are linked to scripts or marked as Spontaneous Posts.
                  </div>
                )}
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => updateSearchParams({ tab: "reconcile" })}
                  >
                    <Link2 className="size-3.5" />
                    Link Posts to Scripts
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle>Past Posts &amp; Sync Setup</CardTitle>
                <CardDescription>
                  Posts synced: {readiness.summary.evaluatedTotalCount}/{readiness.summary.totalSyncedPosts} ·{" "}
                  Not synced yet: {readiness.summary.notYetRefreshedCount} ·{" "}
                  Ready for patterns: {readiness.summary.coreCompleteCount}/{readiness.summary.totalSyncedPosts}
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => updateSearchParams({ tab: "readiness" })}
                className="w-full sm:w-auto"
              >
                Organize Past Posts
                <ArrowRight className="size-3.5" />
              </Button>
            </CardHeader>
          </Card>
        </TabsContent>

        {/* Tab 2 — Content Performance */}
        <TabsContent value="content" className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              Showing {sortedRows.length} post{sortedRows.length === 1 ? "" : "s"} · Dates in IST (Asia/Kolkata)
            </div>
            <div className="w-full sm:w-auto">
              <Select
                value={sortBy}
                onValueChange={(v) => {
                  if (v) setSortBy(v as ContentSortKey);
                }}
              >
                <SelectTrigger className="w-full sm:w-48" size="sm" aria-label="Sort posts">
                  <SelectValue>
                    {(v: string | null) =>
                      v && v in SORT_LABELS ? SORT_LABELS[v as ContentSortKey] : "Sort by"
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(SORT_LABELS) as ContentSortKey[]).map((key) => (
                    <SelectItem key={key} value={key}>
                      {SORT_LABELS[key]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {sortedRows.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                No published posts match the selected filters.
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Mobile Cards (< md) */}
              <div className="flex flex-col gap-3 md:hidden">
                {sortedRows.map((row) => (
                  <MobilePostPerformanceCard
                    key={row.id}
                    row={row}
                    isDemo={isDemoWorkspace}
                    isRefreshing={refreshingPostId === row.id}
                    onRefresh={() => void handleRefreshSinglePost(row.id)}
                    onLink={() => setReconcileContentId(row.id)}
                  />
                ))}
              </div>

              {/* Desktop Table (md+) */}
              <div className="hidden md:block rounded-xl border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Post &amp; Studio Link</TableHead>
                      <TableHead>Format / Main Topic</TableHead>
                      <TableHead className="text-right">Views</TableHead>
                      <TableHead className="text-right">Reach</TableHead>
                      <TableHead className="text-right">Likes</TableHead>
                      <TableHead className="text-right">Comments</TableHead>
                      <TableHead className="text-right">Shares</TableHead>
                      <TableHead className="text-right">Saves</TableHead>
                      <TableHead className="text-right">Engagement Rate</TableHead>
                      <TableHead>Baseline Delta</TableHead>
                      <TableHead className="text-right">Enquiries</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sortedRows.map((row) => {
                      const snippet =
                        row.caption?.trim() || row.title?.trim() || "Untitled post";
                      const isRowRefreshing = refreshingPostId === row.id;

                      return (
                        <TableRow key={row.id}>
                          <TableCell className="whitespace-normal max-w-xs">
                            <div className="flex items-start gap-2.5">
                              <div className="size-9 rounded-md border bg-muted/40 shrink-0 flex items-center justify-center overflow-hidden">
                                {renderFormatIcon(row.mediaProductType, row.contentType)}
                              </div>
                              <div className="flex flex-col gap-1 min-w-0">
                                <div className="text-xs font-mono text-muted-foreground">
                                  {formatIstShortDate(row.publishedAt)} · @{row.accountUsername}
                                </div>
                                <p className="text-xs font-medium text-foreground line-clamp-2 break-words">
                                  {snippet}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {row.masterContent ? (
                                    <Link
                                      href={`/studio/${row.masterContent.id}`}
                                      className="inline-flex"
                                    >
                                      <Badge variant="secondary" className="max-w-44 truncate">
                                        {row.masterContent.title}
                                      </Badge>
                                    </Link>
                                  ) : row.isStandalone ? (
                                    <Badge variant="outline">Spontaneous Post</Badge>
                                  ) : (
                                    <>
                                      <Badge variant="outline" className="text-muted-foreground">
                                        Unlinked
                                      </Badge>
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="outline"
                                        onClick={() => setReconcileContentId(row.id)}
                                      >
                                        Link
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="whitespace-normal">
                            <div className="flex flex-col gap-1">
                              <Badge variant="outline" className="w-fit">
                                {formatContentFormatLabel(
                                  row.mediaProductType,
                                  row.contentType
                                )}
                              </Badge>
                              {row.masterContent?.contentPillar && (
                                <span className="text-xs text-muted-foreground">
                                  {row.masterContent.contentPillar}
                                </span>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="text-right font-mono tabular-nums">
                            {formatNullableInteger(row.views, {
                              metricStatus: row.metricStatus.views,
                              snapshotStatus: row.snapshotStatus,
                            })}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatNullableInteger(row.reach, {
                              metricStatus: row.metricStatus.reach,
                              snapshotStatus: row.snapshotStatus,
                            })}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatNullableInteger(row.likes, {
                              metricStatus: row.metricStatus.likes,
                              snapshotStatus: row.snapshotStatus,
                            })}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatNullableInteger(row.comments, {
                              metricStatus: row.metricStatus.comments,
                              snapshotStatus: row.snapshotStatus,
                            })}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatNullableInteger(row.shares, {
                              metricStatus: row.metricStatus.shares,
                              snapshotStatus: row.snapshotStatus,
                            })}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatNullableInteger(row.saves, {
                              metricStatus: row.metricStatus.saves ?? row.metricStatus.saved,
                              snapshotStatus: row.snapshotStatus,
                            })}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatNullablePercent(row.engagementRateByReach, {
                              snapshotStatus: row.snapshotStatus,
                            })}
                          </TableCell>
                          <TableCell>
                            <BaselineDeltaBadge
                              deltaPct={row.baselineDeltaPct}
                              sampleCount={row.baselineSampleCount}
                              tier={row.performanceTier}
                            />
                          </TableCell>
                          <TableCell className="text-right">
                            {row.leadCount > 0 ? (
                              <Badge variant="secondary" className="font-mono">
                                {row.leadCount}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground font-mono">0</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                disabled={isDemoWorkspace || isRowRefreshing}
                                title={
                                  isDemoWorkspace
                                    ? "Live Insights refresh disabled on Demo accounts"
                                    : "Refresh Post Insights"
                                }
                                aria-label="Refresh Post Insights"
                                onClick={() => void handleRefreshSinglePost(row.id)}
                              >
                                {isRowRefreshing ? (
                                  <Loader2 className="animate-spin" />
                                ) : (
                                  <RefreshCw />
                                )}
                              </Button>
                              <Link href={`/analytics/${row.id}`}>
                                <Button type="button" size="xs" variant="outline">
                                  Details →
                                </Button>
                              </Link>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </TabsContent>

        {/* Tab 3 — Topics, Hooks & Attribution */}
        <TabsContent value="attribution" className="mt-4">
          <AttributionInsightsPanel data={data} />
        </TabsContent>

        {/* Tab 4 — Reconcile Posts */}
        <TabsContent value="reconcile" className="mt-4">
          <ReconcileQueuePanel
            rows={data.rows}
            dateRange={filters.range}
            onShowAllTime={() => updateSearchParams({ range: "all" })}
            onOpenReconcile={(id) => setReconcileContentId(id)}
          />
        </TabsContent>

        {/* Tab 5 — Phase 7A Readiness & Historical Classification */}
        <TabsContent value="readiness" className="mt-4">
          <ReadinessClassificationPanel
            readiness={readiness}
            targetAccount={targetRefreshAccount}
            isDemoWorkspace={isDemoWorkspace}
          />
        </TabsContent>

        {/* Tab 6 — Phase 7B Multi-Dimensional Performance Intelligence */}
        <TabsContent value="intelligence" className="mt-4">
          <PerformanceIntelligencePanel
            data={intelligenceData}
            patternDiscovery={patternDiscovery}
            filters={intelligenceFilters}
            activeAccountId={filters.accountId}
            accounts={accounts.map((a) => ({ id: a.id, username: a.username }))}
            onFiltersChange={updateIntelligenceSearchParams}
            onResetFilters={() =>
              updateIntelligenceSearchParams({
                intelRange: "all",
                vPillar: "all",
                vFormat: "all",
                vLanguage: "all",
              })
            }
            onNavigateToReadiness={() =>
              updateSearchParams({ tab: "readiness" })
            }
          />
        </TabsContent>
      </Tabs>

      <ReconcileContentDialog
        open={reconcileContentId !== null}
        onOpenChange={(open) => {
          if (!open) setReconcileContentId(null);
        }}
        contentId={reconcileContentId}
      />
    </div>
  );
}

function MobilePostPerformanceCard({
  row,
  isDemo,
  isRefreshing,
  onRefresh,
  onLink,
}: {
  row: ContentPerformanceRow;
  isDemo: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onLink: () => void;
}) {
  const snippet = row.caption?.trim() || row.title?.trim() || "Untitled post";
  return (
    <Card size="sm">
      <CardHeader className="gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge variant="outline">
              {formatContentFormatLabel(row.mediaProductType, row.contentType)}
            </Badge>
            <span className="font-mono text-muted-foreground">
              {formatIstShortDate(row.publishedAt)}
            </span>
          </div>
          {row.leadCount > 0 && (
            <Badge variant="secondary" className="font-mono">
              {row.leadCount} enquir{row.leadCount === 1 ? "y" : "ies"}
            </Badge>
          )}
        </div>
        <p className="text-sm font-medium text-foreground line-clamp-2 break-words">
          {snippet}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {row.masterContent ? (
            <Link href={`/studio/${row.masterContent.id}`} className="max-w-full">
              <Badge variant="secondary" className="max-w-full truncate">
                {row.masterContent.title}
              </Badge>
            </Link>
          ) : row.isStandalone ? (
            <Badge variant="outline">Spontaneous Post</Badge>
          ) : (
            <>
              <Badge variant="outline" className="text-muted-foreground">
                Unlinked
              </Badge>
              <Button type="button" size="xs" variant="outline" onClick={onLink}>
                Link
              </Button>
            </>
          )}
          {row.masterContent?.contentPillar && (
            <Badge variant="outline">{row.masterContent.contentPillar}</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/20 p-2.5 text-xs">
          <div>
            <div className="text-muted-foreground">Views</div>
            <div className="font-mono font-semibold tabular-nums">
              {formatNullableInteger(row.views, {
                metricStatus: row.metricStatus.views,
                snapshotStatus: row.snapshotStatus,
              })}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Reach</div>
            <div className="font-mono font-semibold tabular-nums">
              {formatNullableInteger(row.reach, {
                metricStatus: row.metricStatus.reach,
                snapshotStatus: row.snapshotStatus,
              })}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Engagement Rate</div>
            <div className="font-mono font-semibold tabular-nums">
              {formatNullablePercent(row.engagementRateByReach, {
                snapshotStatus: row.snapshotStatus,
              })}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Likes</div>
            <div className="font-mono tabular-nums">
              {formatNullableInteger(row.likes, {
                metricStatus: row.metricStatus.likes,
                snapshotStatus: row.snapshotStatus,
              })}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Shares</div>
            <div className="font-mono tabular-nums">
              {formatNullableInteger(row.shares, {
                metricStatus: row.metricStatus.shares,
                snapshotStatus: row.snapshotStatus,
              })}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Saves</div>
            <div className="font-mono tabular-nums">
              {formatNullableInteger(row.saves, {
                metricStatus: row.metricStatus.saves ?? row.metricStatus.saved,
                snapshotStatus: row.snapshotStatus,
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <BaselineDeltaBadge
            deltaPct={row.baselineDeltaPct}
            sampleCount={row.baselineSampleCount}
            tier={row.performanceTier}
          />
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              disabled={isDemo || isRefreshing}
              onClick={onRefresh}
              aria-label="Refresh Post Insights"
            >
              {isRefreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            </Button>
            <Link href={`/analytics/${row.id}`}>
              <Button type="button" size="xs" variant="outline">
                Details →
              </Button>
            </Link>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
