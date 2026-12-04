import { db } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { InstagramAccountCard } from "@/components/instagram-account-card";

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

  const accounts = await db.account.findMany({ where: { platform: "instagram" } });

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
          {accounts.map((account) => (
            <InstagramAccountCard
              key={account.id}
              account={{
                id: account.id,
                username: account.username,
                accountType: account.accountType,
                platformAccountId: account.platformAccountId,
                status: account.status,
              }}
            />
          ))}
          <a href="/api/instagram/connect">
            <Button variant="outline">Connect another Instagram account</Button>
          </a>
        </div>
      )}
    </div>
  );
}
