import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CommentsFilterBar } from "@/components/comments-filter-bar";

export default async function CommentsPage(props: PageProps<"/comments">) {
  const searchParams = await props.searchParams;
  const platform = typeof searchParams.platform === "string" ? searchParams.platform : undefined;
  const q = typeof searchParams.q === "string" ? searchParams.q : undefined;

  const where: Prisma.InteractionWhereInput = {
    ...(platform ? { platform } : {}),
    ...(q
      ? {
          OR: [
            { text: { contains: q } },
            { authorName: { contains: q } },
          ],
        }
      : {}),
  };

  const comments = await db.interaction.findMany({
    where,
    orderBy: { publishedAt: "desc" },
    take: 200,
    include: { content: { select: { title: true } }, analysis: true },
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Comments Explorer</h1>
        <span className="text-sm text-muted-foreground">{comments.length} shown</span>
      </div>
      <CommentsFilterBar />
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
                {c.content?.title ?? "-"}
              </TableCell>
              <TableCell className="whitespace-nowrap">{c.authorName}</TableCell>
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
