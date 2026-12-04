import { db } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { computeAudienceDemands, type AudienceDemand } from "@/lib/demand/compute-audience-demand";
import { getAuthorDisplay } from "@/lib/display";
import { RecommendationsPanel } from "@/app/opportunities/recommendations-panel";

export const dynamic = "force-dynamic";

// ponytail: read-only, evidence-first view (spec §13/§19) — every opportunity
// shows its component scores separately (never one opaque number) and its
// supporting comments, so a recommendation is never unexplained.
export default async function OpportunitiesPage() {
  const scope = await getServerDataScope();
  const scopedIds = scope.scopedAccountIds;
  const instagramAccounts = scope.scopedAccounts
    .filter((a) => a.platform === "instagram")
    .map((a) => ({ id: a.id, username: a.username }));

  const opportunities = await db.contentOpportunity.findMany({
    where: {
      clusters: {
        some: {
          members: {
            some: { interaction: { accountId: { in: scopedIds } } },
          },
        },
      },
    },
    orderBy: { totalScore: "desc" },
    include: {
      clusters: {
        include: {
          members: {
            where: { interaction: { accountId: { in: scopedIds } } },
            include: { interaction: { select: { text: true, platform: true, authorName: true } } },
          },
        },
      },
    },
  });

  // Audience Demand Engine (Phase 1): deterministic, account-scoped — run
  // per scoped Instagram account so a real account's demands can never
  // mix with demo/mock data.
  const demandsByAccount = await Promise.all(
    instagramAccounts.map(async (account) => ({
      account,
      demands: await computeAudienceDemands(account.id),
    }))
  );

  return (
    <div className="flex flex-col gap-10">
      <WorkspaceScopeBanner />

      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Audience Demand</h1>
        <p className="text-sm text-muted-foreground -mt-4">
          Recurring needs aggregated from already-analyzed comments, per account. Deterministic scoring — no AI ranking yet.
        </p>
        {demandsByAccount.every(({ demands }) => demands.length === 0) && (
          <p className="text-sm text-muted-foreground">No audience demands yet — analyze comments in this view first.</p>
        )}
        {demandsByAccount.map(
          ({ account, demands }) =>
            demands.length > 0 && (
              <div key={account.id} className="flex flex-col gap-3">
                <h2 className="text-sm font-medium text-muted-foreground">@{account.username}</h2>
                {demands.map((demand) => (
                  <AudienceDemandCard key={demand.key} demand={demand} />
                ))}
              </div>
            )
        )}
      </div>

      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Recommended Next Videos</h1>
        <p className="text-sm text-muted-foreground -mt-4">
          3–5 video ideas synthesized from the audience demands above — one Gemini call per account, on demand. Every idea traces back to
          real demand evidence; nothing here is invented.
        </p>
        {instagramAccounts.length === 0 && <p className="text-sm text-muted-foreground">No Instagram account in this view yet.</p>}
        {instagramAccounts.map((account) => (
          <RecommendationsPanel key={account.id} accountId={account.id} accountUsername={account.username} />
        ))}
      </div>

      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Content Opportunities</h1>
        {opportunities.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No opportunities yet in this view — analyze comments first.
          </p>
        )}
        {opportunities.map((opp) => {
          const evidence = opp.clusters.flatMap((c) => c.members);
          return (
            <Card key={opp.id}>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>{opp.title}</CardTitle>
                <span className="text-2xl font-semibold">{opp.totalScore}</span>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex gap-2 flex-wrap text-xs">
                  <Badge variant="outline">demand {opp.demandScore}</Badge>
                  <Badge variant="outline">recency {opp.recencyScore}</Badge>
                  <Badge variant="outline">cross-platform {opp.crossPlatformScore}</Badge>
                  <Badge variant="outline">engagement {opp.engagementScore}</Badge>
                  <Badge variant="outline">content gap {opp.contentGapScore}</Badge>
                  <Badge variant="outline">business relevance {opp.businessRelevanceScore}</Badge>
                  {opp.alreadyCoveredPenalty > 0 && (
                    <Badge variant="destructive">-{opp.alreadyCoveredPenalty} already covered</Badge>
                  )}
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">{evidence.length} supporting comments</div>
                  <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
                    {evidence.slice(0, 10).map((m) => (
                      <div key={m.id} className="text-sm flex gap-2">
                        <Badge variant="outline" className="shrink-0">
                          {m.interaction.platform}
                        </Badge>
                        <span className="truncate">{m.interaction.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

// ponytail: same evidence-first pattern as ContentOpportunity cards above —
// every component score shown separately, supporting comments visible, never
// one opaque number.
function AudienceDemandCard({ demand }: { demand: AudienceDemand }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>{demand.label}</CardTitle>
        <span className="text-2xl font-semibold">{demand.demandScore}</span>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex gap-2 flex-wrap text-xs">
          <Badge variant="outline">{demand.supportingCommentCount} comments</Badge>
          <Badge variant="outline">{demand.uniqueAudienceCount} unique people</Badge>
          <Badge variant="outline">{demand.sourcePostCount} source posts</Badge>
          <Badge variant="outline">recency {demand.recencySignal}</Badge>
          <Badge variant="outline">business relevance {demand.businessRelevance}</Badge>
        </div>
        <div className="flex gap-1 flex-wrap text-xs">
          {Object.entries(demand.intentBreakdown).map(([category, count]) => (
            <Badge key={category} variant="secondary">
              {category.replaceAll("_", " ").toLowerCase()} × {count}
            </Badge>
          ))}
        </div>
        <div>
          <div className="text-xs text-muted-foreground mb-1">Representative comments</div>
          <div className="flex flex-col gap-1">
            {demand.representativeComments.map((c) => (
              <div key={c.interactionId} className="text-sm flex gap-2">
                <Badge variant="outline" className="shrink-0">
                  {getAuthorDisplay({ authorUsername: c.authorUsername })}
                </Badge>
                <span className="truncate">{c.text}</span>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
