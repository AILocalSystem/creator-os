import Link from "next/link";
import { db } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  computePublishedPerformanceContext,
  type PublishedPerformanceContext,
} from "@/lib/analytics/performance-context";
import { computeAudienceDemands, type AudienceDemand } from "@/lib/demand/compute-audience-demand";
import {
  formatDemandSlugLabel,
  formatPlatformLabel,
  formatPrimaryCategoryLabel,
  getAuthorDisplay,
} from "@/lib/display";
import { discoverContentPatterns } from "@/lib/intelligence/pattern-discovery";
import {
  getPerformanceIntelligenceData,
  type PostPerformanceIntelligence,
} from "@/lib/intelligence/performance-intelligence";
import { listPersistedRecommendations } from "@/lib/recommendations/generate-recommendations";
import {
  RecommendationsPanel,
  type AccountSignalReadiness,
} from "@/app/opportunities/recommendations-panel";

export const dynamic = "force-dynamic";

const MIN_RECURRING_COMMENTS = 2;

function postHasInsights(post: PostPerformanceIntelligence): boolean {
  return (
    post.discovery.views !== null ||
    post.discovery.reach !== null ||
    post.engagement.totalInteractions !== null ||
    post.engagement.likes !== null ||
    post.engagement.comments !== null ||
    post.resonance.saves !== null ||
    post.resonance.shares !== null
  );
}

// Read-only on page load (ZERO Gemini calls). Recommendations persist in the
// database and are generated only when the creator clicks "Generate Next Ideas".
export default async function OpportunitiesPage() {
  const scope = await getServerDataScope();
  const scopedIds = scope.scopedAccountIds;
  const instagramAccounts = scope.scopedAccounts.filter(
    (a) => a.platform === "instagram"
  );
  const now = new Date();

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
            include: {
              interaction: { select: { text: true, platform: true, authorName: true } },
            },
          },
        },
      },
    },
  });

  // Load all three independent signals + saved recommendations per scoped
  // Instagram account so real and demo accounts can never mix.
  const accountData = await Promise.all(
    instagramAccounts.map(async (account) => {
      const [demands, performanceContext, intel, persistedRecommendations] =
        await Promise.all([
          computeAudienceDemands(account.id),
          computePublishedPerformanceContext(account.id),
          getPerformanceIntelligenceData([account], {
            range: "all",
            accountId: account.id,
            now,
          }),
          listPersistedRecommendations(account.id),
        ]);

      const patterns = discoverContentPatterns(intel, { accountId: account.id });

      const savedDraftIds = Array.from(
        new Set(
          persistedRecommendations
            .map((r) => r.savedMasterContentId)
            .filter((id): id is string => Boolean(id))
        )
      );

      const existingSavedDraftRows =
        savedDraftIds.length > 0
          ? await db.masterContent.findMany({
              where: {
                accountId: account.id,
                id: { in: savedDraftIds },
              },
              select: { id: true },
            })
          : [];

      const recurringDemandCount = demands.filter(
        (d) => d.supportingCommentCount >= MIN_RECURRING_COMMENTS
      ).length;

      const verifiedPostsWithInsightsCount = intel.posts.filter(
        (p) => p.classification.verified && postHasInsights(p)
      ).length;

      const readiness: AccountSignalReadiness = {
        recurringDemandCount,
        totalDemandCount: demands.length,
        verifiedPostsCount: intel.classificationCoverage.verifiedCount,
        totalPostsCount: intel.classificationCoverage.totalPosts,
        verifiedPostsWithInsightsCount,
        attributedEnquiriesCount:
          intel.dimensionSummaries.business.totalAttributedLeads,
        postsWithEnquiriesCount:
          intel.dimensionSummaries.business.postsWithAttributedLeads,
        highIntentEnquiriesCount:
          intel.dimensionSummaries.business.highIntentLeadCount,
        steadyPatternsCount: patterns.whatsWorking.length,
      };

      return {
        account: { id: account.id, username: account.username },
        demands,
        performanceContext,
        persistedRecommendations,
        existingSavedDraftIds: existingSavedDraftRows.map((row) => row.id),
        readiness,
      };
    })
  );

  // Sum strictly separate signal counts for top-level readiness overview.
  // Each signal stays independent and is never merged into one opaque score.
  const combinedReadiness: AccountSignalReadiness = accountData.reduce(
    (acc, entry) => ({
      recurringDemandCount:
        acc.recurringDemandCount + entry.readiness.recurringDemandCount,
      totalDemandCount: acc.totalDemandCount + entry.readiness.totalDemandCount,
      verifiedPostsCount:
        acc.verifiedPostsCount + entry.readiness.verifiedPostsCount,
      totalPostsCount: acc.totalPostsCount + entry.readiness.totalPostsCount,
      verifiedPostsWithInsightsCount:
        acc.verifiedPostsWithInsightsCount +
        entry.readiness.verifiedPostsWithInsightsCount,
      attributedEnquiriesCount:
        acc.attributedEnquiriesCount + entry.readiness.attributedEnquiriesCount,
      postsWithEnquiriesCount:
        acc.postsWithEnquiriesCount + entry.readiness.postsWithEnquiriesCount,
      highIntentEnquiriesCount:
        acc.highIntentEnquiriesCount + entry.readiness.highIntentEnquiriesCount,
      steadyPatternsCount:
        acc.steadyPatternsCount + entry.readiness.steadyPatternsCount,
    }),
    {
      recurringDemandCount: 0,
      totalDemandCount: 0,
      verifiedPostsCount: 0,
      totalPostsCount: 0,
      verifiedPostsWithInsightsCount: 0,
      attributedEnquiriesCount: 0,
      postsWithEnquiriesCount: 0,
      highIntentEnquiriesCount: 0,
      steadyPatternsCount: 0,
    }
  );

  return (
    <div className="flex flex-col gap-10 min-w-0">
      <WorkspaceScopeBanner />

      {/* Page Header + 3 Independent Signal Readiness Cards */}
      <section className="flex flex-col gap-5 min-w-0">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">
            Next Content Ideas
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
            Grounded in three separate signals from your workspace: what your
            audience asks for in comments, how related past posts performed, and
            which posts brought real enquiries. Signals are never combined into
            one opaque score.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 min-w-0">
          <Card size="sm" className="min-w-0">
            <CardHeader className="gap-1 pb-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Signal 1 · Audience Demand
              </div>
              <CardTitle className="text-2xl font-semibold tabular-nums">
                {combinedReadiness.recurringDemandCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground leading-relaxed flex flex-col gap-1.5">
              <p>
                Recurring topic
                {combinedReadiness.recurringDemandCount === 1 ? "" : "s"} with 2+
                supporting comments
                {combinedReadiness.totalDemandCount >
                combinedReadiness.recurringDemandCount
                  ? ` (${combinedReadiness.totalDemandCount} total detected)`
                  : ""}
                .
              </p>
              <Badge
                variant="outline"
                className="w-fit whitespace-normal text-left h-auto py-0.5"
              >
                {combinedReadiness.recurringDemandCount >= 3
                  ? "Ready for idea synthesis"
                  : "Needs 3+ recurring topics"}
              </Badge>
            </CardContent>
          </Card>

          <Card size="sm" className="min-w-0">
            <CardHeader className="gap-1 pb-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Signal 2 · Content Performance &amp; Patterns
              </div>
              <CardTitle className="text-2xl font-semibold tabular-nums">
                {combinedReadiness.verifiedPostsWithInsightsCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground leading-relaxed flex flex-col gap-1.5">
              <p>
                Verified Reels/posts with Insights ·{" "}
                <span className="font-medium text-foreground tabular-nums">
                  {combinedReadiness.verifiedPostsCount}/
                  {combinedReadiness.totalPostsCount} confirmed
                </span>{" "}
                tags
                {combinedReadiness.steadyPatternsCount > 0
                  ? ` · ${combinedReadiness.steadyPatternsCount} pattern${combinedReadiness.steadyPatternsCount === 1 ? "" : "s"}`
                  : ""}
                .
              </p>
              <Link
                href="/analytics?tab=intelligence"
                className="underline underline-offset-2 text-foreground w-fit"
              >
                Review Past Post Performance →
              </Link>
            </CardContent>
          </Card>

          <Card size="sm" className="min-w-0">
            <CardHeader className="gap-1 pb-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Signal 3 · Business Enquiries
              </div>
              <CardTitle className="text-2xl font-semibold tabular-nums">
                {combinedReadiness.attributedEnquiriesCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground leading-relaxed flex flex-col gap-1.5">
              <p>
                Real comment-originated enquir
                {combinedReadiness.attributedEnquiriesCount === 1 ? "y" : "ies"}{" "}
                attributed across {combinedReadiness.postsWithEnquiriesCount} past
                post{combinedReadiness.postsWithEnquiriesCount === 1 ? "" : "s"}
                {combinedReadiness.highIntentEnquiriesCount > 0
                  ? ` (${combinedReadiness.highIntentEnquiriesCount} high-intent)`
                  : ""}
                .
              </p>
              <span className="text-[11px]">
                Tracked separately from views, likes, and saves.
              </span>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6 min-w-0">
          {accountData.length === 0 && (
            <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground flex flex-wrap items-center justify-between gap-3">
              <span>No Instagram account connected in this workspace yet.</span>
              <Link href="/accounts" className="underline underline-offset-2 text-foreground font-medium">
                Go to Instagram Setup →
              </Link>
            </div>
          )}
          {accountData.map((entry) => (
            <RecommendationsPanel
              key={entry.account.id}
              accountId={entry.account.id}
              accountUsername={entry.account.username}
              initialRecommendations={entry.persistedRecommendations}
              existingSavedDraftIds={entry.existingSavedDraftIds}
              readiness={entry.readiness}
            />
          ))}
        </div>
      </section>

      {/* Audience Demand (Deterministic Evidence View) */}
      <section className="flex flex-col gap-6 min-w-0">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold tracking-[-0.01em]">Audience Demand</h2>
          <p className="text-sm text-muted-foreground">
            Ranked from recurring questions and requests in your real audience
            comments, alongside a separate snapshot of past post performance.
          </p>
        </div>
        {accountData.every(({ demands }) => demands.length === 0) && (
          <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground flex flex-wrap items-center justify-between gap-3">
            <span>No audience demands detected yet — sync and analyze comments first.</span>
            <div className="flex flex-wrap gap-3 text-xs font-medium text-foreground">
              <Link href="/accounts" className="underline underline-offset-2">
                Go to Instagram Setup →
              </Link>
              <Link href="/today" className="underline underline-offset-2">
                Analyze Comments in Today →
              </Link>
            </div>
          </div>
        )}
        {accountData.map(({ account, demands, performanceContext }) => (
          <div key={account.id} className="flex flex-col gap-3 min-w-0">
            {(demands.length > 0 ||
              performanceContext.linkedPostsWithMetricsCount > 0) && (
              <h3 className="text-sm font-medium text-muted-foreground">
                @{account.username}
              </h3>
            )}
            <PublishedPerformanceContextPanel
              username={account.username}
              context={performanceContext}
            />
            {demands.map((demand) => (
              <AudienceDemandCard
                key={demand.key}
                demand={demand}
                accountId={account.id}
              />
            ))}
          </div>
        ))}
      </section>

      {/* Content Opportunities (Preserved Legacy Evidence View) */}
      <section className="flex flex-col gap-6 min-w-0">
        <h2 className="text-xl font-semibold tracking-[-0.01em]">Topic Signals</h2>
        {opportunities.length === 0 && (
          <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground flex flex-wrap items-center justify-between gap-3">
            <span>No topic signals detected yet — sync and analyze comments first.</span>
            <div className="flex flex-wrap gap-3 text-xs font-medium text-foreground">
              <Link href="/accounts" className="underline underline-offset-2">
                Go to Instagram Setup →
              </Link>
              <Link href="/today" className="underline underline-offset-2">
                Analyze Comments in Today →
              </Link>
            </div>
          </div>
        )}
        {opportunities.map((opp) => {
          const evidence = opp.clusters.flatMap((c) => c.members);
          return (
            <Card key={opp.id} className="min-w-0">
              <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
                <CardTitle className="break-words min-w-0">{opp.title}</CardTitle>
                <span className="text-2xl font-semibold tabular-nums shrink-0">
                  {opp.totalScore}
                </span>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 min-w-0">
                <div className="flex gap-2 flex-wrap text-xs">
                  <Badge variant="outline">demand {opp.demandScore}</Badge>
                  <Badge variant="outline">recency {opp.recencyScore}</Badge>
                  <Badge variant="outline">
                    cross-platform {opp.crossPlatformScore}
                  </Badge>
                  <Badge variant="outline">
                    engagement {opp.engagementScore}
                  </Badge>
                  <Badge variant="outline">
                    content gap {opp.contentGapScore}
                  </Badge>
                  <Badge variant="outline">
                    business relevance {opp.businessRelevanceScore}
                  </Badge>
                  {opp.alreadyCoveredPenalty > 0 && (
                    <Badge variant="destructive">
                      -{opp.alreadyCoveredPenalty} already covered
                    </Badge>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground mb-1">
                    {evidence.length} supporting comments
                  </div>
                  <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                    {evidence.slice(0, 10).map((m) => (
                      <div
                        key={m.id}
                        className="text-sm flex flex-wrap sm:flex-nowrap items-start gap-2 min-w-0"
                      >
                        <Badge variant="outline" className="shrink-0">
                          {formatPlatformLabel(m.interaction.platform) || m.interaction.platform}
                        </Badge>
                        <span className="break-words min-w-0">
                          {m.interaction.text}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>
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
    <Card size="sm" className="bg-surface-low min-w-0">
      <CardContent className="pt-3 pb-3 min-w-0">
        <details open={linkedPostsWithMetricsCount > 0}>
          <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-semibold text-foreground">
                Past Post Performance Summary (Separate Signal)
              </span>
              <Badge
                variant="outline"
                className="font-mono whitespace-normal text-left h-auto py-0.5 max-w-full break-words"
              >
                @{username} · {linkedPostsWithMetricsCount} linked post
                {linkedPostsWithMetricsCount === 1 ? "" : "s"}
              </Badge>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Separate from Audience Demand — views and reach do not override
              comment demand
            </span>
          </summary>

          <div className="mt-3 flex flex-col gap-3 border-t pt-3 text-xs min-w-0">
            {linkedPostsWithMetricsCount === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                <span>
                  No linked published posts with Insights stats yet for @
                  {username}.
                </span>
                <Link
                  href="/analytics?tab=reconcile&range=all"
                  className="underline underline-offset-2 text-foreground"
                >
                  Link Posts to Scripts →
                </Link>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-lg border border-border bg-card p-2.5 min-w-0">
                    <div className="text-muted-foreground">Baseline Avg Views</div>
                    <div className="font-mono font-semibold text-sm tabular-nums">
                      {formatMetricNum(baseline.avgViews)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-card p-2.5 min-w-0">
                    <div className="text-muted-foreground">Median Engagement Rate</div>
                    <div className="font-mono font-semibold text-sm tabular-nums">
                      {formatMetricPct(baseline.medianErByReach)}
                    </div>
                    <div className="text-[10px] text-muted-foreground">by reach</div>
                  </div>
                  <div className="rounded-lg border border-border bg-card p-2.5 min-w-0">
                    <div className="text-muted-foreground">Median Save Rate</div>
                    <div className="font-mono font-semibold text-sm tabular-nums">
                      {formatMetricPct(baseline.medianSaveRateByReach, 2)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-card p-2.5 min-w-0">
                    <div className="text-muted-foreground">Business Enquiries</div>
                    <div className="font-mono font-semibold text-sm tabular-nums">
                      {baseline.totalAttributedLeads}
                    </div>
                  </div>
                </div>

                {byPillar.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <div className="font-medium text-muted-foreground">
                      Top Main Topics
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {byPillar.slice(0, 4).map((p) => (
                        <Badge
                          key={p.pillar}
                          variant="secondary"
                          className="font-normal max-w-full whitespace-normal text-left h-auto py-1 break-words"
                        >
                          {p.pillar}: {p.postCount} post
                          {p.postCount === 1 ? "" : "s"} ·{" "}
                          {formatMetricNum(p.avgViews)} avg views ·{" "}
                          {formatMetricPct(p.medianErByReach)} Engagement Rate · {p.leadCount}{" "}
                          enquir{p.leadCount === 1 ? "y" : "ies"}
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
                          className="rounded-lg border border-border bg-card px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 min-w-0"
                        >
                          <span className="text-xs font-medium text-foreground break-words">
                            {formatDemandSlugLabel(d.demandKey)}
                          </span>
                          <span className="text-muted-foreground break-words">
                            {d.summaryText}
                          </span>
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

function AudienceDemandCard({
  demand,
  accountId,
}: {
  demand: AudienceDemand;
  accountId: string;
}) {
  const studioHref = `/studio/new?topic=${encodeURIComponent(demand.label)}&accountId=${encodeURIComponent(accountId)}`;
  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
        <CardTitle className="break-words min-w-0">{demand.label}</CardTitle>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Badge variant="secondary" className="tabular-nums">
            Demand {demand.demandScore}
          </Badge>
          <Link
            href={studioHref}
            className={buttonVariants({ size: "sm", variant: "outline" })}
          >
            Draft in Studio
          </Link>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 min-w-0">
        <div className="flex gap-2 flex-wrap text-xs">
          <Badge variant="outline">{demand.supportingCommentCount} comments</Badge>
          <Badge variant="outline">{demand.uniqueAudienceCount} unique people</Badge>
          <Badge variant="outline">{demand.sourcePostCount} source posts</Badge>
          <Badge variant="outline">recency {demand.recencySignal}</Badge>
          <Badge variant="outline">
            business relevance {demand.businessRelevance}
          </Badge>
        </div>
        <div className="flex gap-1 flex-wrap text-xs">
          {Object.entries(demand.intentBreakdown).map(([category, count]) => (
            <Badge
              key={category}
              variant="secondary"
              className="whitespace-normal text-left h-auto py-0.5"
            >
              {formatPrimaryCategoryLabel(category)} × {count}
            </Badge>
          ))}
        </div>
        <div className="rounded-lg bg-surface-low border border-border/70 p-3 min-w-0">
          <div className="text-xs font-medium text-muted-foreground mb-2">
            Representative comments
          </div>
          <div className="flex flex-col gap-2">
            {demand.representativeComments.map((c) => (
              <div
                key={c.interactionId}
                className="text-sm flex flex-wrap sm:flex-nowrap items-start gap-2 min-w-0"
              >
                <Badge variant="outline" className="shrink-0">
                  {getAuthorDisplay({ authorUsername: c.authorUsername })}
                </Badge>
                <span className="break-words min-w-0">{c.text}</span>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
