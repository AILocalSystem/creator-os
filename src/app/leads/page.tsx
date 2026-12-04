import { db } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { getContentTitle } from "@/lib/display";

export const dynamic = "force-dynamic";

// ponytail: read-only list, no filters/actions yet — this exists to verify
// Phase 4's lead detection through the UI (spec §22), not as the eventual
// lead management screen (spec §22 of the original brief covers that later).
export default async function LeadsPage() {
  const scope = await getServerDataScope();
  const leads = await db.lead.findMany({
    where: {
      OR: [
        { interaction: { accountId: { in: scope.scopedAccountIds } } },
        { content: { accountId: { in: scope.scopedAccountIds } } },
      ],
    },
    orderBy: { score: "desc" },
    include: {
      interaction: { select: { text: true, platform: true } },
      content: { select: { title: true, caption: true } },
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <WorkspaceScopeBanner />
        <h1 className="text-2xl font-semibold">Leads</h1>
      </div>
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
          No leads yet in this view — sync comments and run analysis first.
        </p>
      )}
    </div>
  );
}
