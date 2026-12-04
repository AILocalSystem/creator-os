import { db } from "@/lib/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getAuthorDisplay, getContentTitle } from "@/lib/display";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [contentCount, commentCount, platformCounts, recentComments] = await Promise.all([
    db.content.count(),
    db.interaction.count(),
    db.interaction.groupBy({ by: ["platform"], _count: { _all: true } }),
    db.interaction.findMany({
      take: 8,
      orderBy: { publishedAt: "desc" },
      include: { content: { select: { title: true, caption: true, platform: true } } },
    }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>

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
