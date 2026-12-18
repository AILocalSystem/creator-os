import { db } from "@/lib/db";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import {
  ContentLibraryTable,
  type ContentLibraryRow,
} from "@/components/analytics/content-library-table";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  computeEngagementRateByReach,
  parseMetricStatusJson,
} from "@/lib/analytics/metrics";
import { getContentTitle } from "@/lib/display";

export const dynamic = "force-dynamic";

export default async function ContentPage() {
  const scope = await getServerDataScope();
  const content = await db.content.findMany({
    where: { accountId: { in: scope.scopedAccountIds } },
    orderBy: { publishedAt: "desc" },
    include: {
      _count: { select: { interactions: true } },
      masterContent: {
        select: {
          id: true,
          title: true,
          status: true,
          contentPillar: true,
        },
      },
      snapshots: {
        orderBy: { capturedAt: "desc" },
        take: 3,
        select: {
          views: true,
          reach: true,
          likes: true,
          comments: true,
          shares: true,
          saves: true,
          totalInteractions: true,
          status: true,
          metricStatusJson: true,
        },
      },
    },
  });

  const rows: ContentLibraryRow[] = content.map((c) => {
    const latestSnap = c.snapshots[0] ?? null;
    const numericSnap =
      c.snapshots.find((s) => s.views !== null || s.reach !== null) ?? latestSnap;
    const metricStatus = parseMetricStatusJson(latestSnap?.metricStatusJson);

    return {
      id: c.id,
      platform: c.platform,
      contentType: c.contentType,
      titleLabel: getContentTitle(c),
      publishedDate: c.publishedAt?.toISOString().slice(0, 10) ?? null,
      commentsCount: c._count.interactions,
      isStandalone: c.isStandalone,
      masterContent: c.masterContent
        ? {
            id: c.masterContent.id,
            title: c.masterContent.title,
            status: c.masterContent.status,
            contentPillar: c.masterContent.contentPillar,
          }
        : null,
      latestViews: numericSnap?.views ?? null,
      latestErByReach: computeEngagementRateByReach(numericSnap),
      snapshotStatus: latestSnap?.status ?? null,
      viewsStatus: metricStatus.views,
    };
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <WorkspaceScopeBanner />
        <h1 className="text-2xl font-semibold">Content Library</h1>
      </div>
      <ContentLibraryTable rows={rows} />
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">No content found in this view.</p>
      )}
    </div>
  );
}
