import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import {
  AnalyticsWorkspace,
  type AnalyticsAccountOption,
  type AnalyticsFilterState,
  type AnalyticsTabKey,
} from "@/components/analytics/analytics-workspace";
import type { PerformanceIntelligenceFilterState } from "@/components/analytics/performance-intelligence-panel";
import { isDemoAccount } from "@/lib/accounts/account-mode";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  getAnalyticsWorkspaceData,
  type AnalyticsDateRange,
  type AnalyticsLinkFilter,
  type AnalyticsTierFilter,
} from "@/lib/analytics/queries";
import {
  getPerformanceIntelligenceData,
  type PerformanceDateRange,
} from "@/lib/intelligence/performance-intelligence";
import { discoverContentPatterns } from "@/lib/intelligence/pattern-discovery";
import { getPhase7ReadinessData } from "@/lib/intelligence/readiness";
import { evaluateAccountInsightsHealth } from "@/lib/instagram/sync-status";

export const dynamic = "force-dynamic";

function readSingleParam(
  value: string | string[] | undefined
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseTab(value: string | string[] | undefined): AnalyticsTabKey {
  const raw = readSingleParam(value);
  if (
    raw === "content" ||
    raw === "attribution" ||
    raw === "reconcile" ||
    raw === "readiness" ||
    raw === "intelligence"
  ) {
    return raw;
  }
  return "overview";
}

function parseRange(value: string | string[] | undefined): AnalyticsDateRange {
  const raw = readSingleParam(value);
  if (raw === "7d" || raw === "30d" || raw === "90d" || raw === "all") {
    return raw;
  }
  return "30d";
}

function parseIntelRange(
  value: string | string[] | undefined
): PerformanceDateRange {
  const raw = readSingleParam(value);
  if (raw === "7d" || raw === "30d" || raw === "90d" || raw === "all") {
    return raw;
  }
  return "all";
}

function parseFilterString(
  value: string | string[] | undefined,
  fallback = "all"
): string {
  const raw = readSingleParam(value);
  return typeof raw === "string" && raw.trim() ? raw.trim() : fallback;
}

function parseLinkFilter(value: string | string[] | undefined): AnalyticsLinkFilter {
  const raw = readSingleParam(value);
  if (
    raw === "linked" ||
    raw === "unlinked" ||
    raw === "standalone" ||
    raw === "all"
  ) {
    return raw;
  }
  return "all";
}

function parseTierFilter(value: string | string[] | undefined): AnalyticsTierFilter {
  const raw = readSingleParam(value);
  if (
    raw === "outperforming" ||
    raw === "baseline" ||
    raw === "underperforming" ||
    raw === "all"
  ) {
    return raw;
  }
  return "all";
}

export default async function AnalyticsPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [searchParams, scope] = await Promise.all([
    props.searchParams,
    getServerDataScope(),
  ]);

  const filters: AnalyticsFilterState = {
    tab: parseTab(searchParams.tab),
    range: parseRange(searchParams.range),
    format: parseFilterString(searchParams.format),
    pillar: parseFilterString(searchParams.pillar),
    linkStatus: parseLinkFilter(searchParams.link),
    performanceTier: parseTierFilter(searchParams.tier),
    accountId: parseFilterString(searchParams.accountId),
  };

  const intelligenceFilters: PerformanceIntelligenceFilterState = {
    intelRange: parseIntelRange(searchParams.intelRange),
    vPillar: parseFilterString(searchParams.vPillar),
    vFormat: parseFilterString(searchParams.vFormat),
    vLanguage: parseFilterString(searchParams.vLanguage),
  };

  const now = new Date();
  const usernameMap = new Map(
    scope.scopedAccounts.map((a) => [a.id, a.username])
  );
  const [data, readiness, intelligenceData] = await Promise.all([
    getAnalyticsWorkspaceData(scope.scopedAccounts, {
      range: filters.range,
      format: filters.format === "all" ? null : filters.format,
      pillar: filters.pillar === "all" ? null : filters.pillar,
      linkStatus: filters.linkStatus,
      performanceTier: filters.performanceTier,
      accountId: filters.accountId === "all" ? null : filters.accountId,
      now,
    }),
    getPhase7ReadinessData(
      filters.accountId !== "all" &&
        scope.scopedAccountIds.includes(filters.accountId)
        ? [filters.accountId]
        : scope.scopedAccountIds,
      usernameMap
    ),
    getPerformanceIntelligenceData(scope.scopedAccounts, {
      range: intelligenceFilters.intelRange,
      accountId: filters.accountId === "all" ? null : filters.accountId,
      verifiedPillar:
        intelligenceFilters.vPillar === "all"
          ? null
          : intelligenceFilters.vPillar,
      verifiedFormat:
        intelligenceFilters.vFormat === "all"
          ? null
          : intelligenceFilters.vFormat,
      verifiedLanguage:
        intelligenceFilters.vLanguage === "all"
          ? null
          : intelligenceFilters.vLanguage,
      now,
    }),
  ]);

  const patternDiscovery = discoverContentPatterns(intelligenceData, {
    accountId: filters.accountId === "all" ? null : filters.accountId,
  });

  const accounts: AnalyticsAccountOption[] = scope.scopedAccounts.map((a) => {
    const isDemo = isDemoAccount(a);
    const health = evaluateAccountInsightsHealth(
      {
        status: a.status,
        accessTokenRef: a.accessTokenRef ?? null,
        tokenExpiresAt: a.tokenExpiresAt ?? null,
        scopes: a.scopes ?? null,
      },
      now
    );
    return {
      id: a.id,
      username: a.username,
      platform: a.platform,
      isDemo,
      hasInsightsPermission: isDemo ? true : health.hasInsightsPermission,
      canSyncInsights: !isDemo && health.canSyncInsights,
      status: a.status,
    };
  });

  return (
    <div className="flex flex-col gap-6 max-w-6xl">
      <WorkspaceScopeBanner />
      <AnalyticsWorkspace
        data={data}
        readiness={readiness}
        intelligenceData={intelligenceData}
        patternDiscovery={patternDiscovery}
        accounts={accounts}
        filters={filters}
        intelligenceFilters={intelligenceFilters}
      />
    </div>
  );
}
