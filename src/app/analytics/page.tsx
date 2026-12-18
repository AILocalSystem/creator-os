import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import {
  AnalyticsWorkspace,
  type AnalyticsAccountOption,
  type AnalyticsFilterState,
  type AnalyticsTabKey,
} from "@/components/analytics/analytics-workspace";
import { isDemoAccount } from "@/lib/accounts/account-mode";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  getAnalyticsWorkspaceData,
  type AnalyticsDateRange,
  type AnalyticsLinkFilter,
  type AnalyticsTierFilter,
} from "@/lib/analytics/queries";
import { getPhase7ReadinessData } from "@/lib/intelligence/readiness";
import { evaluateAccountInsightsHealth } from "@/lib/instagram/sync-status";

export const dynamic = "force-dynamic";

function parseTab(value: string | string[] | undefined): AnalyticsTabKey {
  if (
    value === "content" ||
    value === "attribution" ||
    value === "reconcile" ||
    value === "readiness"
  ) {
    return value;
  }
  return "overview";
}

function parseRange(value: string | string[] | undefined): AnalyticsDateRange {
  if (value === "7d" || value === "30d" || value === "90d" || value === "all") {
    return value;
  }
  return "30d";
}

function parseLinkFilter(value: string | string[] | undefined): AnalyticsLinkFilter {
  if (
    value === "linked" ||
    value === "unlinked" ||
    value === "standalone" ||
    value === "all"
  ) {
    return value;
  }
  return "all";
}

function parseTierFilter(value: string | string[] | undefined): AnalyticsTierFilter {
  if (
    value === "outperforming" ||
    value === "baseline" ||
    value === "underperforming" ||
    value === "all"
  ) {
    return value;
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
    format:
      typeof searchParams.format === "string" && searchParams.format.trim()
        ? searchParams.format.trim()
        : "all",
    pillar:
      typeof searchParams.pillar === "string" && searchParams.pillar.trim()
        ? searchParams.pillar.trim()
        : "all",
    linkStatus: parseLinkFilter(searchParams.link),
    performanceTier: parseTierFilter(searchParams.tier),
    accountId:
      typeof searchParams.accountId === "string" && searchParams.accountId.trim()
        ? searchParams.accountId.trim()
        : "all",
  };

  const now = new Date();
  const usernameMap = new Map(
    scope.scopedAccounts.map((a) => [a.id, a.username])
  );
  const [data, readiness] = await Promise.all([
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
  ]);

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
        accounts={accounts}
        filters={filters}
      />
    </div>
  );
}
