"use client";

import Link from "next/link";
import { ArrowUpRight, CalendarPlus, CheckCircle2, FileEdit } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CalendarDisplayStateBadge,
  ReviewStatusBadge,
} from "@/components/studio/studio-status-badges";
import type { CalendarWorkspaceItem } from "@/lib/calendar/queries";
import { PLANNER_FORMAT_LABELS } from "@/lib/studio/constants";

function getStudioHref(item: CalendarWorkspaceItem): string {
  if (!item.scriptPackage && !item.script && item.sourceKind === "recommendation") {
    return `/studio/new?draftId=${item.id}`;
  }
  return `/studio/${item.id}`;
}

export function PlanningQueuesRail({
  approvedReadyQueue,
  unscheduledDraftsQueue,
  accountUsernames,
  onPlanItem,
  onSelectItem,
}: {
  approvedReadyQueue: CalendarWorkspaceItem[];
  unscheduledDraftsQueue: CalendarWorkspaceItem[];
  accountUsernames: Record<string, string>;
  onPlanItem: (item: CalendarWorkspaceItem) => void;
  onSelectItem: (item: CalendarWorkspaceItem) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="gap-1">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
              Ready to Plan (Approved)
            </CardTitle>
            <Badge variant="secondary">{approvedReadyQueue.length}</Badge>
          </div>
          <CardDescription className="text-xs">
            Approved scripts without a planned IST slot yet.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-2.5">
          {approvedReadyQueue.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No unscheduled approved scripts right now.
            </p>
          ) : (
            approvedReadyQueue.map((item) => {
              const username = accountUsernames[item.accountId];
              return (
                <div
                  key={item.id}
                  className="rounded-lg border p-3 flex flex-col gap-2 bg-background"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <CalendarDisplayStateBadge displayState={item.displayState} />
                    {username && (
                      <span className="text-[11px] font-mono text-muted-foreground">
                        @{username}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="text-left text-xs font-medium leading-snug hover:underline underline-offset-4 cursor-pointer"
                  >
                    {item.title}
                  </button>

                  <div className="flex flex-wrap gap-1">
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                      {PLANNER_FORMAT_LABELS[item.format]}
                    </Badge>
                    {item.contentPillar && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                        {item.contentPillar}
                      </Badge>
                    )}
                    {item.sourceKind === "recommendation" && (
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal">
                        From Idea
                      </Badge>
                    )}
                    {item.sourceContext?.experiment && (
                      <Badge
                        variant="outline"
                        className="h-4 px-1.5 text-[10px] font-normal border-amber-400/70 text-amber-900 dark:border-amber-700 dark:text-amber-200"
                      >
                        Experiment
                      </Badge>
                    )}
                    {item.linkedPublishedPostCount > 0 && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-mono">
                        {item.linkedPublishedPostCount} Published Post
                        {item.linkedPublishedPostCount === 1 ? "" : "s"}
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Button
                      type="button"
                      size="xs"
                      onClick={() => onPlanItem(item)}
                    >
                      <CalendarPlus />
                      Schedule Slot
                    </Button>
                    <Link href={getStudioHref(item)}>
                      <Button type="button" size="xs" variant="outline">
                        Open in Studio
                        <ArrowUpRight />
                      </Button>
                    </Link>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="gap-1">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <FileEdit className="size-4 text-muted-foreground" />
              Unplanned Drafts
            </CardTitle>
            <Badge variant="outline">{unscheduledDraftsQueue.length}</Badge>
          </div>
          <CardDescription className="text-xs">
            Ideas and scripts in review. Assign a tentative date or continue editing in Studio.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-2.5">
          {unscheduledDraftsQueue.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No unplanned ideas or in-review drafts.
            </p>
          ) : (
            unscheduledDraftsQueue.map((item) => {
              const username = accountUsernames[item.accountId];
              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-dashed p-3 flex flex-col gap-2 bg-muted/20"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <ReviewStatusBadge reviewStatus={item.reviewStatus} />
                    {username && (
                      <span className="text-[11px] font-mono text-muted-foreground">
                        @{username}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="text-left text-xs font-medium leading-snug hover:underline underline-offset-4 cursor-pointer"
                  >
                    {item.title}
                  </button>

                  <div className="flex flex-wrap gap-1">
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                      {PLANNER_FORMAT_LABELS[item.format]}
                    </Badge>
                    {item.contentPillar && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                        {item.contentPillar}
                      </Badge>
                    )}
                    {item.sourceKind === "recommendation" && (
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal">
                        From Idea
                      </Badge>
                    )}
                    {item.sourceContext?.experiment && (
                      <Badge
                        variant="outline"
                        className="h-4 px-1.5 text-[10px] font-normal border-amber-400/70 text-amber-900 dark:border-amber-700 dark:text-amber-200"
                      >
                        Experiment
                      </Badge>
                    )}
                    {item.linkedPublishedPostCount > 0 && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-mono">
                        {item.linkedPublishedPostCount} Published Post
                        {item.linkedPublishedPostCount === 1 ? "" : "s"}
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => onPlanItem(item)}
                    >
                      <CalendarPlus />
                      Set Tentative Date
                    </Button>
                    <Link href={getStudioHref(item)}>
                      <Button type="button" size="xs" variant="ghost">
                        Open in Studio
                        <ArrowUpRight />
                      </Button>
                    </Link>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
