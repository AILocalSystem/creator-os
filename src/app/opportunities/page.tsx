import Link from "next/link";
import { db } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  computePublishedPerformanceContext,
  type PublishedPerformanceContext,
} from "@/lib/analytics/performance-context";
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
    instagramAccounts.map(async (account) => {
      const [demands, performanceContext] = await Promise.all([
        computeAudienceDemands(account.id),
        computePublishedPerformanceContext(account.id),
      ]);
      return {
        account,
        demands,
        performanceContext,
      };
    })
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
        {demandsByAccount.map(({ account, demands, performanceContext }) => (
          <div key={account.id} className="flex flex-col gap-3">
            {(demands.length > 0 || performanceContext.linkedPostsWithMetricsCount > 0) && (
              <h2 className="text-sm font-medium text-muted-foreground">@{account.username}</h2>
            )}
            <PublishedPerformanceContextPanel
              username={account.username}
              context={performanceContext}
            />
            {demands.map((demand) => (
              <AudienceDemandCard key={demand.key} demand={demand} />
            ))}
          </div>
        ))}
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

function formatMetricNum(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

function formatMetricPct(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toFixed(decimals)}%`;
}

function PublishedPerformanceContextPanel({
  username,
  context,
}: {
  username: string;
  context: PublishedPerformanceContext;
}) {
  const { baseline, byPillar, byDemandKey, linkedPostsWithMetricsCount } = context;

  return (
    <Card size="sm" className="bg-muted/20">
      <CardContent className="pt-3 pb-3">
        <details open={linkedPostsWithMetricsCount > 0}>
          <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-foreground">
                Past Published Performance Context (Separate Signal)
              </span>
              <Badge variant="outline" className="font-mono">
                @{username} · {linkedPostsWithMetricsCount} linked post
                {linkedPostsWithMetricsCount === 1 ? "" : "s"}
              </Badge>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Separate from Audience Demand scoring — views/reach do not override comment demand
            </span>
          </summary>

          <div className="mt-3 flex flex-col gap-3 border-t pt-3 text-xs">
            {linkedPostsWithMetricsCount === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                <span>
                  No reconciled published posts with Insights snapshots yet for @{username}.
                </span>
                <Link
                  href="/analytics?tab=reconcile"
                  className="underline underline-offset-2 text-foreground"
                >
                  Reconcile Posts →
                </Link>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-md border bg-background p-2">
                    <div className="text-muted-foreground">Baseline Avg Views</div>
                    <div className="font-mono font-semibold text-sm tabular-nums">
                      {formatMetricNum(baseline.avgViews)}
                    </div>
                  </div>
                  <div className="rounded-md border bg-background p-2">
                    <div className="text-muted-foreground">Median ER (Reach)</div>
                    <div className="font-mono font-semibold text-sm tabular-nums">
                      {formatMetricPct(baseline.medianErByReach)}
                    </div>
                  </div>
                  <div className="rounded-md border bg-background p-2">
                    <div className="text-muted-foreground">Median Save Rate</div>
                    <div className="font-mono font-semibold text-sm tabular-nums">
                      {formatMetricPct(baseline.medianSaveRateByReach, 2)}
                    </div>
                  </div>
                  <div className="rounded-md border bg-background p-2">
                    <div className="text-muted-foreground">Attributed Leads</div>
                    <div className="font-mono font-semibold text-sm tabular-nums">
                      {baseline.totalAttributedLeads}
                    </div>
                  </div>
                </div>

                {byPillar.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <div className="font-medium text-muted-foreground">
                      Top Published Pillars
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {byPillar.slice(0, 4).map((p) => (
                        <Badge
                          key={p.pillar}
                          variant="secondary"
                          className="font-normal max-w-full whitespace-normal text-left h-auto py-1"
                        >
                          {p.pillar}: {p.postCount} post{p.postCount === 1 ? "" : "s"} ·{" "}
                          {formatMetricNum(p.avgViews)} avg views ·{" "}
                          {formatMetricPct(p.medianErByReach)} ER · {p.leadCount} lead
                          {p.leadCount === 1 ? "" : "s"}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {byDemandKey.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <div className="font-medium text-muted-foreground">
                      Demand Topics Already Published
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {byDemandKey.slice(0, 5).map((d) => (
                        <div
                          key={d.demandKey}
                          className="rounded-md border bg-background px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="font-mono text-[11px] font-medium text-foreground">
                            {d.demandKey}
                          </span>
                          <span className="text-muted-foreground">{d.summaryText}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </details>
      </CardContent>
    </Card>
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
