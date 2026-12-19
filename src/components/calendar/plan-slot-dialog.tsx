"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, Loader2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { planMasterContentAction } from "@/app/studio/calendar/actions";
import {
  DEFAULT_CREATOR_TIMEZONE,
  DEFAULT_PLANNED_TIME_IST,
  getDefaultPlannedDateTime,
  getTodayDateKey,
  toZonedDateKey,
  toZonedTimeKey,
} from "@/lib/calendar/timezone";
import {
  PIPELINE_STATUS_LABELS,
  PLANNER_FORMAT_LABELS,
  type ContentPipelineStatus,
} from "@/lib/studio/constants";
import type { StudioContentItem } from "@/lib/studio/schema";

export interface PlanSlotConflictItem {
  id: string;
  title: string;
  status: string;
  reviewStatus: string;
  plannedFor: string;
  plannedDateKey: string;
  plannedTime: string;
  reason: "same_day" | "near_time";
  diffMinutes: number;
}

export interface PlanSlotSuccessPayload {
  ok: true;
  item: StudioContentItem;
  transition: "scheduled" | "planned_tentative" | "rescheduled";
  conflicts: PlanSlotConflictItem[];
}

export function PlanSlotDialog({
  open,
  onOpenChange,
  item,
  existingConflictsByDate,
  initialDateKey,
  seriesSuggestions = [],
  pillarSuggestions = [],
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: StudioContentItem | null;
  existingConflictsByDate?: Record<string, string[] | number>;
  initialDateKey?: string | null;
  seriesSuggestions?: string[];
  pillarSuggestions?: string[];
  onSuccess?: (result: PlanSlotSuccessPayload) => void;
}) {
  if (!open || !item) {
    return null;
  }

  return (
    <PlanSlotDialogBody
      key={`${item.id}:${item.updatedAt}:${initialDateKey ?? ""}`}
      onOpenChange={onOpenChange}
      item={item}
      existingConflictsByDate={existingConflictsByDate}
      initialDateKey={initialDateKey}
      seriesSuggestions={seriesSuggestions}
      pillarSuggestions={pillarSuggestions}
      onSuccess={onSuccess}
    />
  );
}

function PlanSlotDialogBody({
  onOpenChange,
  item,
  existingConflictsByDate,
  initialDateKey,
  seriesSuggestions = [],
  pillarSuggestions = [],
  onSuccess,
}: {
  onOpenChange: (open: boolean) => void;
  item: StudioContentItem;
  existingConflictsByDate?: Record<string, string[] | number>;
  initialDateKey?: string | null;
  seriesSuggestions?: string[];
  pillarSuggestions?: string[];
  onSuccess?: (result: PlanSlotSuccessPayload) => void;
}) {
  const todayDateKey = getTodayDateKey(DEFAULT_CREATOR_TIMEZONE);
  const defaultSlot = useMemo(() => getDefaultPlannedDateTime(), []);

  const existingDateKey = useMemo(() => {
    if (!item.plannedFor) return null;
    try {
      return toZonedDateKey(item.plannedFor, item.plannedTimezone ?? DEFAULT_CREATOR_TIMEZONE);
    } catch {
      return null;
    }
  }, [item.plannedFor, item.plannedTimezone]);

  const existingTimeKey = useMemo(() => {
    if (!item.plannedFor) return null;
    try {
      return toZonedTimeKey(item.plannedFor, item.plannedTimezone ?? DEFAULT_CREATOR_TIMEZONE);
    } catch {
      return null;
    }
  }, [item.plannedFor, item.plannedTimezone]);

  const initialDate =
    initialDateKey && initialDateKey >= todayDateKey
      ? initialDateKey
      : existingDateKey && existingDateKey >= todayDateKey
        ? existingDateKey
        : defaultSlot.date;

  const isExistingPast = Boolean(existingDateKey && existingDateKey < todayDateKey);
  const [date, setDate] = useState<string>(initialDate);
  const [time, setTime] = useState<string>(existingTimeKey ?? DEFAULT_PLANNED_TIME_IST);
  const [seriesOrCampaign, setSeriesOrCampaign] = useState<string>(
    item.seriesOrCampaign ?? ""
  );
  const [contentPillar, setContentPillar] = useState<string>(item.contentPillar ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        onOpenChange(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submitting, onOpenChange]);

  const otherItemsOnSelectedDate = useMemo(() => {
    if (!date || !existingConflictsByDate) return 0;
    const entry = existingConflictsByDate[date];
    if (Array.isArray(entry)) {
      return entry.filter((id) => id !== item.id).length;
    }
    if (typeof entry === "number") {
      return existingDateKey === date ? Math.max(0, entry - 1) : entry;
    }
    return 0;
  }, [item.id, date, existingConflictsByDate, existingDateKey]);

  const isReschedule = Boolean(item.plannedFor);
  const isApproved = item.reviewStatus === "approved";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      const res = await planMasterContentAction({
        masterContentId: item.id,
        date,
        time,
        timezone: DEFAULT_CREATOR_TIMEZONE,
        seriesOrCampaign: seriesOrCampaign.trim() || null,
        contentPillar: contentPillar.trim() || null,
        expectedUpdatedAt: item.updatedAt,
      });

      if (!res.ok) {
        setErrorMessage(res.error);
        setSubmitting(false);
        return;
      }

      setSubmitting(false);
      onOpenChange(false);
      onSuccess?.(res);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not save planned calendar slot."
      );
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={() => {
        if (!submitting) onOpenChange(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-slot-dialog-title"
        className="w-full max-w-lg rounded-xl border bg-background p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="plan-slot-dialog-title" className="text-lg font-semibold">
                {isReschedule ? "Reschedule Editorial Slot" : "Plan Editorial Slot"}
              </h2>
              <Badge variant="outline" className="font-mono text-[11px]">
                Asia/Kolkata (IST)
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground line-clamp-1">
              {item.title} · {PLANNER_FORMAT_LABELS[item.format]}
            </p>
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
            aria-label="Close dialog"
          >
            <X className="size-4" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="plan-slot-date" className="text-xs font-medium text-muted-foreground">
                Planned Date (IST)
              </label>
              <Input
                id="plan-slot-date"
                type="date"
                min={todayDateKey}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={submitting}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="plan-slot-time" className="text-xs font-medium text-muted-foreground">
                Planned Time (IST)
              </label>
              <Input
                id="plan-slot-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                disabled={submitting}
                required
              />
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground -mt-1">
            Default 19:00 IST (Asia/Kolkata) convenience preset — editorial planning slot only, no auto-publish.
            {isExistingPast && existingDateKey ? ` Previous planned date (${existingDateKey}) was in the past; defaulted to a future IST date.` : ""}
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="plan-slot-series" className="text-xs font-medium text-muted-foreground">
                Series / Campaign (optional)
              </label>
              <Input
                id="plan-slot-series"
                list="plan-slot-series-list"
                value={seriesOrCampaign}
                onChange={(e) => setSeriesOrCampaign(e.target.value)}
                placeholder="e.g., AI Automation Sprint"
                maxLength={120}
                disabled={submitting}
              />
              {seriesSuggestions.length > 0 && (
                <datalist id="plan-slot-series-list">
                  {seriesSuggestions.map((series) => (
                    <option key={series} value={series} />
                  ))}
                </datalist>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="plan-slot-pillar" className="text-xs font-medium text-muted-foreground">
                Main Topic (optional)
              </label>
              <Input
                id="plan-slot-pillar"
                list="plan-slot-pillar-list"
                value={contentPillar}
                onChange={(e) => setContentPillar(e.target.value)}
                placeholder="e.g., n8n Workflows"
                maxLength={80}
                disabled={submitting}
              />
              {pillarSuggestions.length > 0 && (
                <datalist id="plan-slot-pillar-list">
                  {pillarSuggestions.map((pillar) => (
                    <option key={pillar} value={pillar} />
                  ))}
                </datalist>
              )}
            </div>
          </div>

          <div className="rounded-lg border bg-muted/40 p-3 text-xs flex items-start gap-2">
            <CalendarClock className="size-4 shrink-0 text-muted-foreground mt-0.5" />
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-foreground">
                {isApproved
                  ? "Saving sets status to Scheduled (approved + planned)"
                  : `Saving keeps status as ${PIPELINE_STATUS_LABELS[item.status as ContentPipelineStatus] ?? "Idea"} and adds a tentative plan on the calendar`}
              </span>
              <span className="text-muted-foreground">
                {isApproved
                  ? "Approved scripts become Scheduled slots; publishing remains manual."
                  : "Unapproved drafts stay tentative until reviewed and approved in Content Studio."}
              </span>
            </div>
          </div>

          {otherItemsOnSelectedDate > 0 && (
            <div
              role="status"
              className="rounded-lg border border-amber-400/70 bg-amber-50/70 p-3 text-xs text-amber-950 flex items-start gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span>
                {otherItemsOnSelectedDate} other active item
                {otherItemsOnSelectedDate === 1 ? "" : "s"} already planned on{" "}
                <span className="font-mono font-medium">{date}</span> (IST). You can still save this slot — conflict warnings are non-blocking.
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-xs text-destructive"
            >
              {errorMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  Saving Slot…
                </>
              ) : isReschedule ? (
                "Update Planned Slot"
              ) : (
                "Save Planned Slot"
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
