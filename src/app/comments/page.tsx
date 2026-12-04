import { Suspense } from "react";
import { db } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CommentsFilterBar } from "@/components/comments-filter-bar";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { buildCommentSearchWhere, getAuthorDisplay, getContentTitle } from "@/lib/display";

export const dynamic = "force-dynamic";

export default async function CommentsPage(props: PageProps<"/comments">) {
  const [searchParams, scope] = await Promise.all([props.searchParams, getServerDataScope()]);
  const platform = typeof searchParams.platform === "string" ? searchParams.platform : undefined;
  const q = typeof searchParams.q === "string" ? searchParams.q : undefined;

  const where = buildCommentSearchWhere({
    platform,
    q,
    accountIds: scope.scopedAccountIds,
  });

  const comments = await db.interaction.findMany({
    where,
    orderBy: { publishedAt: "desc" },
    take: 200,
    include: { content: { select: { title: true, caption: true } }, analysis: true },
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <WorkspaceScopeBanner />
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Comments Explorer</h1>
          <span className="text-sm text-muted-foreground">{comments.length} shown</span>
        </div>
      </div>
      <Suspense fallback={<div className="h-9" />}>
        <CommentsFilterBar />
      </Suspense>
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
          {comments.map((c) => (
            <TableRow key={c.id}>
              <TableCell>
                <Badge variant="outline">{c.platform}</Badge>
              </TableCell>
              <TableCell className="max-w-40 truncate text-muted-foreground">
                {getContentTitle(c.content, { fallback: "-" })}
              </TableCell>
              <TableCell className="whitespace-nowrap">{getAuthorDisplay(c)}</TableCell>
              <TableCell className="max-w-md">{c.text}</TableCell>
              <TableCell>
                {c.analysis ? (
                  <div className="flex flex-wrap gap-1">
                    <Badge variant="secondary">{c.analysis.primaryCategory}</Badge>
                    {c.analysis.businessSignal && <Badge variant="outline">business{c.analysis.leadIntent ? `: ${c.analysis.leadIntent}` : ""}</Badge>}
                    {c.analysis.contentSignal && <Badge variant="outline">content</Badge>}
                    {c.analysis.communitySignal && <Badge variant="outline">community</Badge>}
                    {c.analysis.requiresHumanReview && <Badge variant="destructive">review</Badge>}
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">not analyzed</span>
                )}
              </TableCell>
              <TableCell className="text-muted-foreground whitespace-nowrap">
                {c.publishedAt?.toISOString().slice(0, 10)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
