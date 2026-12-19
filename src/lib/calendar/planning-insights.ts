// Strictly client-safe Milestone 7E.3 calendar planning insights.
// Never import `@/lib/db`, `@/lib/env`, `@prisma/client`, `@/lib/ai/*`, `node:*`,
// or perform runtime imports from `@/lib/calendar/queries`.

import type { CalendarWorkspaceItem } from "@/lib/calendar/queries";
import {
  PLANNER_FORMAT_LABELS,
  type CalendarDisplayState,
  type PlannerContentFormat,
} from "@/lib/studio/constants";

export interface CalendarMainTopicSlice {
  mainTopic: string;
  plannedCount: number;
  totalCount: number;
  shareOfPlannedPct: number | null;
  shareOfTotalPct: number | null;
}

export interface CalendarFormatSlice {
  format: PlannerContentFormat;
  label: string;
  plannedCount: number;
  totalCount: number;
  shareOfPlannedPct: number | null;
}

export interface CalendarActiveExperimentItem {
  masterContentId: string;
  title: string;
  mainTopic: string | null;
  whatToChangeOrTest: string;
  whatToObserve: string;
  plannedDisplayIst: string | null;
  status: string;
  displayState: CalendarDisplayState;
  linkedPostCount: number;
}

export interface CalendarPlannedVsPublishedSummary {
  activeCount: number;
  plannedCount: number;
  approvedScheduledCount: number;
  publishedOrLinkedDraftsCount: number;
  linkedPublishedPostsCount: number;
  unlinkedPublishedPostsCount: number;
}

export interface CalendarImbalanceWarning {
  id: string;
  kind: "topic_concentration" | "format_concentration" | "missing_main_topic";
  headline: string;
  detail: string;
}

export interface CalendarPlanningInsights {
  activeItemCount: number;
  mainTopicDistribution: CalendarMainTopicSlice[];
  unassignedTopicCount: number;
  formatDistribution: CalendarFormatSlice[];
  recommendationBackedCount: number;
  manualCount: number;
  activeExperiments: CalendarActiveExperimentItem[];
  plannedVsPublished: CalendarPlannedVsPublishedSummary;
  imbalanceWarnings: CalendarImbalanceWarning[];
}

function isPlannedItem(item: CalendarWorkspaceItem): boolean {
  return item.plannedFor !== null && item.status !== "published";
}

function computeSharePct(count: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((count / denominator) * 100);
}

/**
 * Computes non-blocking planning balance, experiment tracking, and
 * planned-vs-published counts strictly over active (non-rejected) drafts.
 */
export function computeCalendarPlanningInsights(
  items: readonly CalendarWorkspaceItem[],
  metadata: {
    linkedPostCountByMasterId: Record<string, number>;
    unlinkedPublishedPostsCount: number;
  }
): CalendarPlanningInsights {
  const activeItems = items.filter((item) => item.status !== "rejected");
  const activePlannedItems = activeItems.filter(isPlannedItem);
  const totalActive = activeItems.length;
  const totalPlanned = activePlannedItems.length;

  const topicMap = new Map<string, { plannedCount: number; totalCount: number }>();
  const formatMap = new Map<
    PlannerContentFormat,
    { plannedCount: number; totalCount: number }
  >();

  let unassignedTopicCount = 0;
  let recommendationBackedCount = 0;
  let manualCount = 0;
  let approvedScheduledCount = 0;
  let publishedOrLinkedDraftsCount = 0;
  let linkedPublishedPostsCount = 0;
  const activeExperiments: Array<
    CalendarActiveExperimentItem & { _sortPlannedMs: number; _sortUpdatedMs: number }
  > = [];

  for (const item of activeItems) {
    const planned = isPlannedItem(item);
    const linkedPostCount =
      metadata.linkedPostCountByMasterId[item.id] ??
      item.linkedPublishedPostCount ??
      0;
    linkedPublishedPostsCount += Number.isFinite(linkedPostCount)
      ? linkedPostCount
      : 0;

    if (item.sourceKind === "recommendation") {
      recommendationBackedCount += 1;
    } else {
      manualCount += 1;
    }

    if (item.status === "scheduled") {
      approvedScheduledCount += 1;
    }

    if (item.status === "published" || linkedPostCount > 0) {
      publishedOrLinkedDraftsCount += 1;
    }

    const topic = item.contentPillar?.trim() || null;
    if (!topic) {
      unassignedTopicCount += 1;
    } else {
      const existing = topicMap.get(topic) ?? { plannedCount: 0, totalCount: 0 };
      existing.totalCount += 1;
      if (planned) existing.plannedCount += 1;
      topicMap.set(topic, existing);
    }

    const existingFormat = formatMap.get(item.format) ?? {
      plannedCount: 0,
      totalCount: 0,
    };
    existingFormat.totalCount += 1;
    if (planned) existingFormat.plannedCount += 1;
    formatMap.set(item.format, existingFormat);

    const experiment = item.sourceContext?.experiment;
    if (experiment) {
      const plannedMs = item.plannedFor
        ? new Date(item.plannedFor).getTime()
        : Number.MAX_SAFE_INTEGER;
      const updatedMs = new Date(item.updatedAt).getTime();
      activeExperiments.push({
        masterContentId: item.id,
        title: item.title,
        mainTopic: topic,
        whatToChangeOrTest: experiment.whatToChangeOrTest,
        whatToObserve: experiment.whatToObserve,
        plannedDisplayIst: item.plannedDisplayIst,
        status: item.status,
        displayState: item.displayState,
        linkedPostCount,
        _sortPlannedMs: Number.isFinite(plannedMs)
          ? plannedMs
          : Number.MAX_SAFE_INTEGER,
        _sortUpdatedMs: Number.isFinite(updatedMs) ? updatedMs : 0,
      });
    }
  }

  const mainTopicDistribution: CalendarMainTopicSlice[] = [...topicMap.entries()]
    .map(([mainTopic, counts]) => ({
      mainTopic,
      plannedCount: counts.plannedCount,
      totalCount: counts.totalCount,
      shareOfPlannedPct: computeSharePct(counts.plannedCount, totalPlanned),
      shareOfTotalPct: computeSharePct(counts.totalCount, totalActive),
    }))
    .sort((a, b) => {
      if (b.plannedCount !== a.plannedCount) return b.plannedCount - a.plannedCount;
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
      return a.mainTopic.localeCompare(b.mainTopic);
    });

  const formatDistribution: CalendarFormatSlice[] = [...formatMap.entries()]
    .map(([format, counts]) => ({
      format,
      label: PLANNER_FORMAT_LABELS[format] ?? format,
      plannedCount: counts.plannedCount,
      totalCount: counts.totalCount,
      shareOfPlannedPct: computeSharePct(counts.plannedCount, totalPlanned),
    }))
    .sort((a, b) => {
      if (b.plannedCount !== a.plannedCount) return b.plannedCount - a.plannedCount;
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
      return a.label.localeCompare(b.label);
    });

  activeExperiments.sort((a, b) => {
    if (a._sortPlannedMs !== b._sortPlannedMs) {
      return a._sortPlannedMs - b._sortPlannedMs;
    }
    return b._sortUpdatedMs - a._sortUpdatedMs;
  });

  const imbalanceWarnings: CalendarImbalanceWarning[] = [];

  if (totalPlanned >= 4 && mainTopicDistribution.length > 0) {
    const topTopic = mainTopicDistribution[0];
    if (topTopic.plannedCount / totalPlanned >= 0.7) {
      const pct = Math.round((topTopic.plannedCount / totalPlanned) * 100);
      imbalanceWarnings.push({
        id: "topic-concentration",
        kind: "topic_concentration",
        headline: `${topTopic.mainTopic} is ${pct}% of planned items`,
        detail: `${topTopic.plannedCount} of ${totalPlanned} planned items share the same main topic. You can keep this focus if intentional, or mix in another topic to keep testing.`,
      });
    }
  }

  const plannedFormats = formatDistribution.filter((f) => f.plannedCount > 0);
  if (totalPlanned >= 4 && plannedFormats.length === 1) {
    const onlyFormat = plannedFormats[0];
    imbalanceWarnings.push({
      id: "format-concentration",
      kind: "format_concentration",
      headline: `All ${totalPlanned} planned items use ${onlyFormat.label}`,
      detail: `Nothing is blocked — keep this format if it fits your workflow, or consider trying another format when you want variety.`,
    });
  }

  if (unassignedTopicCount >= 3) {
    imbalanceWarnings.push({
      id: "missing-main-topic",
      kind: "missing_main_topic",
      headline: `${unassignedTopicCount} active drafts have no main topic`,
      detail:
        "Adding a main topic helps your future topic balance and verified post learning stay easier to read.",
    });
  }

  return {
    activeItemCount: totalActive,
    mainTopicDistribution,
    unassignedTopicCount,
    formatDistribution,
    recommendationBackedCount,
    manualCount,
    activeExperiments: activeExperiments.map((entry) => ({
      masterContentId: entry.masterContentId,
      title: entry.title,
      mainTopic: entry.mainTopic,
      whatToChangeOrTest: entry.whatToChangeOrTest,
      whatToObserve: entry.whatToObserve,
      plannedDisplayIst: entry.plannedDisplayIst,
      status: entry.status,
      displayState: entry.displayState,
      linkedPostCount: entry.linkedPostCount,
    })),
    plannedVsPublished: {
      activeCount: totalActive,
      plannedCount: totalPlanned,
      approvedScheduledCount,
      publishedOrLinkedDraftsCount,
      linkedPublishedPostsCount,
      unlinkedPublishedPostsCount: metadata.unlinkedPublishedPostsCount,
    },
    imbalanceWarnings,
  };
}
