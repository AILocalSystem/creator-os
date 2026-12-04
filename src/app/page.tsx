import Link from "next/link";
import { db } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { getAuthorDisplay, getContentTitle } from "@/lib/display";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const scope = await getServerDataScope();
  const accountIds = scope.scopedAccountIds;
  const accountWhere = { accountId: { in: accountIds } };

  const [contentCount, commentCount, platformCounts, recentComments] = await Promise.all([
    db.content.count({ where: accountWhere }),
    db.interaction.count({ where: accountWhere }),
    db.interaction.groupBy({ by: ["platform"], where: accountWhere, _count: { _all: true } }),
    db.interaction.findMany({
      where: accountWhere,
      take: 8,
      orderBy: { publishedAt: "desc" },
      include: { content: { select: { title: true, caption: true, platform: true } } },
    }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <WorkspaceScopeBanner />
        <h1 className="text-2xl font-semibold">Dashboard</h1>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-muted-foreground">Content Published</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{contentCount}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-muted-foreground">Total Comments</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">{commentCount}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-muted-foreground">By Platform</CardTitle>
          </CardHeader>
          <CardContent className="flex gap-2 flex-wrap">
            {platformCounts.map((p) => (
              <Badge key={p.platform} variant="secondary">
                {p.platform}: {p._count._all}
              </Badge>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Comments</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {recentComments.length === 0 && (
            <p className="text-sm text-muted-foreground">No comments synced in this view yet.</p>
          )}
          {recentComments.map((c) => (
            <div key={c.id} className="flex flex-col gap-0.5 border-b pb-2 last:border-0">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline">{c.platform}</Badge>
                <span>{getAuthorDisplay(c)}</span>
                <span>on {getContentTitle(c.content, { fallback: "unknown content" })}</span>
              </div>
              <div className="text-sm">{c.text}</div>
            </div>
          ))}
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Review prioritized leads and attention items in{" "}
        <Link href="/today" className="underline">
          Today
        </Link>
        , explore recurring audience demand and video ideas in{" "}
        <Link href="/opportunities" className="underline">
          Opportunities
        </Link>
        , or manage connected profiles in{" "}
        <Link href="/accounts" className="underline">
          Accounts
        </Link>
        .
      </p>
    </div>
  );
}
