import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CommentsFilterBar } from "@/components/comments-filter-bar";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  getCommentsExplorerData,
  parseCommentStatusFilter,
} from "@/lib/comments/get-comments-explorer-data";
import {
  formatIstTimestamp,
  formatLeadIntentLabel,
  formatPlatformLabel,
  formatPrimaryCategoryLabel,
  getAuthorDisplay,
  getContentTitle,
} from "@/lib/display";

export const dynamic = "force-dynamic";

function renderAnalysisBadges(c: Awaited<ReturnType<typeof getCommentsExplorerData>>["comments"][number]) {
  if (c.analysis) {
    return (
      <div className="flex flex-wrap gap-1">
        <Badge variant="secondary">{formatPrimaryCategoryLabel(c.analysis.primaryCategory)}</Badge>
        {c.analysis.businessSignal && (
          <Badge variant="outline">
            Enquiry
            {c.analysis.leadIntent ? `: ${formatLeadIntentLabel(c.analysis.leadIntent)}` : ""}
          </Badge>
        )}
        {c.analysis.contentSignal && <Badge variant="outline">Content idea</Badge>}
        {c.analysis.communitySignal && <Badge variant="outline">Community</Badge>}
        {c.analysis.requiresHumanReview && <Badge variant="destructive">Needs review</Badge>}
      </div>
    );
  }
  if (c.analysisStatus === "creator_excluded") {
    return <Badge variant="outline">Your reply (excluded)</Badge>;
  }
  return (
    <Badge variant="secondary" className="text-muted-foreground">
      Pending analysis
    </Badge>
  );
}

export default async function CommentsPage(props: PageProps<"/comments">) {
  const [searchParams, scope] = await Promise.all([props.searchParams, getServerDataScope()]);
  const platform = typeof searchParams.platform === "string" ? searchParams.platform : undefined;
  const q = typeof searchParams.q === "string" ? searchParams.q : undefined;
  const status = parseCommentStatusFilter(typeof searchParams.status === "string" ? searchParams.status : undefined);
  const hasFilters = Boolean(platform || q || status !== "all");

  const { counts, comments } = await getCommentsExplorerData({
    accountIds: scope.scopedAccountIds,
    platform,
    q,
    status,
    take: 200,
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <WorkspaceScopeBanner />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">Comments</h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="secondary" className="font-mono tabular-nums">
              {counts.analyzed} analyzed
            </Badge>
            <Badge variant="outline" className="font-mono tabular-nums">
              {counts.pendingAudience} pending analysis
            </Badge>
            <Badge variant="outline" className="font-mono tabular-nums">
              {counts.creatorExcluded} your replies (excluded)
            </Badge>
            <span className="font-mono tabular-nums">
              {counts.shown} shown
              {counts.total > counts.shown ? ` of ${counts.total}` : ""}
            </span>
          </div>
        </div>
      </div>
      <Suspense fallback={<div className="h-9" />}>
        <CommentsFilterBar />
      </Suspense>

      {comments.length === 0 ? (
        <Card>
          <CardContent className="py-8 flex flex-col items-center text-center gap-3">
            <p className="text-sm text-muted-foreground max-w-md">
              {hasFilters
                ? "No comments match your current filters."
                : "No comments synced in this workspace yet. Connect and sync your Instagram account to review audience comments here."}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {hasFilters && (
                <Link href="/comments" className={buttonVariants({ size: "sm", variant: "outline" })}>
                  Clear filters
                </Link>
              )}
              <Link href="/accounts" className={buttonVariants({ size: "sm", variant: "default" })}>
                Go to Instagram →
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile stacked card list */}
          <div className="md:hidden flex flex-col gap-3">
            {comments.map((c) => {
              const contentTitle = getContentTitle(c.content, { fallback: "" });
              const formattedDate = formatIstTimestamp(c.publishedAt);
              return (
                <Card key={c.id}>
                  <CardContent className="pt-4 pb-4 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">
                          {formatPlatformLabel(c.platform) || c.platform}
                        </Badge>
                        <span className="font-medium text-foreground">{getAuthorDisplay(c)}</span>
                      </div>
                      {formattedDate && <span>{formattedDate}</span>}
                    </div>
                    <p className="text-sm break-words">{c.text}</p>
                    {contentTitle && (
                      <div className="text-xs text-muted-foreground">
                        On:{" "}
                        {c.contentId ? (
                          <Link
                            href={`/analytics/${c.contentId}`}
                            className="underline underline-offset-2 text-foreground"
                          >
                            {contentTitle}
                          </Link>
                        ) : (
                          <span>{contentTitle}</span>
                        )}
                      </div>
                    )}
                    {renderAnalysisBadges(c)}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Desktop table */}
          <Card className="hidden md:block py-0 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Platform</TableHead>
                  <TableHead>Content</TableHead>
                  <TableHead>Author</TableHead>
                  <TableHead>Comment</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {comments.map((c) => {
                  const contentTitle = getContentTitle(c.content, { fallback: "-" });
                  const formattedDate = formatIstTimestamp(c.publishedAt);
                  return (
                    <TableRow key={c.id}>
                      <TableCell>
                        <Badge variant="outline">
                          {formatPlatformLabel(c.platform) || c.platform}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-44 truncate text-muted-foreground">
                        {c.contentId ? (
                          <Link
                            href={`/analytics/${c.contentId}`}
                            className="hover:underline text-foreground"
                          >
                            {contentTitle}
                          </Link>
                        ) : (
                          contentTitle
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{getAuthorDisplay(c)}</TableCell>
                      <TableCell className="max-w-md break-words">{c.text}</TableCell>
                      <TableCell>{renderAnalysisBadges(c)}</TableCell>
                      <TableCell className="text-muted-foreground whitespace-nowrap text-xs">
                        {formattedDate ?? "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
