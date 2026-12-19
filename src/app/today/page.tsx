import Link from "next/link";
import {
  getActionCenterData,
  type ActionCenterLeadFilter,
} from "@/lib/action-center/get-action-center-data";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { LeadCard } from "@/components/lead-card";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { AnalyzeCommentsTrigger } from "@/components/analyze-comments-modal";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { getAccountAnalysisCounts } from "@/lib/ai/run-analysis-batch";
import {
  formatCommunityStateLabel,
  formatIstTimestamp,
  formatPlatformLabel,
  getAuthorDisplay,
} from "@/lib/display";

export const dynamic = "force-dynamic";

function parseEnquiriesFilter(value: string | string[] | undefined): ActionCenterLeadFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === "contacted") return "contacted";
  if (raw === "all") return "all";
  return "active";
}

// Primary actionable dashboard (spec §9-17 of Phase 4.5). Every number here
// comes from getActionCenterData() querying real tables — nothing hard-coded.
export default async function TodayPage(props: PageProps<"/today">) {
  const [searchParams, scope] = await Promise.all([props.searchParams, getServerDataScope()]);
  const leadFilter = parseEnquiriesFilter(searchParams.enquiries);
  const realInstagram =
    scope.mode === "real"
      ? scope.scopedAccounts.find((a) => a.platform === "instagram") ?? null
      : null;

  const [
    {
      business,
      community,
      content,
      attention,
      counts,
      activeBusinessCount,
      contactedCount,
      allBusinessCount,
    },
    analysisCounts,
  ] = await Promise.all([
    getActionCenterData({ accountIds: scope.scopedAccountIds, leadFilter }),
    realInstagram ? getAccountAnalysisCounts(realInstagram.id) : Promise.resolve(null),
  ]);

  const enquiryTabs: Array<{
    key: ActionCenterLeadFilter;
    label: string;
    count: number;
    href: string;
  }> = [
    { key: "active", label: "Needs Reply", count: activeBusinessCount, href: "/today#enquiries" },
    {
      key: "contacted",
      label: "Contacted",
      count: contactedCount,
      href: "/today?enquiries=contacted#enquiries",
    },
    { key: "all", label: "All", count: allBusinessCount, href: "/today?enquiries=all#enquiries" },
  ];

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-5">
        <WorkspaceScopeBanner />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-[-0.02em]">Today</h1>
            <p className="text-sm text-muted-foreground">
              {counts.business} potential clients · {counts.teaching} teaching inquiries · {counts.webinar} webinar inquiries ·{" "}
              {counts.meaningfulCommunity} community members · {counts.contentOpportunities} strong content ideas ·{" "}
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

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border bg-card px-4 py-3 flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Potential Clients</span>
            <span className="font-mono text-2xl font-semibold tabular-nums text-foreground">
              {counts.business}
            </span>
          </div>
          <div className="rounded-xl border border-border bg-card px-4 py-3 flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Community</span>
            <span className="font-mono text-2xl font-semibold tabular-nums text-foreground">
              {counts.meaningfulCommunity}
            </span>
          </div>
          <div className="rounded-xl border border-border bg-card px-4 py-3 flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Content Ideas</span>
            <span className="font-mono text-2xl font-semibold tabular-nums text-foreground">
              {counts.contentOpportunities}
            </span>
          </div>
          <div className="rounded-xl border border-border bg-card px-4 py-3 flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Needs Attention</span>
            <span className="font-mono text-2xl font-semibold tabular-nums text-foreground">
              {attention.length}
            </span>
          </div>
        </div>
      </div>

      <section id="enquiries" className="flex flex-col gap-3 scroll-mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.01em]">🔥 Business Enquiries</h2>
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-0.5">
            {enquiryTabs.map((tab) => {
              const isActive = leadFilter === tab.key;
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  className={buttonVariants({
                    size: "xs",
                    variant: isActive ? "outline" : "ghost",
                  })}
                >
                  <span>{tab.label}</span>
                  <Badge
                    variant={isActive ? "default" : "secondary"}
                    className="ml-0.5 font-mono text-[10px] h-4 px-1.5"
                  >
                    {tab.count}
                  </Badge>
                </Link>
              );
            })}
          </div>
        </div>
        {business.length === 0 && (
          <div className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            <span>
              {leadFilter === "contacted"
                ? "No contacted enquiries yet."
                : leadFilter === "all"
                  ? "No business enquiries detected yet."
                  : "No enquiries waiting for a reply right now."}
            </span>
            {leadFilter === "active" && allBusinessCount > 0 ? (
              <Link href="/today?enquiries=all#enquiries" className="underline text-foreground">
                View all {allBusinessCount} enquiries →
              </Link>
            ) : (
              <Link href="/accounts" className="underline text-foreground">
                Sync &amp; analyze comments in Instagram →
              </Link>
            )}
          </div>
        )}
        {business.map((lead) => (
          <LeadCard key={lead.id} lead={lead} />
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">💬 Community</h2>
        {community.length === 0 && (
          <div className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            <span>No recurring community members detected yet.</span>
            <Link href="/accounts" className="underline text-foreground">
              Sync comments in Instagram →
            </Link>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {community.map((c) => (
            <Card key={c.id}>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-sm">{getAuthorDisplay({ authorUsername: c.username })}</CardTitle>
                <Badge variant="secondary">{formatCommunityStateLabel(c.state)}</Badge>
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
        {content.length === 0 && (
          <div className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            <span>No content opportunities detected yet.</span>
            <Link href="/opportunities" className="underline text-foreground">
              Explore Next Content Ideas →
            </Link>
          </div>
        )}
        {content.map((c) => (
          <Card key={c.id}>
            <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">{c.title}</CardTitle>
              <Badge variant="secondary" className="tabular-nums">
                Priority {c.totalScore}
              </Badge>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                <span>{c.evidenceCount} supporting comments</span>
                <span>·</span>
                <span>{c.platforms.map((p) => formatPlatformLabel(p) || p).join(", ")}</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {c.topComments.map((tc, i) => (
                  <div
                    key={i}
                    className="text-sm flex items-center gap-2 rounded-lg bg-surface-low px-3 py-2 border border-border/60"
                  >
                    <Badge variant="outline" className="shrink-0">
                      {formatPlatformLabel(tc.platform) || tc.platform}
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
        {attention.length === 0 && (
          <p className="text-sm text-muted-foreground">Nothing needs attention right now.</p>
        )}
        {attention.map((a, i) => {
          const isPartial = a.reason.toLowerCase().includes("partial");
          const formattedTimestamp = formatIstTimestamp(a.timestamp);
          const actionLink =
            a.kind === "sync_failed" || a.kind === "analysis_failed"
              ? { href: "/accounts", label: "Check Instagram connection →" }
              : { href: "/comments?status=analyzed", label: "Review in Comments →" };

          return (
            <div key={i} className="rounded-xl border border-border bg-card p-4 flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant={isPartial ? "warning" : "destructive"}>
                  {a.reason}
                </Badge>
                {a.platform && (
                  <Badge variant="outline">
                    {formatPlatformLabel(a.platform) || a.platform}
                  </Badge>
                )}
                {a.author && <span>{a.author}</span>}
                {formattedTimestamp && <span className="ml-auto font-mono">{formattedTimestamp}</span>}
              </div>
              <p className="text-sm break-words">{a.text}</p>
              <div>
                <Link href={actionLink.href} className="text-xs underline underline-offset-2 text-muted-foreground hover:text-foreground">
                  {actionLink.label}
                </Link>
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
