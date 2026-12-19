"use client";

import { AlertTriangle, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CalendarDisplayStateBadge } from "@/components/studio/studio-status-badges";
import type { CalendarWorkspaceItem } from "@/lib/calendar/queries";
import { DEFAULT_CREATOR_TIMEZONE, parseDateKey } from "@/lib/calendar/timezone";
import { PLANNER_FORMAT_LABELS } from "@/lib/studio/constants";
import { cn } from "@/lib/utils";

function formatDayColumnHeader(dateKey: string): { weekday: string; dayLabel: string } {
  const { year, month, day } = parseDateKey(dateKey);
  const noonUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone: DEFAULT_CREATOR_TIMEZONE,
  }).format(noonUtc);
  const dayLabel = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: DEFAULT_CREATOR_TIMEZONE,
  }).format(noonUtc);
  return { weekday, dayLabel };
}

function getWeeklyCardClass(item: CalendarWorkspaceItem): string {
  switch (item.displayState) {
    case "scheduled":
      return "border border-l-2 border-l-emerald-600 bg-card hover:bg-accent/50";
    case "scheduled_overdue":
    case "planned_needs_reapproval":
      return "border border-l-2 border-l-amber-500 border-amber-300/80 bg-amber-50/40 hover:bg-amber-50/70 dark:border-amber-800/80 dark:bg-amber-950/20";
    case "planned_changes_requested":
      return "border border-dashed border-amber-400 bg-amber-50/30 hover:bg-amber-50/50 dark:border-amber-700 dark:bg-amber-950/10";
    default:
      return "border border-dashed border-neutral-300 bg-muted/35 hover:bg-muted/60 dark:border-neutral-700";
  }
}

export function WeeklyCalendarGrid({
  dateKeys,
  todayDateKey,
  itemsByDateKey,
  sameDayConflictCounts,
  accountUsernames,
  onSelectItem,
  onQuickIdeaForDate,
}: {
  dateKeys: string[];
  todayDateKey: string;
  itemsByDateKey: Record<string, CalendarWorkspaceItem[]>;
  sameDayConflictCounts: Record<string, number>;
  accountUsernames: Record<string, string>;
  onSelectItem: (item: CalendarWorkspaceItem) => void;
  onQuickIdeaForDate: (dateKey: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
      {dateKeys.map((dateKey) => {
        const { weekday, dayLabel } = formatDayColumnHeader(dateKey);
        const isToday = dateKey === todayDateKey;
        const isPast = dateKey < todayDateKey;
        const dayItems = itemsByDateKey[dateKey] ?? [];
        const conflictCount = sameDayConflictCounts[dateKey] ?? 0;

        return (
          <div
            key={dateKey}
            className={cn(
              "rounded-xl border bg-card flex flex-col min-h-64 overflow-hidden",
              isToday && "ring-1 ring-foreground/30"
            )}
          >
            <div
              className={cn(
                "flex items-center justify-between gap-1 border-b px-2.5 py-2 bg-muted/40",
                isToday && "bg-accent/50"
              )}
            >
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold">{weekday}</span>
                  {isToday && (
                    <Badge variant="default" className="h-4 px-1.5 text-[10px]">
                      Today
                    </Badge>
                  )}
                </div>
                <span className="text-[11px] font-mono text-muted-foreground">
                  {dayLabel}
                </span>
              </div>

              {!isPast && (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className="size-6"
                  title={`Plan idea for ${dateKey} (IST)`}
                  aria-label={`Add idea on ${dateKey}`}
                  onClick={() => onQuickIdeaForDate(dateKey)}
                >
                  <Plus className="size-3.5" />
                </Button>
              )}
            </div>

            {conflictCount >= 2 && (
              <div className="px-2.5 pt-2">
                <Badge
                  variant="outline"
                  className="w-full justify-center h-5 text-[10px] border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <AlertTriangle className="size-3" />
                  {conflictCount} planned
                </Badge>
              </div>
            )}

            <div className="flex-1 p-2 flex flex-col gap-2">
              {dayItems.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-[11px] text-muted-foreground py-6 text-center">
                  No slots
                </div>
              ) : (
                dayItems.map((item) => {
                  const username = accountUsernames[item.accountId];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className={cn(
                        "w-full text-left rounded-lg p-2.5 transition-colors flex flex-col gap-1.5 cursor-pointer",
                        getWeeklyCardClass(item)
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-mono font-medium text-foreground">
                          {item.plannedTimeIst ?? "19:00"} IST
                        </span>
                        {username && (
                          <span className="text-[10px] font-mono text-muted-foreground truncate">
                            @{username}
                          </span>
                        )}
                      </div>

                      <div className="text-xs font-medium leading-snug line-clamp-3">
                        {item.title}
                      </div>

                      <div className="flex flex-wrap gap-1">
                        <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                          {PLANNER_FORMAT_LABELS[item.format]}
                        </Badge>
                        {item.contentPillar && (
                          <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                            {item.contentPillar}
                          </Badge>
                        )}
                        {item.seriesOrCampaign && (
                          <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal">
                            {item.seriesOrCampaign}
                          </Badge>
                        )}
                      </div>

                      <div className="pt-0.5">
                        <CalendarDisplayStateBadge
                          displayState={item.displayState}
                          className="h-auto py-0.5 px-1.5 text-[10px] whitespace-normal text-left"
                        />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
