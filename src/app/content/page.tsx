import { db } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getContentTitle } from "@/lib/display";

export const dynamic = "force-dynamic";

export default async function ContentPage() {
  const content = await db.content.findMany({
    orderBy: { publishedAt: "desc" },
    include: { _count: { select: { interactions: true } } },
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Content Library</h1>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Platform</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Title</TableHead>
            <TableHead>Published</TableHead>
            <TableHead className="text-right">Comments</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {content.map((c) => (
            <TableRow key={c.id}>
              <TableCell>
                <Badge variant="outline">{c.platform}</Badge>
              </TableCell>
              <TableCell className="text-muted-foreground">{c.contentType}</TableCell>
              <TableCell className="max-w-md truncate">{getContentTitle(c)}</TableCell>
              <TableCell className="text-muted-foreground">
                {c.publishedAt?.toISOString().slice(0, 10)}
              </TableCell>
              <TableCell className="text-right">{c._count.interactions}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
