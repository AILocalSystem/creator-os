import { db } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { InstagramAccountCard } from "@/components/instagram-account-card";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { isDemoAccount } from "@/lib/accounts/account-mode";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { getAccountAnalysisCounts } from "@/lib/ai/run-analysis-batch";
import { evaluateAccountInsightsHealth } from "@/lib/instagram/sync-status";

export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, string> = {
  not_configured:
    "Instagram connection is not configured for this workspace yet. Please contact your workspace administrator.",
  invalid_state:
    "Your Instagram sign-in session expired or couldn't be verified. Please try connecting again.",
  auth_failed:
    "Instagram couldn't complete authorization. Please try connecting again.",
  rate_limited:
    "Instagram is temporarily busy right now. Wait a moment and try connecting again.",
  api_error:
    "Instagram returned a temporary error while connecting. Please try again.",
};

export default async function AccountsPage(props: PageProps<"/accounts">) {
  const searchParams = await props.searchParams;
  const errorCode = typeof searchParams.error === "string" ? searchParams.error : undefined;

  const scope = await getServerDataScope();
  const instagramAccounts = scope.scopedAccounts.filter((a) => a.platform === "instagram");
  const accountIds = instagramAccounts.map((a) => a.id);

  const [syncRuns, analysisRuns, insightsRuns, analysisCountsList] = await Promise.all([
    accountIds.length > 0
      ? db.syncRun.findMany({
          where: {
            accountId: { in: accountIds },
            syncType: { notIn: ["analysis", "insights_account", "insights_media"] },
          },
          orderBy: { startedAt: "desc" },
        })
      : Promise.resolve([]),
    accountIds.length > 0
      ? db.syncRun.findMany({
          where: { accountId: { in: accountIds }, syncType: "analysis" },
          orderBy: { startedAt: "desc" },
        })
      : Promise.resolve([]),
    accountIds.length > 0
      ? db.syncRun.findMany({
          where: {
            accountId: { in: accountIds },
            syncType: { in: ["insights_account", "insights_media"] },
          },
          orderBy: { startedAt: "desc" },
        })
      : Promise.resolve([]),
    Promise.all(instagramAccounts.map((a) => getAccountAnalysisCounts(a.id))),
  ]);

  const latestSyncByAccount = new Map<string, (typeof syncRuns)[number]>();
  for (const run of syncRuns) {
    if (!latestSyncByAccount.has(run.accountId)) latestSyncByAccount.set(run.accountId, run);
  }

  const latestAnalysisByAccount = new Map<string, (typeof analysisRuns)[number]>();
  for (const run of analysisRuns) {
    if (!latestAnalysisByAccount.has(run.accountId)) latestAnalysisByAccount.set(run.accountId, run);
  }

  const latestInsightsByAccount = new Map<string, (typeof insightsRuns)[number]>();
  for (const run of insightsRuns) {
    if (!latestInsightsByAccount.has(run.accountId)) latestInsightsByAccount.set(run.accountId, run);
  }

  const countsByAccount = new Map(
    analysisCountsList.filter((c): c is NonNullable<typeof c> => Boolean(c)).map((c) => [c.accountId, c])
  );

  const now = new Date();

  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <WorkspaceScopeBanner />
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">Instagram</h1>

      {errorCode && (
        <div className="text-sm rounded-xl border border-destructive-border bg-destructive-surface p-3.5 text-destructive">
          {ERROR_MESSAGES[errorCode] ?? "We couldn't connect your Instagram account. Please try again."}
        </div>
      )}

      {instagramAccounts.length === 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            {scope.mode === "demo"
              ? "No seeded demo Instagram accounts found."
              : "No real Instagram account connected yet."}
          </p>
          {scope.mode === "real" && (
            <a href="/api/instagram/connect">
              <Button>Connect Instagram</Button>
            </a>
          )}
        </div>
      )}

      {instagramAccounts.length > 0 && (
        <div className="flex flex-col gap-4">
          {instagramAccounts.map((account) => {
            const isDemo = isDemoAccount(account);
            const health = evaluateAccountInsightsHealth(account, now);
            const latestSync = latestSyncByAccount.get(account.id) ?? null;
            const latestAnalysis = latestAnalysisByAccount.get(account.id) ?? null;
            const latestInsights = latestInsightsByAccount.get(account.id) ?? null;
            const counts = countsByAccount.get(account.id);

            return (
              <InstagramAccountCard
                key={account.id}
                account={{
                  id: account.id,
                  username: account.username,
                  displayName: account.displayName,
                  accountType: account.accountType,
                  platformAccountId: account.platformAccountId,
                  isDemo,
                  storedStatus: account.status,
                  effectiveStatus: isDemo ? "connected" : health.effectiveStatus,
                  issue: isDemo ? null : health.issue,
                  hasToken: health.hasToken,
                  canSync: !isDemo && health.canSync,
                  needsReconnect: !isDemo && health.needsReconnect,
                  hasInsightsPermission: isDemo ? true : health.hasInsightsPermission,
                  canSyncInsights: !isDemo && health.canSyncInsights,
                  insightsIssue: isDemo ? null : health.insightsIssue,
                  tokenExpiresAt: health.tokenExpiresAt?.toISOString() ?? null,
                  daysUntilExpiry: health.daysUntilExpiry,
                  unanalyzedCount: counts?.unanalyzedEligibleCount ?? 0,
                  lastSyncRun: latestSync
                    ? {
                        id: latestSync.id,
                        syncType: latestSync.syncType,
                        status: latestSync.status,
                        objectsFetched: latestSync.objectsFetched,
                        errorMessage: latestSync.errorMessage,
                        startedAt: latestSync.startedAt.toISOString(),
                        finishedAt: latestSync.finishedAt?.toISOString() ?? null,
                      }
                    : null,
                  lastAnalysisRun: latestAnalysis
                    ? {
                        id: latestAnalysis.id,
                        syncType: latestAnalysis.syncType,
                        status: latestAnalysis.status,
                        objectsFetched: latestAnalysis.objectsFetched,
                        errorMessage: latestAnalysis.errorMessage,
                        startedAt: latestAnalysis.startedAt.toISOString(),
                        finishedAt: latestAnalysis.finishedAt?.toISOString() ?? null,
                      }
                    : null,
                  lastInsightsRun: latestInsights
                    ? {
                        id: latestInsights.id,
                        syncType: latestInsights.syncType,
                        status: latestInsights.status,
                        objectsFetched: latestInsights.objectsFetched,
                        errorMessage: latestInsights.errorMessage,
                        startedAt: latestInsights.startedAt.toISOString(),
                        finishedAt: latestInsights.finishedAt?.toISOString() ?? null,
                      }
                    : null,
                }}
              />
            );
          })}
          {scope.mode === "real" && (
            <a href="/api/instagram/connect">
              <Button variant="outline">Connect another Instagram account</Button>
            </a>
          )}
        </div>
      )}
    </div>
  );
}
