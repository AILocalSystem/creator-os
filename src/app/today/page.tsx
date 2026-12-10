import { getActionCenterData } from "@/lib/action-center/get-action-center-data";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LeadCard } from "@/components/lead-card";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { AnalyzeCommentsTrigger } from "@/components/analyze-comments-modal";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { getAccountAnalysisCounts } from "@/lib/ai/run-analysis-batch";
import { formatUtcTimestamp, getAuthorDisplay } from "@/lib/display";

export const dynamic = "force-dynamic";

// Primary actionable dashboard (spec §9-17 of Phase 4.5). Every number here
// comes from getActionCenterData() querying real tables — nothing hard-coded.
export default async function TodayPage() {
  const scope = await getServerDataScope();
  const realInstagram =
    scope.mode === "real"
      ? scope.scopedAccounts.find((a) => a.platform === "instagram") ?? null
      : null;

  const [{ business, community, content, attention, counts }, analysisCounts] = await Promise.all([
    getActionCenterData({ accountIds: scope.scopedAccountIds }),
    realInstagram ? getAccountAnalysisCounts(realInstagram.id) : Promise.resolve(null),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <WorkspaceScopeBanner />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Today</h1>
            <p className="text-sm text-muted-foreground">
              {counts.business} potential clients · {counts.teaching} teaching inquiries · {counts.webinar} webinar inquiries ·{" "}
              {counts.meaningfulCommunity} meaningful community members · {counts.contentOpportunities} strong content opportunities ·{" "}
              {attention.length} items need attention
            </p>
          </div>
          {realInstagram && (
            <AnalyzeCommentsTrigger
              accountId={realInstagram.id}
              username={realInstagram.username}
              initialUnanalyzedCount={analysisCounts?.unanalyzedEligibleCount ?? 0}
            />
          )}
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">🔥 Business</h2>
        {business.length === 0 && <p className="text-sm text-muted-foreground">No business leads detected yet.</p>}
        {business.map((lead) => (
          <LeadCard key={lead.id} lead={lead} />
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">💬 Community</h2>
        {community.length === 0 && <p className="text-sm text-muted-foreground">No meaningful community signal yet.</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {community.map((c) => (
            <Card key={c.id}>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-sm">{getAuthorDisplay({ authorUsername: c.username })}</CardTitle>
                <Badge variant="secondary">{c.state}</Badge>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground flex flex-col gap-0.5">
                <span>{String(c.signals.interactionCount)} interactions</span>
                <span>{String(c.signals.postsEngaged)} posts engaged</span>
                <span>{String(c.signals.weeksActive)} weeks active</span>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">💡 Content Opportunities</h2>
        {content.length === 0 && <p className="text-sm text-muted-foreground">No content opportunities detected yet.</p>}
        {content.map((c) => (
          <Card key={c.id}>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">{c.title}</CardTitle>
              <span className="text-xl font-semibold">{c.totalScore}</span>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <div className="flex gap-2 text-xs text-muted-foreground">
                <span>{c.evidenceCount} supporting comments</span>
                <span>·</span>
                <span>{c.platforms.join(", ")}</span>
              </div>
              <div className="flex flex-col gap-1">
                {c.topComments.map((tc, i) => (
                  <div key={i} className="text-sm flex gap-2">
                    <Badge variant="outline" className="shrink-0">
                      {tc.platform}
                    </Badge>
                    <span className="truncate">{tc.text}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">⚠️ Attention</h2>
        {attention.length === 0 && <p className="text-sm text-muted-foreground">Nothing needs attention right now.</p>}
        {attention.map((a, i) => {
          const isPartial = a.reason.toLowerCase().includes("partial");
          const formattedTimestamp = formatUtcTimestamp(a.timestamp);
          return (
            <div key={i} className="border rounded-md p-3 flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge
                  variant={isPartial ? "outline" : "destructive"}
                  className={
                    isPartial
                      ? "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                      : undefined
                  }
                >
                  {a.reason}
                </Badge>
                {a.platform && <Badge variant="outline">{a.platform}</Badge>}
                {a.author && <span>{a.author}</span>}
                {formattedTimestamp && <span className="ml-auto">{formattedTimestamp}</span>}
              </div>
              <p className="text-sm">{a.text}</p>
            </div>
          );
        })}
      </section>
    </div>
  );
}
