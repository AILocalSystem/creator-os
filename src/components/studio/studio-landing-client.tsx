"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarClock,
  Clock,
  FileText,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CalendarDisplayStateBadge,
  ReviewStatusBadge,
  ScriptPackageOriginBadge,
  SourceKindBadge,
} from "@/components/studio/studio-status-badges";
import { restoreMasterContentAction } from "@/app/studio/calendar/actions";
import { getCalendarDisplayState } from "@/lib/calendar/lifecycle";
import {
  DEFAULT_CREATOR_TIMEZONE,
  formatZonedDateTime,
} from "@/lib/calendar/timezone";
import {
  PLANNER_FORMAT_LABELS,
  STUDIO_LANGUAGE_LABELS,
  STUDIO_TONE_LABELS,
} from "@/lib/studio/constants";
import type { StudioContentItem } from "@/lib/studio/schema";

type StatusBucket = "all" | "ideas" | "scripted" | "approved" | "planned" | "archived";
type SourceFilter = "all" | "recommendation" | "manual";

function isArchivedItem(item: StudioContentItem): boolean {
  return item.status === "rejected";
}

function isSavedIdea(item: StudioContentItem): boolean {
  return item.status === "idea" && !item.scriptPackage;
}

function isApprovedItem(item: StudioContentItem): boolean {
  return (
    !isArchivedItem(item) &&
    (item.reviewStatus === "approved" ||
      item.status === "ready" ||
      item.status === "scheduled")
  );
}

function isPlannedItem(item: StudioContentItem): boolean {
  return !isArchivedItem(item) && item.plannedFor !== null;
}

function matchesStatusBucket(item: StudioContentItem, bucket: StatusBucket): boolean {
  if (bucket === "archived") return isArchivedItem(item);
  if (isArchivedItem(item)) return false;
  if (bucket === "all") return true;
  if (bucket === "ideas") return isSavedIdea(item);
  if (bucket === "approved") return isApprovedItem(item);
  if (bucket === "planned") return isPlannedItem(item);
  return Boolean(item.scriptPackage) && !isApprovedItem(item);
}

function formatUtcDateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function StudioLandingClient({
  items,
  accountUsernames,
  hasAccountsInScope,
  mode,
}: {
  items: StudioContentItem[];
  accountUsernames: Record<string, string>;
  hasAccountsInScope: boolean;
  mode: "real" | "demo";
}) {
  const router = useRouter();
  const [statusBucket, setStatusBucket] = useState<StatusBucket>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [pillarFilter, setPillarFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const counts = useMemo(() => {
    let all = 0;
    let ideas = 0;
    let scripted = 0;
    let approved = 0;
    let planned = 0;
    let archived = 0;
    for (const item of items) {
      if (isArchivedItem(item)) {
        archived += 1;
        continue;
      }
      all += 1;
      if (item.plannedFor !== null) {
        planned += 1;
      }
      if (isSavedIdea(item)) {
        ideas += 1;
      } else if (isApprovedItem(item)) {
        approved += 1;
      } else if (item.scriptPackage) {
        scripted += 1;
      }
    }
    return { all, ideas, scripted, approved, planned, archived };
  }, [items]);

  const availablePillars = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      const pillar = item.contentPillar?.trim();
      if (pillar) set.add(pillar);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items]);

  const filteredItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (!matchesStatusBucket(item, statusBucket)) return false;
      if (sourceFilter !== "all" && item.sourceKind !== sourceFilter) return false;
      if (pillarFilter !== "all" && (item.contentPillar?.trim() ?? "") !== pillarFilter) {
        return false;
      }
      if (!needle) return true;
      const haystack = [
        item.title,
        item.topic,
        item.contentPillar,
        item.coreIdea,
        item.sourceContext?.topic,
        item.sourceContext?.evidenceBasis,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [items, statusBucket, sourceFilter, pillarFilter, query]);

  const hasActiveFilters =
    statusBucket !== "all" ||
    sourceFilter !== "all" ||
    pillarFilter !== "all" ||
    query.trim().length > 0;

  if (!hasAccountsInScope) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            {mode === "demo"
              ? "No demo accounts available in this view"
              : "No connected Instagram account in this workspace view"}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>
            {mode === "demo"
              ? "Seeded demo data is unavailable. Switch to Real Account mode or seed the demo workspace to start scripting."
              : "Connect an Instagram account first so Content Studio drafts and audience demand stay scoped to your channel."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/accounts">
              <Button size="sm">Go to Accounts</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (items.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No Content Studio drafts yet</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm text-muted-foreground">
          <p>
            Turn audience demand from Recommended Next Videos into a timed Talking-Head Reel script, or start from a manual topic.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/studio/new?mode=manual">
              <Button size="sm">
                <Plus />
                New Manual Topic
              </Button>
            </Link>
            <Link href="/opportunities">
              <Button size="sm" variant="outline">
                <Sparkles />
                Explore Recommendations
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  async function handleRestoreDraft(itemId: string) {
    setRestoreError(null);
    setRestoringId(itemId);
    try {
      const res = await restoreMasterContentAction({ masterContentId: itemId });
      if (!res.ok) {
        setRestoreError(res.error);
        return;
      }
      router.refresh();
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : "Failed to restore draft");
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {restoreError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-xs text-destructive"
        >
          {restoreError}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            value={statusBucket}
            onValueChange={(value) => {
              if (
                value === "all" ||
                value === "ideas" ||
                value === "scripted" ||
                value === "approved" ||
                value === "planned" ||
                value === "archived"
              ) {
                setStatusBucket(value);
              }
            }}
          >
            <TabsList className="flex-wrap h-auto">
              <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
              <TabsTrigger value="ideas">Saved Ideas ({counts.ideas})</TabsTrigger>
              <TabsTrigger value="scripted">Scripted ({counts.scripted})</TabsTrigger>
              <TabsTrigger value="approved">Approved ({counts.approved})</TabsTrigger>
              <TabsTrigger value="planned">Scheduled / Planned ({counts.planned})</TabsTrigger>
              <TabsTrigger value="archived">Archived ({counts.archived})</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">{counts.ideas} ideas ready to script</Badge>
            <Badge variant="outline">{counts.scripted} in review</Badge>
            <Badge variant="outline">{counts.approved} approved</Badge>
            <Badge variant="outline">{counts.planned} planned</Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-56 max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search title, topic, or pillar…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8"
            />
          </div>

          <Select
            value={sourceFilter}
            onValueChange={(v) => {
              if (v === "all" || v === "recommendation" || v === "manual") {
                setSourceFilter(v);
              }
            }}
          >
            <SelectTrigger className="w-52">
              <SelectValue>
                {(v: string | null) =>
                  v === "recommendation"
                    ? "From Recommendation"
                    : v === "manual"
                    ? "Manual Topic"
                    : "All sources"
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sources</SelectItem>
              <SelectItem value="recommendation">From Recommendation</SelectItem>
              <SelectItem value="manual">Manual Topic</SelectItem>
            </SelectContent>
          </Select>

          {availablePillars.length > 0 && (
            <Select
              value={pillarFilter}
              onValueChange={(v) => {
                if (v) setPillarFilter(v);
              }}
            >
              <SelectTrigger className="w-48">
                <SelectValue>
                  {(v: string | null) => (v && v !== "all" ? v : "All pillars")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All pillars</SelectItem>
                {availablePillars.map((pillar) => (
                  <SelectItem key={pillar} value={pillar}>
                    {pillar}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {hasActiveFilters && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setStatusBucket("all");
                setSourceFilter("all");
                setPillarFilter("all");
                setQuery("");
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-6 text-sm text-muted-foreground">
            <span>No Content Studio drafts match your current filters.</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setStatusBucket("all");
                setSourceFilter("all");
                setPillarFilter("all");
                setQuery("");
              }}
            >
              Clear filters
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredItems.map((item) => {
            const ideaOnly = isSavedIdea(item);
            const archived = isArchivedItem(item);
            const username = accountUsernames[item.accountId];
            const displayState = getCalendarDisplayState({
              status: item.status,
              reviewStatus: item.reviewStatus,
              reviewedAt: item.reviewedAt,
              plannedFor: item.plannedFor,
            });
            const plannedLabel = item.plannedFor
              ? formatZonedDateTime(
                  item.plannedFor,
                  item.plannedTimezone ?? DEFAULT_CREATOR_TIMEZONE
                )
              : null;
            const totalEvidenceComments =
              item.sourceContext?.evidence.reduce(
                (acc, ev) => acc + ev.supportingCommentCount,
                0
              ) ?? 0;

            return (
              <Card key={item.id} className="flex flex-col justify-between">
                <CardHeader className="gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <CalendarDisplayStateBadge displayState={displayState} />
                      <SourceKindBadge sourceKind={item.sourceKind} />
                      <ScriptPackageOriginBadge item={item} />
                      {!ideaOnly && !archived && (
                        <ReviewStatusBadge reviewStatus={item.reviewStatus} />
                      )}
                    </div>
                    {username && (
                      <span className="text-xs text-muted-foreground font-mono">
                        @{username}
                      </span>
                    )}
                  </div>

                  <CardTitle className="text-base">
                    <Link
                      href={`/studio/${item.id}`}
                      className="hover:underline underline-offset-4"
                    >
                      {item.title}
                    </Link>
                  </CardTitle>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="outline">{PLANNER_FORMAT_LABELS[item.format]}</Badge>
                    {item.contentPillar && (
                      <Badge variant="outline">{item.contentPillar}</Badge>
                    )}
                    {item.seriesOrCampaign && (
                      <Badge variant="secondary">{item.seriesOrCampaign}</Badge>
                    )}
                    {plannedLabel && (
                      <Badge variant="outline" className="font-mono gap-1">
                        <CalendarClock className="size-3" />
                        {plannedLabel}
                      </Badge>
                    )}
                    <span>{STUDIO_LANGUAGE_LABELS[item.brief.language]}</span>
                    <span>·</span>
                    <span>{STUDIO_TONE_LABELS[item.brief.tone]}</span>
                    <span>·</span>
                    <span>Updated {formatUtcDateLabel(item.updatedAt)}</span>
                  </div>
                </CardHeader>

                <CardContent className="flex flex-col gap-3">
                  {item.sourceKind === "recommendation" && item.sourceContext && (
                    <div className="rounded-md bg-muted p-3 text-xs flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                        <span className="font-medium text-foreground">
                          Pinned Audience Evidence
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.sourceContext.demandStrength !== null &&
                            item.sourceContext.demandStrength !== undefined && (
                              <Badge variant="outline">
                                demand {item.sourceContext.demandStrength}
                              </Badge>
                            )}
                          {item.sourceContext.businessRelevance !== null &&
                            item.sourceContext.businessRelevance !== undefined && (
                              <Badge variant="outline">
                                relevance {item.sourceContext.businessRelevance}
                              </Badge>
                            )}
                          {totalEvidenceComments > 0 && (
                            <Badge variant="outline">
                              {totalEvidenceComments} comments
                            </Badge>
                          )}
                        </div>
                      </div>
                      {item.sourceContext.evidenceBasis && (
                        <p className="text-muted-foreground line-clamp-2">
                          {item.sourceContext.evidenceBasis}
                        </p>
                      )}
                    </div>
                  )}

                  {ideaOnly ? (
                    <div className="rounded-md border border-dashed p-3 text-xs flex flex-col gap-1">
                      <div className="font-medium text-foreground">
                        Idea brief captured — script not generated yet
                      </div>
                      {item.hook ? (
                        <p className="text-muted-foreground line-clamp-2">
                          {item.sourceKind === "recommendation"
                            ? `Suggested hook: “${item.hook}”`
                            : item.hook}
                        </p>
                      ) : item.coreIdea ? (
                        <p className="text-muted-foreground line-clamp-2">
                          {item.coreIdea}
                        </p>
                      ) : (
                        <p className="text-muted-foreground">
                          Open in Studio to generate a 6-section Talking-Head Reel script &amp; captions.
                        </p>
                      )}
                    </div>
                  ) : (
                    item.scriptPackage && (
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground font-mono">
                          <span className="inline-flex items-center gap-1">
                            <FileText className="size-3.5" />
                            {item.scriptPackage.sections.length} sections
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3.5" />
                            {item.scriptPackage.totalDurationSec}s / {item.brief.targetDurationSec}s target
                          </span>
                          <span>{item.scriptPackage.wordCount} words</span>
                        </div>
                        {item.scriptPackage.durationWarning && (
                          <p className="text-xs text-amber-700 dark:text-amber-300">
                            {item.scriptPackage.durationWarning}
                          </p>
                        )}
                        <div className="border-l-2 border-indigo-600 pl-2.5 text-xs text-muted-foreground line-clamp-2 dark:border-indigo-400">
                          <span className="font-medium text-foreground">Hook: </span>
                          {item.scriptPackage.sections[0]?.text}
                        </div>
                      </div>
                    )
                  )}
                </CardContent>

                <CardFooter className="justify-between gap-2 py-3">
                  <span className="text-xs text-muted-foreground">
                    {archived
                      ? "Archived draft — restore to resume active planning"
                      : ideaOnly
                      ? "Ready for script generation"
                      : item.publishingAssets
                      ? `${item.publishingAssets.hashtags.length} hashtags · ${item.publishingAssets.keywords.length} keywords`
                      : "Script package ready"}
                  </span>
                  <div className="flex items-center gap-2">
                    {archived && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={restoringId === item.id}
                        onClick={() => void handleRestoreDraft(item.id)}
                      >
                        {restoringId === item.id ? (
                          <>
                            <Loader2 className="animate-spin" />
                            Restoring…
                          </>
                        ) : (
                          <>
                            <RotateCcw />
                            Restore Draft
                          </>
                        )}
                      </Button>
                    )}
                    <Link href={`/studio/${item.id}`}>
                      <Button size="sm" variant={ideaOnly && !archived ? "default" : "outline"}>
                        {ideaOnly && !archived ? "Open & Generate Script" : "Open in Studio"}
                        <ArrowRight />
                      </Button>
                    </Link>
                  </div>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
