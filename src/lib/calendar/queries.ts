import type { MasterContent } from "@prisma/client";
import { db } from "@/lib/db";
import {
  getCalendarDisplayState,
  isNeedsReApproval,
  type CalendarDisplayState,
} from "@/lib/calendar/lifecycle";
import {
  DEFAULT_CREATOR_TIMEZONE,
  formatZonedDateTime,
  getCalendarMonthWindow,
  getCalendarWeekWindow,
  getTodayDateKey,
  isValidDateKey,
  toZonedDateKey,
  toZonedTimeKey,
} from "@/lib/calendar/timezone";
import {
  computeCalendarPlanningInsights,
  type CalendarPlanningInsights,
} from "@/lib/calendar/planning-insights";
import { toStudioContentItem, type StudioContentItem } from "@/lib/studio/generate-content";

export type CalendarViewMode = "month" | "week" | "agenda";

export interface CalendarAccountOption {
  id: string;
  platform: string;
  username: string;
  displayName: string | null;
}

export interface CalendarWorkspaceItem extends StudioContentItem {
  displayState: CalendarDisplayState;
  needsReApproval: boolean;
  plannedDateKey: string | null;
  plannedTimeIst: string | null;
  plannedDisplayIst: string | null;
  linkedPublishedPostCount: number;
}

export interface CalendarWorkspaceQueryParams {
  view?: CalendarViewMode;
  anchorDate?: string | null;
  status?: string | null;
  reviewStatus?: string | null;
  format?: string | null;
  contentPillar?: string | null;
  accountId?: string | null;
  search?: string | null;
  includeRejected?: boolean;
  now?: Date;
}

export interface CalendarWorkspaceData {
  view: CalendarViewMode;
  timezone: typeof DEFAULT_CREATOR_TIMEZONE;
  todayDateKey: string;
  anchorDateKey: string;
  window: {
    startDateKey: string;
    endDateKey: string;
    dateKeys: string[];
    monthKey: string;
    year: number;
    month: number;
  };
  items: CalendarWorkspaceItem[];
  itemsByDateKey: Record<string, CalendarWorkspaceItem[]>;
  upcomingPlanned: CalendarWorkspaceItem[];
  overduePlanned: CalendarWorkspaceItem[];
  approvedReadyQueue: CalendarWorkspaceItem[];
  unscheduledDraftsQueue: CalendarWorkspaceItem[];
  archivedItems: CalendarWorkspaceItem[];
  archivedCount: number;
  sameDayConflictCounts: Record<string, number>;
  accountDayConflictCounts: Record<string, number>;
  filterOptions: {
    pillars: string[];
    seriesOrCampaigns: string[];
    accounts: CalendarAccountOption[];
  };
  planningInsights: CalendarPlanningInsights;
}

function enrichCalendarItem(
  row: MasterContent,
  now: Date,
  linkedPublishedPostCount = 0
): CalendarWorkspaceItem {
  const dto = toStudioContentItem(row);
  const tz = dto.plannedTimezone ?? DEFAULT_CREATOR_TIMEZONE;
  const plannedDateKey = row.plannedFor ? toZonedDateKey(row.plannedFor, tz) : null;
  const plannedTimeIst = row.plannedFor ? toZonedTimeKey(row.plannedFor, tz) : null;
  const plannedDisplayIst = row.plannedFor
    ? formatZonedDateTime(row.plannedFor, tz)
    : null;

  return {
    ...dto,
    displayState: getCalendarDisplayState(
      {
        status: dto.status,
        reviewStatus: dto.reviewStatus,
        reviewedAt: dto.reviewedAt,
        plannedFor: dto.plannedFor,
      },
      now
    ),
    needsReApproval: isNeedsReApproval({
      status: dto.status,
      reviewStatus: dto.reviewStatus,
      reviewedAt: dto.reviewedAt,
    }),
    plannedDateKey,
    plannedTimeIst,
    plannedDisplayIst,
    linkedPublishedPostCount,
  };
}

function matchesNonStatusFilters(
  item: CalendarWorkspaceItem,
  params: CalendarWorkspaceQueryParams
): boolean {
  if (params.reviewStatus && params.reviewStatus !== "all") {
    if (item.reviewStatus !== params.reviewStatus) return false;
  }

  if (params.format && params.format !== "all") {
    if (item.format !== params.format) return false;
  }

  if (params.contentPillar && params.contentPillar !== "all") {
    if ((item.contentPillar ?? "") !== params.contentPillar) return false;
  }

  const search = params.search?.trim().toLowerCase();
  if (search) {
    const haystack = [
      item.title,
      item.topic,
      item.contentPillar,
      item.seriesOrCampaign,
      item.hook,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(search)) return false;
  }

  return true;
}

function matchesStatusFilter(
  item: CalendarWorkspaceItem,
  statusFilter: string | null | undefined,
  includeRejected: boolean
): boolean {
  const normalized = statusFilter?.trim();
  if (!includeRejected && normalized !== "rejected" && item.status === "rejected") {
    return false;
  }

  if (!normalized || normalized === "all") {
    return true;
  }
  if (normalized === "needs_reapproval") {
    return item.needsReApproval;
  }
  if (normalized === "tentative" || normalized === "planned_tentative") {
    return (
      item.plannedFor !== null &&
      item.reviewStatus !== "approved" &&
      item.status !== "rejected" &&
      item.status !== "published"
    );
  }
  if (normalized === "overdue") {
    return item.displayState === "scheduled_overdue";
  }
  return item.status === normalized;
}

function sortPlannedAsc(a: CalendarWorkspaceItem, b: CalendarWorkspaceItem): number {
  const aMs = a.plannedFor ? new Date(a.plannedFor).getTime() : Number.MAX_SAFE_INTEGER;
  const bMs = b.plannedFor ? new Date(b.plannedFor).getTime() : Number.MAX_SAFE_INTEGER;
  if (aMs !== bMs) return aMs - bMs;
  return a.title.localeCompare(b.title);
}

function sortUpdatedDesc(a: CalendarWorkspaceItem, b: CalendarWorkspaceItem): number {
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

export async function getCalendarWorkspaceData(
  scopedAccounts: readonly CalendarAccountOption[],
  queryParams: CalendarWorkspaceQueryParams = {}
): Promise<CalendarWorkspaceData> {
  const now = queryParams.now ?? new Date();
  const view: CalendarViewMode =
    queryParams.view === "week" || queryParams.view === "agenda"
      ? queryParams.view
      : "month";
  const todayDateKey = getTodayDateKey(DEFAULT_CREATOR_TIMEZONE, now);
  const anchorDateKey =
    queryParams.anchorDate && isValidDateKey(queryParams.anchorDate)
      ? queryParams.anchorDate
      : todayDateKey;

  const monthWindow = getCalendarMonthWindow(anchorDateKey, DEFAULT_CREATOR_TIMEZONE);
  const weekWindow = getCalendarWeekWindow(anchorDateKey, DEFAULT_CREATOR_TIMEZONE);
  const activeRange = view === "week" ? weekWindow : monthWindow;

  const scopedAccountIds = scopedAccounts.map((a) => a.id);
  const requestedAccountId = queryParams.accountId?.trim();
  const effectiveAccountIds =
    requestedAccountId && requestedAccountId !== "all"
      ? scopedAccountIds.includes(requestedAccountId)
        ? [requestedAccountId]
        : []
      : scopedAccountIds;

  const emptyResult = (): CalendarWorkspaceData => ({
    view,
    timezone: DEFAULT_CREATOR_TIMEZONE,
    todayDateKey,
    anchorDateKey,
    window: {
      startDateKey: activeRange.startDateKey,
      endDateKey: activeRange.endDateKey,
      dateKeys: activeRange.dateKeys,
      monthKey: monthWindow.monthKey,
      year: monthWindow.year,
      month: monthWindow.month,
    },
    items: [],
    itemsByDateKey: {},
    upcomingPlanned: [],
    overduePlanned: [],
    approvedReadyQueue: [],
    unscheduledDraftsQueue: [],
    archivedItems: [],
    archivedCount: 0,
    sameDayConflictCounts: {},
    accountDayConflictCounts: {},
    filterOptions: {
      pillars: [],
      seriesOrCampaigns: [],
      accounts: [...scopedAccounts],
    },
    planningInsights: computeCalendarPlanningInsights([], {
      linkedPostCountByMasterId: {},
      unlinkedPublishedPostsCount: 0,
    }),
  });

  if (effectiveAccountIds.length === 0) {
    return emptyResult();
  }

  const [rows, contentPillars, igContents] = await Promise.all([
    db.masterContent.findMany({
      where: {
        accountId: { in: effectiveAccountIds },
      },
      orderBy: [{ plannedFor: "asc" }, { updatedAt: "desc" }],
    }),
    db.contentPillar.findMany({
      orderBy: { name: "asc" },
      select: { name: true },
    }),
    db.content.findMany({
      where: {
        accountId: { in: effectiveAccountIds },
        platform: "instagram",
      },
      select: {
        masterContentId: true,
        isStandalone: true,
      },
    }),
  ]);

  const linkedPostCountByMasterId: Record<string, number> = {};
  let unlinkedPublishedPostsCount = 0;
  for (const post of igContents) {
    if (post.masterContentId) {
      linkedPostCountByMasterId[post.masterContentId] =
        (linkedPostCountByMasterId[post.masterContentId] ?? 0) + 1;
    } else if (!post.isStandalone) {
      unlinkedPublishedPostsCount += 1;
    }
  }

  const sameDayConflictCounts: Record<string, number> = {};
  const accountDayConflictCounts: Record<string, number> = {};
  const pillarSet = new Set<string>(contentPillars.map((p) => p.name));
  const seriesSet = new Set<string>();
  let archivedCount = 0;

  const enrichedItems: CalendarWorkspaceItem[] = [];
  for (const row of rows) {
    if (row.contentPillar?.trim()) {
      pillarSet.add(row.contentPillar.trim());
    }
    if (row.seriesOrCampaign?.trim()) {
      seriesSet.add(row.seriesOrCampaign.trim());
    }
    if (row.status === "rejected") {
      archivedCount += 1;
    }

    const enriched = enrichCalendarItem(
      row,
      now,
      linkedPostCountByMasterId[row.id] ?? 0
    );
    enrichedItems.push(enriched);

    if (enriched.status !== "rejected" && enriched.plannedDateKey) {
      sameDayConflictCounts[enriched.plannedDateKey] =
        (sameDayConflictCounts[enriched.plannedDateKey] ?? 0) + 1;
      const acctDayKey = `${enriched.accountId}:${enriched.plannedDateKey}`;
      accountDayConflictCounts[acctDayKey] =
        (accountDayConflictCounts[acctDayKey] ?? 0) + 1;
    }
  }

  const includeRejected = Boolean(queryParams.includeRejected);
  const filteredItems = enrichedItems.filter(
    (item) =>
      matchesNonStatusFilters(item, queryParams) &&
      matchesStatusFilter(item, queryParams.status, includeRejected)
  );

  const windowDateKeySet = new Set(activeRange.dateKeys);
  const itemsByDateKey: Record<string, CalendarWorkspaceItem[]> = {};
  const upcomingPlanned: CalendarWorkspaceItem[] = [];
  const overduePlanned: CalendarWorkspaceItem[] = [];
  const approvedReadyQueue: CalendarWorkspaceItem[] = [];
  const unscheduledDraftsQueue: CalendarWorkspaceItem[] = [];

  for (const item of filteredItems) {
    if (item.status === "rejected") {
      continue;
    }

    if (item.plannedFor !== null && item.plannedDateKey !== null) {
      if (windowDateKeySet.has(item.plannedDateKey)) {
        const bucket = itemsByDateKey[item.plannedDateKey] ?? [];
        bucket.push(item);
        itemsByDateKey[item.plannedDateKey] = bucket;
      }

      if (item.status !== "published") {
        const plannedMs = new Date(item.plannedFor).getTime();
        if (plannedMs < now.getTime()) {
          overduePlanned.push(item);
        } else {
          upcomingPlanned.push(item);
        }
      }
      continue;
    }

    if (item.status === "published") {
      continue;
    }

    if (item.status === "ready" && item.reviewStatus === "approved") {
      approvedReadyQueue.push(item);
    } else {
      unscheduledDraftsQueue.push(item);
    }
  }

  for (const dateKey of Object.keys(itemsByDateKey)) {
    itemsByDateKey[dateKey].sort(sortPlannedAsc);
  }
  upcomingPlanned.sort(sortPlannedAsc);
  overduePlanned.sort(sortPlannedAsc);
  approvedReadyQueue.sort(sortUpdatedDesc);
  unscheduledDraftsQueue.sort(sortUpdatedDesc);

  const archivedItems =
    includeRejected || queryParams.status === "rejected"
      ? filteredItems.filter((item) => item.status === "rejected").sort(sortUpdatedDesc)
      : [];

  return {
    view,
    timezone: DEFAULT_CREATOR_TIMEZONE,
    todayDateKey,
    anchorDateKey,
    window: {
      startDateKey: activeRange.startDateKey,
      endDateKey: activeRange.endDateKey,
      dateKeys: activeRange.dateKeys,
      monthKey: monthWindow.monthKey,
      year: monthWindow.year,
      month: monthWindow.month,
    },
    items: filteredItems,
    itemsByDateKey,
    upcomingPlanned,
    overduePlanned,
    approvedReadyQueue,
    unscheduledDraftsQueue,
    archivedItems,
    archivedCount,
    sameDayConflictCounts,
    accountDayConflictCounts,
    filterOptions: {
      pillars: [...pillarSet].sort((a, b) => a.localeCompare(b)),
      seriesOrCampaigns: [...seriesSet].sort((a, b) => a.localeCompare(b)),
      accounts: [...scopedAccounts],
    },
    planningInsights: computeCalendarPlanningInsights(enrichedItems, {
      linkedPostCountByMasterId,
      unlinkedPublishedPostsCount,
    }),
  };
}
