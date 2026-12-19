import { notFound } from "next/navigation";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { PostPerformanceDetail } from "@/components/analytics/post-performance-detail";
import { isDemoAccount } from "@/lib/accounts/account-mode";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { getContentPerformanceDetail } from "@/lib/analytics/queries";
import { evaluateAccountInsightsHealth } from "@/lib/instagram/sync-status";

export const dynamic = "force-dynamic";

export default async function AnalyticsContentDetailPage(props: {
  params: Promise<{ contentId: string }>;
}) {
  const [{ contentId }, scope] = await Promise.all([
    props.params,
    getServerDataScope(),
  ]);

  const detail = await getContentPerformanceDetail(
    contentId,
    scope.scopedAccountIds
  );
  if (!detail) {
    notFound();
  }

  const account = scope.scopedAccounts.find((a) => a.id === detail.post.accountId);
  const isDemo = account ? isDemoAccount(account) : false;
  const health = account
    ? evaluateAccountInsightsHealth({
        status: account.status,
        accessTokenRef: account.accessTokenRef ?? null,
        tokenExpiresAt: account.tokenExpiresAt ?? null,
        scopes: account.scopes ?? null,
      })
    : null;

  return (
    <div className="flex flex-col gap-6 max-w-6xl">
      <WorkspaceScopeBanner />
      <PostPerformanceDetail
        detail={detail}
        isDemo={isDemo}
        canSyncInsights={!isDemo && Boolean(health?.canSyncInsights)}
      />
    </div>
  );
}
