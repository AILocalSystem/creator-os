import { db } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { InstagramAccountCard } from "@/components/instagram-account-card";
import { evaluateAccountConnectionHealth } from "@/lib/instagram/sync-status";

export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, string> = {
  not_configured: "INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET are not set in .env.",
  invalid_state: "OAuth state mismatch — the connection attempt looked tampered with or expired. Try again.",
  auth_failed: "Instagram rejected the authorization. Check your app's OAuth redirect URI configuration.",
  rate_limited: "Instagram API rate limit reached while connecting. Try again shortly.",
  api_error: "Instagram API returned an error while connecting.",
};

export default async function AccountsPage(props: PageProps<"/accounts">) {
  const searchParams = await props.searchParams;
  const errorCode = typeof searchParams.error === "string" ? searchParams.error : undefined;

  const accounts = await db.account.findMany({
    where: { platform: "instagram" },
    orderBy: { createdAt: "asc" },
    include: {
      syncRuns: {
        orderBy: { startedAt: "desc" },
        take: 1,
      },
    },
  });

  const now = new Date();

  return (
    <div className="flex flex-col gap-6 max-w-xl">
      <h1 className="text-2xl font-semibold">Accounts</h1>

      {errorCode && (
        <div className="text-sm rounded-md border border-destructive/50 p-3 text-destructive">
          {ERROR_MESSAGES[errorCode] ?? `Connection failed: ${errorCode}`}
        </div>
      )}

      {accounts.length === 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">No Instagram account connected yet.</p>
          <a href="/api/instagram/connect">
            <Button>Connect Instagram</Button>
          </a>
        </div>
      )}

      {accounts.length > 0 && (
        <div className="flex flex-col gap-4">
          {accounts.map((account) => {
            const health = evaluateAccountConnectionHealth(account, now);
            const latestRun = account.syncRuns[0] ?? null;

            return (
              <InstagramAccountCard
                key={account.id}
                account={{
                  id: account.id,
                  username: account.username,
                  displayName: account.displayName,
                  accountType: account.accountType,
                  platformAccountId: account.platformAccountId,
                  storedStatus: account.status,
                  effectiveStatus: health.effectiveStatus,
                  issue: health.issue,
                  hasToken: health.hasToken,
                  canSync: health.canSync,
                  needsReconnect: health.needsReconnect,
                  tokenExpiresAt: health.tokenExpiresAt?.toISOString() ?? null,
                  daysUntilExpiry: health.daysUntilExpiry,
                  lastSyncRun: latestRun
                    ? {
                        id: latestRun.id,
                        syncType: latestRun.syncType,
                        status: latestRun.status,
                        objectsFetched: latestRun.objectsFetched,
                        errorMessage: latestRun.errorMessage,
                        startedAt: latestRun.startedAt.toISOString(),
                        finishedAt: latestRun.finishedAt?.toISOString() ?? null,
                      }
                    : null,
                }}
              />
            );
          })}
          <a href="/api/instagram/connect">
            <Button variant="outline">Connect another Instagram account</Button>
          </a>
        </div>
      )}
    </div>
  );
}
