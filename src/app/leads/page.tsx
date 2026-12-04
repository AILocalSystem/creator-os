import { db } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getContentTitle } from "@/lib/display";

export const dynamic = "force-dynamic";

// ponytail: read-only list, no filters/actions yet — this exists to verify
// Phase 4's lead detection through the UI (spec §22), not as the eventual
// lead management screen (spec §22 of the original brief covers that later).
export default async function LeadsPage() {
  const leads = await db.lead.findMany({
    orderBy: { score: "desc" },
    include: {
      interaction: { select: { text: true, platform: true } },
      content: { select: { title: true, caption: true } },
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Leads</h1>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Score</TableHead>
            <TableHead>Intent</TableHead>
            <TableHead>Stage</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Source comment</TableHead>
            <TableHead>Content</TableHead>
            <TableHead>Factors</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {leads.map((lead) => (
            <TableRow key={lead.id}>
              <TableCell className="font-semibold">{lead.score}</TableCell>
              <TableCell>
                <Badge variant="secondary">{lead.intent}</Badge>
              </TableCell>
              <TableCell className="text-muted-foreground">{lead.stage}</TableCell>
              <TableCell className="text-muted-foreground">{lead.status}</TableCell>
              <TableCell className="max-w-sm truncate">{lead.interaction?.text ?? "-"}</TableCell>
              <TableCell className="max-w-40 truncate text-muted-foreground">
                {getContentTitle(lead.content, { fallback: "-" })}
              </TableCell>
              <TableCell className="max-w-sm text-xs text-muted-foreground">
                {JSON.parse(lead.scoreFactors ?? "[]").join("; ")}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {leads.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No leads yet — run <code>npm run db:analyze</code> against the mock dataset first.
        </p>
      )}
    </div>
  );
}
