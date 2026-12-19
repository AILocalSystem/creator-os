"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Link2,
  Plus,
  ShieldAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AgendaListView } from "@/components/calendar/agenda-list-view";
import {
  CalendarToolbar,
  type CalendarToolbarFilters,
} from "@/components/calendar/calendar-toolbar";
import { MonthlyCalendarGrid } from "@/components/calendar/monthly-calendar-grid";
import {
  PlanSlotDialog,
  type PlanSlotSuccessPayload,
} from "@/components/calendar/plan-slot-dialog";
import { PlanningQueuesRail } from "@/components/calendar/planning-queues-rail";
import { QuickIdeaDialog } from "@/components/calendar/quick-idea-dialog";
import { SlotInspectorDrawer } from "@/components/calendar/slot-inspector-drawer";
import { WeeklyCalendarGrid } from "@/components/calendar/weekly-calendar-grid";
import type {
  CalendarAccountOption,
  CalendarViewMode,
  CalendarWorkspaceData,
  CalendarWorkspaceItem,
} from "@/lib/calendar/queries";
import { PLANNER_FORMAT_LABELS } from "@/lib/studio/constants";
import type { StudioContentItem } from "@/lib/studio/schema";

export function CalendarWorkspace({
  initialData,
  scopedAccounts,
}: {
  initialData: CalendarWorkspaceData;
  scopedAccounts: CalendarAccountOption[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [planningItem, setPlanningItem] = useState<StudioContentItem | null>(null);
  const [planningInitialDateKey, setPlanningInitialDateKey] = useState<string | null>(null);
  const [isPlanDialogOpen, setIsPlanDialogOpen] = useState(false);

  const [isQuickIdeaOpen, setIsQuickIdeaOpen] = useState(false);
  const [quickIdeaDateKey, setQuickIdeaDateKey] = useState<string | null>(null);

  const [showInsightsPanel, setShowInsightsPanel] = useState(true);
  const [statusNotice, setStatusNotice] = useState<{
    tone: "success" | "warning";
    message: string;
  } | null>(null);

  const filters: CalendarToolbarFilters = useMemo(
    () => ({
      status: searchParams.get("status") ?? "all",
      format: searchParams.get("format") ?? "all",
      pillar: searchParams.get("pillar") ?? "all",
      accountId: searchParams.get("accountId") ?? "all",
      q: searchParams.get("q") ?? "",
      archived:
        searchParams.get("archived") === "1" ||
        searchParams.get("archived") === "true" ||
        searchParams.get("status") === "rejected",
    }),
    [searchParams]
  );

  const accountUsernames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const acct of initialData.filterOptions.accounts) {
      map[acct.id] = acct.username;
    }
    for (const acct of scopedAccounts) {
      map[acct.id] = acct.username;
    }
    return map;
  }, [initialData.filterOptions.accounts, scopedAccounts]);

  const selectedItem = useMemo(() => {
    if (!selectedItemId) return null;
    return (
      initialData.items.find((i) => i.id === selectedItemId) ??
      initialData.archivedItems.find((i) => i.id === selectedItemId) ??
      null
    );
  }, [selectedItemId, initialData.items, initialData.archivedItems]);

  const updateUrlParams = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, val] of Object.entries(updates)) {
        if (val === null || val === "" || val === "all") {
          next.delete(key);
        } else {
          next.set(key, val);
        }
      }
      const qs = next.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const handleChangeView = useCallback(
    (nextView: CalendarViewMode) => {
      updateUrlParams({ view: nextView === "month" ? null : nextView });
    },
    [updateUrlParams]
  );

  const handleNavigateDate = useCallback(
    (nextDateKey: string) => {
      updateUrlParams({
        date: nextDateKey === initialData.todayDateKey ? null : nextDateKey,
      });
    },
    [initialData.todayDateKey, updateUrlParams]
  );

  const handleChangeFilters = useCallback(
    (patch: Partial<CalendarToolbarFilters>) => {
      const updates: Record<string, string | null> = {};
      if (patch.status !== undefined) {
        updates.status = patch.status === "all" ? null : patch.status;
      }
      if (patch.format !== undefined) {
        updates.format = patch.format === "all" ? null : patch.format;
      }
      if (patch.pillar !== undefined) {
        updates.pillar = patch.pillar === "all" ? null : patch.pillar;
      }
      if (patch.accountId !== undefined) {
        updates.accountId = patch.accountId === "all" ? null : patch.accountId;
      }
      if (patch.q !== undefined) {
        updates.q = patch.q.trim() ? patch.q : null;
      }
      if (patch.archived !== undefined) {
        updates.archived = patch.archived ? "1" : null;
        if (!patch.archived && filters.status === "rejected") {
          updates.status = null;
        }
      }
      updateUrlParams(updates);
    },
    [filters.status, updateUrlParams]
  );

  const handleResetFilters = useCallback(() => {
    updateUrlParams({
      status: null,
      format: null,
      pillar: null,
      accountId: null,
      q: null,
      archived: null,
    });
  }, [updateUrlParams]);

  function openPlanDialogFor(item: StudioContentItem, dateKey?: string | null) {
    setPlanningItem(item);
    setPlanningInitialDateKey(dateKey ?? null);
    setIsPlanDialogOpen(true);
  }

  function openQuickIdeaForDate(dateKey: string | null) {
    setQuickIdeaDateKey(dateKey);
    setIsQuickIdeaOpen(true);
  }

  function handlePlanSuccess(result: PlanSlotSuccessPayload) {
    const conflictNote =
      result.conflicts.length > 0
        ? ` (${result.conflicts.length} same-day/near-time overlap${result.conflicts.length === 1 ? "" : "s"} noted)`
        : "";
    setStatusNotice({
      tone: result.conflicts.length > 0 ? "warning" : "success",
      message:
        result.transition === "scheduled"
          ? `Scheduled "${result.item.title}" on the editorial calendar.${conflictNote}`
          : result.transition === "rescheduled"
            ? `Updated planned slot for "${result.item.title}".${conflictNote}`
            : `Saved tentative calendar plan for "${result.item.title}".${conflictNote}`,
    });
    router.refresh();
  }

  function handleQuickIdeaSuccess(result: { item: StudioContentItem; conflictCount: number }) {
    const conflictNote =
      result.conflictCount > 0
        ? ` (${result.conflictCount} same-day/near-time overlap noted)`
        : "";
    setStatusNotice({
      tone: result.conflictCount > 0 ? "warning" : "success",
      message: result.item.plannedFor
        ? `Created idea "${result.item.title}" with a tentative IST slot.${conflictNote}`
        : `Created unplanned idea "${result.item.title}" in Drafts.`,
    });
    router.refresh();
  }

  function handleInspectorMutated(message: string) {
    setStatusNotice({ tone: "success", message });
    router.refresh();
  }

  const showArchivedSection = filters.archived || filters.status === "rejected";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Link
              href="/studio"
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              Content Studio
            </Link>
            <span>/</span>
            <span>Content Calendar</span>
            <Badge variant="outline" className="font-mono text-[11px]">
              Asia/Kolkata · UTC+05:30
            </Badge>
          </div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <CalendarDays className="size-6 text-muted-foreground" />
            Content Calendar
          </h1>
          <p className="text-sm text-muted-foreground">
            Organize tentative ideas, review-pending scripts, and approved Scheduled slots in IST.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/studio">
            <Button type="button" size="sm" variant="outline">
              Open Studio
            </Button>
          </Link>
          <Button
            type="button"
            size="sm"
            disabled={scopedAccounts.length === 0}
            onClick={() => openQuickIdeaForDate(null)}
          >
            <Plus />
            New Idea
          </Button>
        </div>
      </div>

      <div className="rounded-lg border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-4 shrink-0 text-foreground" />
          <span>
            <strong className="font-medium text-foreground">Editorial Planning Only:</strong>{" "}
            Assigning planned dates or approving scripts never auto-publishes to Instagram automatically.
          </span>
        </div>
        {initialData.overduePlanned.length > 0 && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="border-amber-400 text-amber-900 dark:text-amber-200"
            onClick={() => updateUrlParams({ view: "agenda", status: "overdue" })}
          >
            <AlertTriangle className="size-3" />
            {initialData.overduePlanned.length} past planned date
          </Button>
        )}
      </div>

      {scopedAccounts.length > 0 && initialData.planningInsights && (
        <Card size="sm" className="min-w-0">
          <CardHeader className="gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <CardTitle className="text-sm">Planning Mix &amp; Active Experiments</CardTitle>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {initialData.planningInsights.plannedVsPublished.plannedCount} planned
                </Badge>
                {initialData.planningInsights.activeExperiments.length > 0 && (
                  <Badge variant="secondary" className="text-[10px] gap-1">
                    <FlaskConical className="size-3" />
                    {initialData.planningInsights.activeExperiments.length} experiment
                    {initialData.planningInsights.activeExperiments.length === 1 ? "" : "s"}
                  </Badge>
                )}
              </div>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-expanded={showInsightsPanel}
                onClick={() => setShowInsightsPanel((prev) => !prev)}
              >
                {showInsightsPanel ? (
                  <>
                    <ChevronUp className="size-3.5" />
                    Collapse
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3.5" />
                    Expand
                  </>
                )}
              </Button>
            </div>
          </CardHeader>

          {showInsightsPanel && (
            <CardContent className="flex flex-col gap-3 min-w-0">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {/* Planned vs Published */}
                <div className="rounded-lg border bg-muted/20 p-3 flex flex-col gap-2 min-w-0">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Planned vs. Published
                  </span>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono text-base font-semibold tabular-nums">
                        {initialData.planningInsights.plannedVsPublished.plannedCount}
                      </div>
                      <div className="text-[11px] text-muted-foreground">Planned</div>
                    </div>
                    <div className="min-w-0">
                      <div className="font-mono text-base font-semibold tabular-nums">
                        {initialData.planningInsights.plannedVsPublished.approvedScheduledCount}
                      </div>
                      <div className="text-[11px] text-muted-foreground leading-tight">
                        Approved &amp; scheduled
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="font-mono text-base font-semibold tabular-nums">
                        {initialData.planningInsights.plannedVsPublished.linkedPublishedPostsCount}
                      </div>
                      <div className="text-[11px] text-muted-foreground leading-tight">
                        Posts linked
                      </div>
                    </div>
                  </div>
                  {initialData.planningInsights.plannedVsPublished.unlinkedPublishedPostsCount > 0 && (
                    <Link
                      href="/analytics?tab=reconcile&range=all"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground w-fit"
                    >
                      <Link2 className="size-3 shrink-0" />
                      {initialData.planningInsights.plannedVsPublished.unlinkedPublishedPostsCount}{" "}
                      unlinked published post
                      {initialData.planningInsights.plannedVsPublished.unlinkedPublishedPostsCount === 1
                        ? ""
                        : "s"}{" "}
                      →
                    </Link>
                  )}
                </div>

                {/* Source & Experiments */}
                <div className="rounded-lg border bg-muted/20 p-3 flex flex-col gap-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Source &amp; Experiments
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                        {initialData.planningInsights.recommendationBackedCount} from Ideas
                      </Badge>
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                        {initialData.planningInsights.manualCount} manual
                      </Badge>
                    </div>
                  </div>

                  {initialData.planningInsights.activeExperiments.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      No active experiments in this scope yet. Save an idea with an experiment hypothesis to track it here.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto pr-0.5">
                      {initialData.planningInsights.activeExperiments.map((exp) => (
                        <button
                          key={exp.masterContentId}
                          type="button"
                          onClick={() => setSelectedItemId(exp.masterContentId)}
                          className="rounded-md border bg-background/80 p-2 text-left flex flex-col gap-1 hover:bg-muted/50 transition-colors cursor-pointer min-w-0"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="text-[11px] font-medium text-foreground line-clamp-1 break-words">
                              {exp.whatToChangeOrTest}
                            </span>
                            {exp.linkedPostCount > 0 && (
                              <Badge
                                variant="outline"
                                className="h-4 px-1.5 text-[10px] font-mono shrink-0"
                              >
                                {exp.linkedPostCount} post{exp.linkedPostCount === 1 ? "" : "s"}
                              </Badge>
                            )}
                          </div>
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {exp.plannedDisplayIst ?? "Unscheduled"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Main Topic & Format Mix */}
                <div className="rounded-lg border bg-muted/20 p-3 flex flex-col gap-2 min-w-0">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Main Topic &amp; Format Mix
                  </span>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap gap-1">
                      {initialData.planningInsights.mainTopicDistribution.length === 0 ? (
                        <span className="text-[11px] text-muted-foreground">
                          No main topics assigned yet.
                        </span>
                      ) : (
                        initialData.planningInsights.mainTopicDistribution.map((slice) => (
                          <Badge
                            key={slice.mainTopic}
                            variant="outline"
                            className="h-auto py-0.5 px-1.5 text-[10px] font-normal whitespace-normal text-left"
                          >
                            {slice.mainTopic} · {slice.plannedCount > 0 ? slice.plannedCount : slice.totalCount}
                            {slice.plannedCount > 0 && slice.shareOfPlannedPct !== null
                              ? ` (${slice.shareOfPlannedPct}%)`
                              : ""}
                          </Badge>
                        ))
                      )}
                      {initialData.planningInsights.unassignedTopicCount > 0 && (
                        <Badge
                          variant="outline"
                          className="h-auto py-0.5 px-1.5 text-[10px] font-normal border-dashed text-muted-foreground"
                        >
                          No topic · {initialData.planningInsights.unassignedTopicCount}
                        </Badge>
                      )}
                    </div>

                    {initialData.planningInsights.formatDistribution.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1 border-t">
                        {initialData.planningInsights.formatDistribution.map((slice) => (
                          <Badge
                            key={slice.format}
                            variant="secondary"
                            className="h-auto py-0.5 px-1.5 text-[10px] font-normal whitespace-normal text-left"
                          >
                            {PLANNER_FORMAT_LABELS[slice.format] ?? slice.label} ·{" "}
                            {slice.plannedCount > 0 ? slice.plannedCount : slice.totalCount}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {initialData.planningInsights.imbalanceWarnings.length > 0 && (
                <div
                  role="note"
                  className="rounded-lg border border-amber-300/80 bg-amber-50/60 p-3 text-xs text-amber-950 flex flex-col gap-1.5 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium flex items-center gap-1.5">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      Planning Balance Notes
                    </span>
                    <span className="text-[11px] opacity-80">
                      Advisory — never blocks scheduling or forces a mix
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    {initialData.planningInsights.imbalanceWarnings.map((warning) => (
                      <p key={warning.id} className="text-[11px] leading-relaxed">
                        <strong className="font-medium">{warning.headline}:</strong>{" "}
                        {warning.detail}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          )}
        </Card>
      )}

      {statusNotice && (
        <div
          role="status"
          className={
            statusNotice.tone === "warning"
              ? "rounded-lg border border-amber-400 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950 flex items-center justify-between gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
              : "rounded-lg border border-emerald-300 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center justify-between gap-2 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
          }
        >
          <span className="flex items-center gap-2">
            {statusNotice.tone === "warning" ? (
              <AlertTriangle className="size-4 shrink-0" />
            ) : (
              <CheckCircle2 className="size-4 shrink-0" />
            )}
            {statusNotice.message}
          </span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setStatusNotice(null)}
          >
            Dismiss
          </Button>
        </div>
      )}

      {scopedAccounts.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No Instagram account in the active workspace view</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
            <p>
              Connect an Instagram account or switch to Demo Dataset in the workspace banner above to plan content on the calendar.
            </p>
            <div>
              <Link href="/accounts">
                <Button size="sm">Go to Accounts</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <CalendarToolbar
            view={initialData.view}
            anchorDateKey={initialData.anchorDateKey}
            todayDateKey={initialData.todayDateKey}
            windowStartDateKey={initialData.window.startDateKey}
            windowEndDateKey={initialData.window.endDateKey}
            filters={filters}
            pillars={initialData.filterOptions.pillars}
            accounts={initialData.filterOptions.accounts}
            archivedCount={initialData.archivedCount}
            onChangeView={handleChangeView}
            onNavigateDate={handleNavigateDate}
            onChangeFilters={handleChangeFilters}
            onResetFilters={handleResetFilters}
          />

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
            <div className="xl:col-span-9 min-w-0">
              {initialData.view === "month" && (
                <MonthlyCalendarGrid
                  dateKeys={initialData.window.dateKeys}
                  monthKey={initialData.window.monthKey}
                  todayDateKey={initialData.todayDateKey}
                  itemsByDateKey={initialData.itemsByDateKey}
                  sameDayConflictCounts={initialData.sameDayConflictCounts}
                  onSelectItem={(item) => setSelectedItemId(item.id)}
                  onQuickIdeaForDate={(dateKey) => openQuickIdeaForDate(dateKey)}
                  onJumpToAgenda={() => handleChangeView("agenda")}
                />
              )}

              {initialData.view === "week" && (
                <WeeklyCalendarGrid
                  dateKeys={initialData.window.dateKeys}
                  todayDateKey={initialData.todayDateKey}
                  itemsByDateKey={initialData.itemsByDateKey}
                  sameDayConflictCounts={initialData.sameDayConflictCounts}
                  accountUsernames={accountUsernames}
                  onSelectItem={(item) => setSelectedItemId(item.id)}
                  onQuickIdeaForDate={(dateKey) => openQuickIdeaForDate(dateKey)}
                />
              )}

              {initialData.view === "agenda" && (
                <AgendaListView
                  overduePlanned={initialData.overduePlanned}
                  upcomingPlanned={initialData.upcomingPlanned}
                  archivedItems={initialData.archivedItems}
                  showArchivedSection={showArchivedSection}
                  todayDateKey={initialData.todayDateKey}
                  accountUsernames={accountUsernames}
                  onSelectItem={(item) => setSelectedItemId(item.id)}
                  onPlanItem={(item) => openPlanDialogFor(item)}
                  onRestored={(title) => {
                    setStatusNotice({
                      tone: "success",
                      message: `Restored "${title}" back to active planning.`,
                    });
                    router.refresh();
                  }}
                />
              )}

              {initialData.view !== "agenda" && showArchivedSection && (
                <div className="mt-5">
                  <AgendaListView
                    overduePlanned={[]}
                    upcomingPlanned={[]}
                    archivedItems={initialData.archivedItems}
                    showArchivedSection
                    todayDateKey={initialData.todayDateKey}
                    accountUsernames={accountUsernames}
                    onSelectItem={(item) => setSelectedItemId(item.id)}
                    onPlanItem={(item) => openPlanDialogFor(item)}
                    onRestored={(title) => {
                      setStatusNotice({
                        tone: "success",
                        message: `Restored "${title}" back to active planning.`,
                      });
                      router.refresh();
                    }}
                  />
                </div>
              )}
            </div>

            <aside className="xl:col-span-3">
              <PlanningQueuesRail
                approvedReadyQueue={initialData.approvedReadyQueue}
                unscheduledDraftsQueue={initialData.unscheduledDraftsQueue}
                accountUsernames={accountUsernames}
                onPlanItem={(item) => openPlanDialogFor(item)}
                onSelectItem={(item) => setSelectedItemId(item.id)}
              />
            </aside>
          </div>
        </>
      )}

      <SlotInspectorDrawer
        item={selectedItem}
        accountUsername={
          selectedItem ? accountUsernames[selectedItem.accountId] ?? null : null
        }
        onClose={() => setSelectedItemId(null)}
        onOpenPlanDialog={(item: CalendarWorkspaceItem) => openPlanDialogFor(item)}
        onMutated={handleInspectorMutated}
      />

      <PlanSlotDialog
        open={isPlanDialogOpen}
        onOpenChange={setIsPlanDialogOpen}
        item={planningItem}
        existingConflictsByDate={initialData.sameDayConflictCounts}
        initialDateKey={planningInitialDateKey}
        seriesSuggestions={initialData.filterOptions.seriesOrCampaigns}
        pillarSuggestions={initialData.filterOptions.pillars}
        onSuccess={handlePlanSuccess}
      />

      <QuickIdeaDialog
        open={isQuickIdeaOpen}
        onOpenChange={setIsQuickIdeaOpen}
        scopedAccounts={scopedAccounts}
        prefillDateKey={quickIdeaDateKey}
        pillarSuggestions={initialData.filterOptions.pillars}
        seriesSuggestions={initialData.filterOptions.seriesOrCampaigns}
        onSuccess={handleQuickIdeaSuccess}
      />
    </div>
  );
}
