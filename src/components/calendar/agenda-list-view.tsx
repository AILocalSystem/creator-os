"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CalendarDisplayStateBadge,
  ReviewStatusBadge,
} from "@/components/studio/studio-status-badges";
import { restoreMasterContentAction } from "@/app/studio/calendar/actions";
import type { CalendarWorkspaceItem } from "@/lib/calendar/queries";
import { DEFAULT_CREATOR_TIMEZONE, parseDateKey } from "@/lib/calendar/timezone";
import { PLANNER_FORMAT_LABELS } from "@/lib/studio/constants";

function formatAgendaDateHeading(dateKey: string): string {
  const { year, month, day } = parseDateKey(dateKey);
  const noonUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    timeZone: DEFAULT_CREATOR_TIMEZONE,
  }).format(noonUtc);
  const datePart = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: DEFAULT_CREATOR_TIMEZONE,
  }).format(noonUtc);
  return `${weekday}, ${datePart}`;
}

export function AgendaListView({
  overduePlanned,
  upcomingPlanned,
  archivedItems,
  showArchivedSection,
  todayDateKey,
  accountUsernames,
  onSelectItem,
  onPlanItem,
  onRestored,
}: {
  overduePlanned: CalendarWorkspaceItem[];
  upcomingPlanned: CalendarWorkspaceItem[];
  archivedItems: CalendarWorkspaceItem[];
  showArchivedSection: boolean;
  todayDateKey: string;
  accountUsernames: Record<string, string>;
  onSelectItem: (item: CalendarWorkspaceItem) => void;
  onPlanItem: (item: CalendarWorkspaceItem) => void;
  onRestored: (itemTitle: string) => void;
}) {
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const groupedUpcoming = useMemo(() => {
    const groups: Array<{ dateKey: string; items: CalendarWorkspaceItem[] }> = [];
    const byDate = new Map<string, CalendarWorkspaceItem[]>();
    for (const item of upcomingPlanned) {
      const key = item.plannedDateKey ?? "unplanned";
      const list = byDate.get(key) ?? [];
      list.push(item);
      byDate.set(key, list);
    }
    for (const [dateKey, items] of byDate.entries()) {
      groups.push({ dateKey, items });
    }
    return groups;
  }, [upcomingPlanned]);

  async function handleRestore(item: CalendarWorkspaceItem) {
    setRestoreError(null);
    setRestoringId(item.id);
    try {
      const res = await restoreMasterContentAction({ masterContentId: item.id });
      if (!res.ok) {
        setRestoreError(res.error);
        return;
      }
      onRestored(item.title);
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : "Failed to restore draft");
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {restoreError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-xs text-destructive"
        >
          {restoreError}
        </div>
      )}

      {overduePlanned.length > 0 && (
        <Card className="border-amber-400/70 bg-amber-50/35 dark:border-amber-800 dark:bg-amber-950/15">
          <CardHeader className="gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base flex items-center gap-2 text-amber-950 dark:text-amber-200">
                <AlertTriangle className="size-4 shrink-0" />
                Past Planned Date (Awaiting Manual Publish)
              </CardTitle>
              <Badge variant="outline" className="border-amber-400 text-amber-900 dark:text-amber-200">
                {overduePlanned.length} item{overduePlanned.length === 1 ? "" : "s"}
              </Badge>
            </div>
            <CardDescription className="text-amber-900/80 dark:text-amber-300/80">
              Creator OS never auto-publishes or marks past dates published. Publish manually on Instagram, reschedule to a new IST slot, or unschedule back to your queue.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5">
            {overduePlanned.map((item) => {
              const username = accountUsernames[item.accountId];
              return (
                <div
                  key={item.id}
                  className="rounded-lg border bg-background p-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="flex-1 min-w-52 text-left flex flex-col gap-1 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono text-amber-900 dark:text-amber-300">
                        {item.plannedDisplayIst ?? "Past slot"}
                      </span>
                      <CalendarDisplayStateBadge displayState={item.displayState} />
                      {username && (
                        <span className="text-xs font-mono text-muted-foreground">
                          @{username}
                        </span>
                      )}
                    </div>
                    <span className="text-sm font-medium hover:underline underline-offset-4">
                      {item.title}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <Badge variant="outline">{PLANNER_FORMAT_LABELS[item.format]}</Badge>
                      {item.contentPillar && (
                        <Badge variant="outline">{item.contentPillar}</Badge>
                      )}
                      {item.seriesOrCampaign && (
                        <Badge variant="secondary">{item.seriesOrCampaign}</Badge>
                      )}
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/accounts"
                      className="text-xs font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground"
                    >
                      Sync Instagram
                    </Link>
                    <Link
                      href="/analytics?tab=reconcile&range=all"
                      className="text-xs font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground"
                    >
                      Link Post to Script
                    </Link>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => onPlanItem(item)}
                    >
                      Reschedule
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => onSelectItem(item)}
                    >
                      Inspect
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarClock className="size-4 text-muted-foreground" />
              Upcoming Planned
            </CardTitle>
            <Badge variant="outline">
              {upcomingPlanned.length} planned
            </Badge>
          </div>
          <CardDescription>
            Chronological editorial schedule in Asia/Kolkata (IST).
          </CardDescription>
        </CardHeader>

        <CardContent>
          {groupedUpcoming.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No upcoming planned content matches your active filters. Use the Planning Rail on the right or click + New Idea to place items on the calendar.
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {groupedUpcoming.map((group) => (
                <div key={group.dateKey} className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 border-b pb-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {formatAgendaDateHeading(group.dateKey)}
                    </span>
                    {group.dateKey === todayDateKey && (
                      <Badge variant="default" className="h-4 px-1.5 text-[10px]">
                        Today
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-col gap-2">
                    {group.items.map((item) => {
                      const username = accountUsernames[item.accountId];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onSelectItem(item)}
                          className="w-full text-left rounded-lg border p-3 hover:bg-accent/40 transition-colors flex flex-wrap items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="flex flex-col gap-1 min-w-0 w-full sm:w-auto sm:min-w-52 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-mono font-medium">
                                {item.plannedTimeIst ?? "19:00"} IST
                              </span>
                              <CalendarDisplayStateBadge displayState={item.displayState} />
                              <ReviewStatusBadge reviewStatus={item.reviewStatus} />
                              {username && (
                                <span className="text-xs font-mono text-muted-foreground">
                                  @{username}
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-medium">{item.title}</div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline">
                                {PLANNER_FORMAT_LABELS[item.format]}
                              </Badge>
                              {item.contentPillar && (
                                <Badge variant="outline">{item.contentPillar}</Badge>
                              )}
                              {item.seriesOrCampaign && (
                                <Badge variant="secondary">{item.seriesOrCampaign}</Badge>
                              )}
                            </div>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            Inspect →
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {showArchivedSection && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Archive className="size-4 text-muted-foreground" />
                Archived (Rejected)
              </CardTitle>
              <Badge variant="outline">{archivedItems.length}</Badge>
            </div>
            <CardDescription>
              Archived drafts keep their creative history and audience evidence, with planned dates cleared. Restore any draft to resume planning.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {archivedItems.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No archived items match the current filters.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {archivedItems.map((item) => {
                  const username = accountUsernames[item.accountId];
                  const isRestoring = restoringId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border bg-muted/25 p-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectItem(item)}
                        className="flex-1 min-w-48 text-left flex flex-col gap-1 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <CalendarDisplayStateBadge displayState={item.displayState} />
                          <Badge variant="outline">
                            {PLANNER_FORMAT_LABELS[item.format]}
                          </Badge>
                          {username && (
                            <span className="text-xs font-mono text-muted-foreground">
                              @{username}
                            </span>
                          )}
                        </div>
                        <span className="text-sm font-medium">{item.title}</span>
                      </button>

                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={isRestoring}
                        onClick={() => void handleRestore(item)}
                      >
                        {isRestoring ? (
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
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
