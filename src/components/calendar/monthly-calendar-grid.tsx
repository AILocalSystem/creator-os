"use client";

import { useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CalendarDisplayStateBadge } from "@/components/studio/studio-status-badges";
import type { CalendarWorkspaceItem } from "@/lib/calendar/queries";
import { parseDateKey } from "@/lib/calendar/timezone";
import { PLANNER_FORMAT_LABELS } from "@/lib/studio/constants";
import { cn } from "@/lib/utils";

const WEEKDAY_HEADERS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const MAX_PILLS_PER_CELL = 3;

function getPillContainerClass(item: CalendarWorkspaceItem): string {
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

export function MonthlyCalendarGrid({
  dateKeys,
  monthKey,
  todayDateKey,
  itemsByDateKey,
  sameDayConflictCounts,
  onSelectItem,
  onQuickIdeaForDate,
  onJumpToAgenda,
}: {
  dateKeys: string[];
  monthKey: string;
  todayDateKey: string;
  itemsByDateKey: Record<string, CalendarWorkspaceItem[]>;
  sameDayConflictCounts: Record<string, number>;
  onSelectItem: (item: CalendarWorkspaceItem) => void;
  onQuickIdeaForDate: (dateKey: string) => void;
  onJumpToAgenda?: () => void;
}) {
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});

  function toggleExpanded(dateKey: string) {
    setExpandedDays((prev) => ({ ...prev, [dateKey]: !prev[dateKey] }));
  }

  return (
    <div className="rounded-xl border bg-card overflow-x-auto">
      <div className="min-w-[680px]">
      <div className="grid grid-cols-7 border-b bg-muted/40">
        {WEEKDAY_HEADERS.map((label) => (
          <div
            key={label}
            className="px-3 py-2 text-xs font-medium text-muted-foreground border-r last:border-r-0"
          >
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 auto-rows-fr">
        {dateKeys.map((dateKey) => {
          const { day } = parseDateKey(dateKey);
          const inCurrentMonth = dateKey.slice(0, 7) === monthKey;
          const isToday = dateKey === todayDateKey;
          const isPast = dateKey < todayDateKey;
          const dayItems = itemsByDateKey[dateKey] ?? [];
          const conflictCount = sameDayConflictCounts[dateKey] ?? 0;
          const isExpanded = Boolean(expandedDays[dateKey]);
          const visibleItems = isExpanded
            ? dayItems
            : dayItems.slice(0, MAX_PILLS_PER_CELL);
          const hiddenCount = dayItems.length - visibleItems.length;

          return (
            <div
              key={dateKey}
              className={cn(
                "min-h-36 border-b border-r last:border-r-0 p-2 flex flex-col gap-1.5 transition-colors",
                !inCurrentMonth && "bg-muted/20 text-muted-foreground",
                isToday && "bg-accent/25 ring-1 ring-inset ring-foreground/25"
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      "text-xs font-mono tabular-nums px-1.5 py-0.5 rounded",
                      isToday
                        ? "bg-primary text-primary-foreground font-semibold"
                        : inCurrentMonth
                          ? "text-foreground font-medium"
                          : "text-muted-foreground"
                    )}
                  >
                    {day}
                  </span>
                  {conflictCount >= 2 && (
                    <Badge
                      variant="outline"
                      className="h-4 px-1.5 text-[10px] border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                    >
                      <AlertTriangle className="size-2.5" />
                      {conflictCount} planned
                    </Badge>
                  )}
                </div>

                {!isPast && (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    className="size-5 opacity-70 hover:opacity-100"
                    title={`Plan idea for ${dateKey} (IST)`}
                    aria-label={`Add idea on ${dateKey}`}
                    onClick={() => onQuickIdeaForDate(dateKey)}
                  >
                    <Plus className="size-3" />
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                {visibleItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className={cn(
                      "w-full text-left rounded-md p-1.5 transition-colors flex flex-col gap-1 cursor-pointer",
                      getPillContainerClass(item)
                    )}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="font-mono text-muted-foreground shrink-0">
                        {item.plannedTimeIst ?? "19:00"} IST
                      </span>
                      <Badge
                        variant="outline"
                        className="h-4 px-1 text-[9px] font-normal shrink-0"
                      >
                        {PLANNER_FORMAT_LABELS[item.format]}
                      </Badge>
                    </div>
                    <div className="text-xs font-medium leading-snug line-clamp-2 text-foreground">
                      {item.title}
                    </div>
                    <div className="flex items-center">
                      <CalendarDisplayStateBadge
                        displayState={item.displayState}
                        className="h-4 px-1.5 text-[10px]"
                      />
                    </div>
                  </button>
                ))}

                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleExpanded(dateKey)}
                    className="text-left text-[11px] font-medium text-muted-foreground hover:text-foreground px-1 py-0.5"
                  >
                    +{hiddenCount} more
                  </button>
                )}

                {isExpanded && dayItems.length > MAX_PILLS_PER_CELL && (
                  <div className="flex items-center justify-between px-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => toggleExpanded(dateKey)}
                      className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      Show less
                    </button>
                    {onJumpToAgenda && (
                      <button
                        type="button"
                        onClick={onJumpToAgenda}
                        className="text-[11px] text-muted-foreground hover:text-foreground underline underline-offset-2"
                      >
                        Agenda
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}
