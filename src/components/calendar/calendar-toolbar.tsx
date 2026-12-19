"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCcw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  CalendarAccountOption,
  CalendarViewMode,
} from "@/lib/calendar/queries";
import {
  addDaysToDateKey,
  DEFAULT_CREATOR_TIMEZONE,
  formatDateKey,
  parseDateKey,
} from "@/lib/calendar/timezone";
import {
  PLANNER_CONTENT_FORMATS,
  PLANNER_FORMAT_LABELS,
  type PlannerContentFormat,
} from "@/lib/studio/constants";

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All active states" },
  { value: "scheduled", label: "Approved · Scheduled" },
  { value: "needs_reapproval", label: "Planned · Needs Re-Approval" },
  { value: "tentative", label: "Tentative Plans (Unapproved)" },
  { value: "overdue", label: "Past Planned Date" },
  { value: "ready", label: "Approved · Ready to Plan" },
  { value: "scripted", label: "Scripted (In Review / Changes)" },
  { value: "idea", label: "Ideas" },
  { value: "rejected", label: "Archived" },
] as const;

function formatRangeTitle(
  view: CalendarViewMode,
  anchorDateKey: string,
  windowStartDateKey: string,
  windowEndDateKey: string
): string {
  if (view === "month") {
    const { year, month } = parseDateKey(anchorDateKey);
    const noonUtc = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
      timeZone: DEFAULT_CREATOR_TIMEZONE,
    }).format(noonUtc);
  }

  const start = parseDateKey(windowStartDateKey);
  const end = parseDateKey(windowEndDateKey);
  const startLabel = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: DEFAULT_CREATOR_TIMEZONE,
  }).format(new Date(Date.UTC(start.year, start.month - 1, start.day, 12, 0, 0)));
  const endLabel = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: DEFAULT_CREATOR_TIMEZONE,
  }).format(new Date(Date.UTC(end.year, end.month - 1, end.day, 12, 0, 0)));

  if (view === "week") {
    return `${startLabel} – ${endLabel}`;
  }
  return "Chronological Agenda (IST)";
}

function stepAnchorDate(
  view: CalendarViewMode,
  anchorDateKey: string,
  direction: -1 | 1
): string {
  if (view === "week") {
    return addDaysToDateKey(anchorDateKey, direction * 7);
  }
  const { year, month } = parseDateKey(anchorDateKey);
  if (direction < 0) {
    return month === 1
      ? formatDateKey(year - 1, 12, 1)
      : formatDateKey(year, month - 1, 1);
  }
  return month === 12
    ? formatDateKey(year + 1, 1, 1)
    : formatDateKey(year, month + 1, 1);
}

export interface CalendarToolbarFilters {
  status: string;
  format: string;
  pillar: string;
  accountId: string;
  q: string;
  archived: boolean;
}

export function CalendarToolbar({
  view,
  anchorDateKey,
  todayDateKey,
  windowStartDateKey,
  windowEndDateKey,
  filters,
  pillars,
  accounts,
  archivedCount,
  onChangeView,
  onNavigateDate,
  onChangeFilters,
  onResetFilters,
}: {
  view: CalendarViewMode;
  anchorDateKey: string;
  todayDateKey: string;
  windowStartDateKey: string;
  windowEndDateKey: string;
  filters: CalendarToolbarFilters;
  pillars: string[];
  accounts: CalendarAccountOption[];
  archivedCount: number;
  onChangeView: (nextView: CalendarViewMode) => void;
  onNavigateDate: (nextDateKey: string) => void;
  onChangeFilters: (patch: Partial<CalendarToolbarFilters>) => void;
  onResetFilters: () => void;
}) {
  const [searchDraft, setSearchDraft] = useState(filters.q);
  const [prevFilterQ, setPrevFilterQ] = useState(filters.q);
  const debounceRef = useRef<number | null>(null);

  if (prevFilterQ !== filters.q) {
    setPrevFilterQ(filters.q);
    setSearchDraft(filters.q);
  }

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  function handleSearchChange(nextValue: string) {
    setSearchDraft(nextValue);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      onChangeFilters({ q: nextValue });
    }, 250);
  }

  function handleResetClick() {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    setSearchDraft("");
    onResetFilters();
  }

  const rangeTitle = formatRangeTitle(
    view,
    anchorDateKey,
    windowStartDateKey,
    windowEndDateKey
  );

  const hasActiveFilters =
    filters.status !== "all" ||
    filters.format !== "all" ||
    filters.pillar !== "all" ||
    filters.accountId !== "all" ||
    filters.q.trim().length > 0 ||
    filters.archived;

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
          {(
            [
              { key: "month", label: "Monthly" },
              { key: "week", label: "Weekly" },
              { key: "agenda", label: "Agenda" },
            ] as const
          ).map((option) => (
            <Button
              key={option.key}
              type="button"
              size="sm"
              variant={view === option.key ? "default" : "ghost"}
              className="h-7 px-3"
              onClick={() => onChangeView(option.key)}
            >
              {option.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {view !== "agenda" ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onNavigateDate(todayDateKey)}
              >
                Today
              </Button>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="icon-sm"
                  variant="outline"
                  aria-label="Previous range"
                  onClick={() => onNavigateDate(stepAnchorDate(view, anchorDateKey, -1))}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="min-w-40 text-center text-sm font-medium px-2">
                  {rangeTitle}
                </span>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="outline"
                  aria-label="Next range"
                  onClick={() => onNavigateDate(stepAnchorDate(view, anchorDateKey, 1))}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </>
          ) : (
            <span className="text-sm font-medium px-2">{rangeTitle}</span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 border-t pt-3">
        <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-48 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchDraft}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search title, topic, series, hook…"
            className="pl-8"
          />
        </div>

        <Select
          value={filters.status}
          onValueChange={(v) => {
            if (v) onChangeFilters({ status: v });
          }}
        >
          <SelectTrigger className="w-full sm:w-52">
            <SelectValue>
              {(v: string | null) =>
                STATUS_FILTER_OPTIONS.find((o) => o.value === v)?.label ??
                "All active states"
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTER_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.format}
          onValueChange={(v) => {
            if (v) onChangeFilters({ format: v });
          }}
        >
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue>
              {(v: string | null) =>
                v && v !== "all" && v in PLANNER_FORMAT_LABELS
                  ? PLANNER_FORMAT_LABELS[v as PlannerContentFormat]
                  : "All formats"
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All formats</SelectItem>
            {PLANNER_CONTENT_FORMATS.map((fmt) => (
              <SelectItem key={fmt} value={fmt}>
                {PLANNER_FORMAT_LABELS[fmt]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {pillars.length > 0 && (
          <Select
            value={filters.pillar}
            onValueChange={(v) => {
              if (v) onChangeFilters({ pillar: v });
            }}
          >
            <SelectTrigger className="w-full sm:w-44">
              <SelectValue>
                {(v: string | null) => (v && v !== "all" ? v : "All main topics")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All main topics</SelectItem>
              {pillars.map((pillar) => (
                <SelectItem key={pillar} value={pillar}>
                  {pillar}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {accounts.length > 1 && (
          <Select
            value={filters.accountId}
            onValueChange={(v) => {
              if (v) onChangeFilters({ accountId: v });
            }}
          >
            <SelectTrigger className="w-full sm:w-44">
              <SelectValue>
                {(v: string | null) => {
                  if (!v || v === "all") return "All accounts";
                  const acct = accounts.find((a) => a.id === v);
                  return acct ? `@${acct.username}` : "All accounts";
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All accounts</SelectItem>
              {accounts.map((acct) => (
                <SelectItem key={acct.id} value={acct.id}>
                  @{acct.username}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 h-8 text-xs cursor-pointer select-none hover:bg-surface-low">
          <input
            type="checkbox"
            checked={filters.archived}
            onChange={(e) => onChangeFilters({ archived: e.target.checked })}
            className="size-3.5 accent-foreground"
          />
          <span>Show Archived</span>
          {archivedCount > 0 && (
            <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
              {archivedCount}
            </Badge>
          )}
        </label>

        {hasActiveFilters && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={handleResetClick}
          >
            <RotateCcw className="size-3.5" />
            Reset filters
          </Button>
        )}
      </div>
    </div>
  );
}
