"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Loader2, Plus, X } from "lucide-react";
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
import { createQuickCalendarIdeaAction } from "@/app/studio/calendar/actions";
import type { CalendarAccountOption } from "@/lib/calendar/queries";
import {
  DEFAULT_CREATOR_TIMEZONE,
  DEFAULT_PLANNED_TIME_IST,
  getDefaultPlannedDateTime,
  getTodayDateKey,
} from "@/lib/calendar/timezone";
import {
  PLANNER_CONTENT_FORMATS,
  PLANNER_FORMAT_LABELS,
  type PlannerContentFormat,
} from "@/lib/studio/constants";
import type { StudioContentItem } from "@/lib/studio/schema";

export function QuickIdeaDialog({
  open,
  onOpenChange,
  scopedAccounts,
  prefillDateKey,
  pillarSuggestions = [],
  seriesSuggestions = [],
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scopedAccounts: CalendarAccountOption[];
  prefillDateKey?: string | null;
  pillarSuggestions?: string[];
  seriesSuggestions?: string[];
  onSuccess?: (result: { item: StudioContentItem; conflictCount: number }) => void;
}) {
  if (!open) {
    return null;
  }

  return (
    <QuickIdeaDialogBody
      key={prefillDateKey ?? "default"}
      onOpenChange={onOpenChange}
      scopedAccounts={scopedAccounts}
      prefillDateKey={prefillDateKey}
      pillarSuggestions={pillarSuggestions}
      seriesSuggestions={seriesSuggestions}
      onSuccess={onSuccess}
    />
  );
}

function QuickIdeaDialogBody({
  onOpenChange,
  scopedAccounts,
  prefillDateKey,
  pillarSuggestions = [],
  seriesSuggestions = [],
  onSuccess,
}: {
  onOpenChange: (open: boolean) => void;
  scopedAccounts: CalendarAccountOption[];
  prefillDateKey?: string | null;
  pillarSuggestions?: string[];
  seriesSuggestions?: string[];
  onSuccess?: (result: { item: StudioContentItem; conflictCount: number }) => void;
}) {
  const router = useRouter();
  const todayDateKey = getTodayDateKey(DEFAULT_CREATOR_TIMEZONE);
  const defaultSlot = useMemo(() => getDefaultPlannedDateTime(), []);

  const [accountId, setAccountId] = useState<string>(scopedAccounts[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [format, setFormat] = useState<PlannerContentFormat>("talking_head_reel");
  const [contentPillar, setContentPillar] = useState("");
  const [seriesOrCampaign, setSeriesOrCampaign] = useState("");
  const [includePlannedDate, setIncludePlannedDate] = useState(Boolean(prefillDateKey));
  const [date, setDate] = useState(prefillDateKey ?? defaultSlot.date);
  const [time, setTime] = useState(DEFAULT_PLANNED_TIME_IST);
  const [submittingMode, setSubmittingMode] = useState<"save" | "open" | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submittingMode) {
        onOpenChange(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submittingMode, onOpenChange]);

  const isBusy = submittingMode !== null;

  async function submitIdea(openInStudio: boolean) {
    if (!accountId) {
      setErrorMessage("Select an Instagram account in the active scope first.");
      return;
    }
    if (title.trim().length < 2) {
      setErrorMessage("Title must be at least 2 characters.");
      return;
    }

    setErrorMessage(null);
    setSubmittingMode(openInStudio ? "open" : "save");

    try {
      const res = await createQuickCalendarIdeaAction({
        accountId,
        title: title.trim(),
        topic: topic.trim() || null,
        format,
        contentPillar: contentPillar.trim() || null,
        seriesOrCampaign: seriesOrCampaign.trim() || null,
        plannedSlot: includePlannedDate
          ? {
              date,
              time,
              timezone: DEFAULT_CREATOR_TIMEZONE,
            }
          : null,
      });

      if (!res.ok) {
        setErrorMessage(res.error);
        setSubmittingMode(null);
        return;
      }

      setSubmittingMode(null);
      onOpenChange(false);

      if (openInStudio) {
        router.push(`/studio/${res.id}`);
        return;
      }

      onSuccess?.({ item: res.item, conflictCount: res.conflicts.length });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to save idea.");
      setSubmittingMode(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={() => {
        if (!isBusy) onOpenChange(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-idea-dialog-title"
        className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-sm max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="quick-idea-dialog-title" className="text-lg font-semibold">
              New Calendar Idea
            </h2>
            <p className="text-xs text-muted-foreground">
              Captures a manual idea draft with optional tentative IST date. No AI calls or auto-publishing.
            </p>
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={isBusy}
            onClick={() => onOpenChange(false)}
            aria-label="Close dialog"
          >
            <X className="size-4" />
          </Button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitIdea(false);
          }}
          className="mt-5 flex flex-col gap-4"
        >
          {scopedAccounts.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Instagram Account
              </label>
              <Select
                value={accountId}
                onValueChange={(v) => {
                  if (v) setAccountId(v);
                }}
                disabled={isBusy}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(v: string | null) => {
                      const found = scopedAccounts.find((a) => a.id === v);
                      return found ? `@${found.username}` : "Select account";
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {scopedAccounts.map((acct) => (
                    <SelectItem key={acct.id} value={acct.id}>
                      @{acct.username}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : scopedAccounts[0] ? (
            <div className="flex items-center justify-between text-xs rounded-lg border border-border bg-surface-low px-3 py-2">
              <span className="text-muted-foreground">Account</span>
              <Badge variant="outline" className="font-mono">
                @{scopedAccounts[0].username}
              </Badge>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="quick-idea-title" className="text-xs font-medium text-muted-foreground">
              Title <span className="text-destructive">*</span>
            </label>
            <Input
              id="quick-idea-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., 3 n8n webhook guardrails for production"
              maxLength={160}
              disabled={isBusy}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="quick-idea-topic" className="text-xs font-medium text-muted-foreground">
              Topic (optional)
            </label>
            <Input
              id="quick-idea-topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Short angle or problem statement"
              maxLength={240}
              disabled={isBusy}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Format
              </label>
              <Select
                value={format}
                onValueChange={(v) => {
                  if (v && v in PLANNER_FORMAT_LABELS) {
                    setFormat(v as PlannerContentFormat);
                  }
                }}
                disabled={isBusy}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(v: string | null) =>
                      v && v in PLANNER_FORMAT_LABELS
                        ? PLANNER_FORMAT_LABELS[v as PlannerContentFormat]
                        : "Select format"
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PLANNER_CONTENT_FORMATS.map((fmt) => (
                    <SelectItem key={fmt} value={fmt}>
                      {PLANNER_FORMAT_LABELS[fmt]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="quick-idea-pillar" className="text-xs font-medium text-muted-foreground">
                Main Topic (optional)
              </label>
              <Input
                id="quick-idea-pillar"
                list="quick-idea-pillar-list"
                value={contentPillar}
                onChange={(e) => setContentPillar(e.target.value)}
                placeholder="e.g., AI Agents"
                maxLength={80}
                disabled={isBusy}
              />
              {pillarSuggestions.length > 0 && (
                <datalist id="quick-idea-pillar-list">
                  {pillarSuggestions.map((pillar) => (
                    <option key={pillar} value={pillar} />
                  ))}
                </datalist>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="quick-idea-series" className="text-xs font-medium text-muted-foreground">
              Series / Campaign (optional)
            </label>
            <Input
              id="quick-idea-series"
              list="quick-idea-series-list"
              value={seriesOrCampaign}
              onChange={(e) => setSeriesOrCampaign(e.target.value)}
              placeholder="e.g., Weekly Automation Breakdown"
              maxLength={120}
              disabled={isBusy}
            />
            {seriesSuggestions.length > 0 && (
              <datalist id="quick-idea-series-list">
                {seriesSuggestions.map((series) => (
                  <option key={series} value={series} />
                ))}
              </datalist>
            )}
          </div>

          <div className="rounded-lg border border-border p-3 flex flex-col gap-3 bg-surface-low">
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includePlannedDate}
                onChange={(e) => setIncludePlannedDate(e.target.checked)}
                disabled={isBusy}
                className="size-3.5 accent-foreground"
              />
              <span>Set tentative IST date &amp; time on calendar</span>
            </label>

            {includePlannedDate && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="quick-idea-date" className="text-[11px] text-muted-foreground">
                      Tentative Date (IST)
                    </label>
                    <Input
                      id="quick-idea-date"
                      type="date"
                      min={todayDateKey}
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      disabled={isBusy}
                      required={includePlannedDate}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="quick-idea-time" className="text-[11px] text-muted-foreground">
                      Tentative Time (IST)
                    </label>
                    <Input
                      id="quick-idea-time"
                      type="time"
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                      disabled={isBusy}
                      required={includePlannedDate}
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Default 19:00 IST convenience preset — tentative editorial plan only (stays Planned · Idea until scripted and approved).
                </p>
              </>
            )}
          </div>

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
              disabled={isBusy}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={isBusy || scopedAccounts.length === 0}
            >
              {submittingMode === "save" ? (
                <>
                  <Loader2 className="animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Plus />
                  Save Idea
                </>
              )}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isBusy || scopedAccounts.length === 0}
              onClick={() => void submitIdea(true)}
            >
              {submittingMode === "open" ? (
                <>
                  <Loader2 className="animate-spin" />
                  Opening…
                </>
              ) : (
                <>
                  Save &amp; Open in Studio
                  <ArrowUpRight />
                </>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
