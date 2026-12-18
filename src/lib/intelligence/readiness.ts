import { db } from "@/lib/db";
import { toZonedDateKey } from "@/lib/calendar/timezone";
import { parseMetricStatusJson, type MetricStatusCode } from "@/lib/analytics/metrics";
import {
  parseStagedAiSuggestion,
  resolveEffectiveContentMetadata,
  type EffectiveContentMetadata,
  type StagedClassificationSuggestion,
} from "@/lib/intelligence/classification-constants";

export interface HistoricalPostReadinessRow {
  id: string;
  accountId: string;
  accountUsername: string;
  platform: string;
  platformContentId: string;
  contentType: string;
  mediaProductType: string | null;
  title: string | null;
  caption: string | null;
  url: string | null;
  publishedAt: string | null;
  publishedDateKeyIst: string | null;
  lastInsightsSyncAt: string | null;
  isStandalone: boolean;
  masterContent: {
    id: string;
    title: string;
    status: string;
    contentPillar: string | null;
  } | null;
  snapshotStatus: string | null;
  snapshotCapturedAt: string | null;
  snapshotErrorMessage: string | null;
  metricStatus: Partial<Record<string, MetricStatusCode>>;
  unsupportedMetricKeys: string[];
  hasRetentionExpiredMetric: boolean;
  hasPermissionDeniedMetric: boolean;
  views: number | null;
  reach: number | null;
  avgWatchTimeMs: number | null;
  durationSec: number | null;
  classification: {
    id: string;
    pillar: string | null;
    editorialFormat: string | null;
    language: string | null;
    tone: string | null;
    hookText: string | null;
    hookTextOrigin: string | null;
    hookPattern: string | null;
    ctaText: string | null;
    ctaType: string | null;
    classificationSource: string;
    aiConfidence: number | null;
    manuallyVerified: boolean;
    notes: string | null;
    updatedAt: string;
  } | null;
  stagedAiSuggestion: StagedClassificationSuggestion | null;
  effective: EffectiveContentMetadata;
}

export interface AccountReadinessSummary {
  totalSyncedPosts: number;
  evaluatedOkCount: number;
  evaluatedPartialCount: number;
  evaluatedTotalCount: number;
  notYetRefreshedCount: number;
  pendingProcessingCount: number;
  retentionExpiredCount: number;
  errorOrPermissionCount: number;
  postsWithUnsupportedMetricsCount: number;
  unsupportedMetricSlotsCount: number;
  classificationCompleteCount: number;
  classificationIncompleteCount: number;
  coreCompleteCount: number;
  coreIncompleteCount: number;
  classificationUnclassifiedCount: number;
  aiPendingReviewCount: number;
  masterLinkedCount: number;
  manuallyVerifiedCount: number;
  aiInferredAcceptedCount: number;
  availablePillars: string[];
}

export interface Phase7ReadinessWorkspaceData {
  summary: AccountReadinessSummary;
  posts: HistoricalPostReadinessRow[];
}

/**
 * Computes account-scoped Phase 7A readiness metrics (Insights coverage,
 * unsupported/pending/expired/error counts, and editorial classification coverage)
 * alongside full historical post rows for inspection and classification.
 */
export async function getPhase7ReadinessData(
  scopedAccountIds: readonly string[],
  accountUsernameMap?: ReadonlyMap<string, string>
): Promise<Phase7ReadinessWorkspaceData> {
  if (scopedAccountIds.length === 0) {
    return {
      summary: {
        totalSyncedPosts: 0,
        evaluatedOkCount: 0,
        evaluatedPartialCount: 0,
        evaluatedTotalCount: 0,
        notYetRefreshedCount: 0,
        pendingProcessingCount: 0,
        retentionExpiredCount: 0,
        errorOrPermissionCount: 0,
        postsWithUnsupportedMetricsCount: 0,
        unsupportedMetricSlotsCount: 0,
        classificationCompleteCount: 0,
        classificationIncompleteCount: 0,
        coreCompleteCount: 0,
        coreIncompleteCount: 0,
        classificationUnclassifiedCount: 0,
        aiPendingReviewCount: 0,
        masterLinkedCount: 0,
        manuallyVerifiedCount: 0,
        aiInferredAcceptedCount: 0,
        availablePillars: [],
      },
      posts: [],
    };
  }

  const contents = await db.content.findMany({
    where: { accountId: { in: [...scopedAccountIds] } },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    include: {
      account: { select: { id: true, username: true } },
      masterContent: {
        select: {
          id: true,
          title: true,
          status: true,
          contentPillar: true,
          format: true,
          hook: true,
          cta: true,
          briefJson: true,
          scriptPackageJson: true,
          publishingAssetsJson: true,
        },
      },
      classification: true,
      snapshots: {
        orderBy: { capturedAt: "desc" },
        take: 3,
      },
    },
  });

  let evaluatedOkCount = 0;
  let evaluatedPartialCount = 0;
  let notYetRefreshedCount = 0;
  let pendingProcessingCount = 0;
  let retentionExpiredCount = 0;
  let errorOrPermissionCount = 0;
  let postsWithUnsupportedMetricsCount = 0;
  let unsupportedMetricSlotsCount = 0;
  let classificationCompleteCount = 0;
  let classificationIncompleteCount = 0;
  let coreCompleteCount = 0;
  let coreIncompleteCount = 0;
  let classificationUnclassifiedCount = 0;
  let aiPendingReviewCount = 0;
  let masterLinkedCount = 0;
  let manuallyVerifiedCount = 0;
  let aiInferredAcceptedCount = 0;

  const pillarSet = new Set<string>();

  const posts: HistoricalPostReadinessRow[] = contents.map((item) => {
    const latestSnap = item.snapshots[0] ?? null;
    const numericSnap =
      item.snapshots.find(
        (s) =>
          s.views !== null ||
          s.reach !== null ||
          s.likes !== null ||
          s.comments !== null ||
          s.saves !== null ||
          s.shares !== null
      ) ?? latestSnap;
    const metricStatus = parseMetricStatusJson(latestSnap?.metricStatusJson);
    const statusValues = Object.values(metricStatus);

    const unsupportedMetricKeys = Object.entries(metricStatus)
      .filter(([, v]) => v === "unsupported")
      .map(([k]) => k);
    const hasRetentionExpiredMetric = statusValues.includes("retention_expired");
    const hasPermissionDeniedMetric =
      statusValues.includes("permission_denied") ||
      latestSnap?.status === "permission_missing";

    if (!latestSnap) {
      notYetRefreshedCount += 1;
    } else if (latestSnap.status === "ok") {
      evaluatedOkCount += 1;
    } else if (latestSnap.status === "partial") {
      evaluatedPartialCount += 1;
    } else if (latestSnap.status === "pending_processing") {
      pendingProcessingCount += 1;
    } else if (hasRetentionExpiredMetric) {
      retentionExpiredCount += 1;
    } else if (
      latestSnap.status === "error" ||
      latestSnap.status === "unavailable" ||
      latestSnap.status === "permission_missing"
    ) {
      errorOrPermissionCount += 1;
    }

    if (
      latestSnap &&
      latestSnap.status !== "pending_processing" &&
      statusValues.includes("null_pending")
    ) {
      // Already counted as partial if status === "partial"; surface only if needed
    }
    if (hasRetentionExpiredMetric && latestSnap?.status !== "unavailable") {
      // Ensure retention-expired metrics surfaced cleanly
      if (latestSnap?.status === "partial") {
        retentionExpiredCount += 1;
      }
    }
    if (hasPermissionDeniedMetric && latestSnap?.status === "partial") {
      errorOrPermissionCount += 1;
    }

    if (unsupportedMetricKeys.length > 0) {
      postsWithUnsupportedMetricsCount += 1;
      unsupportedMetricSlotsCount += unsupportedMetricKeys.length;
    }

    const cls = item.classification;
    const stagedAiSuggestion = parseStagedAiSuggestion(cls?.aiSuggestionJson);
    const effective = resolveEffectiveContentMetadata({
      content: item,
      classification: cls,
    });

    if (effective.pillar) {
      pillarSet.add(effective.pillar);
    }

    if (effective.isComplete) {
      classificationCompleteCount += 1;
    } else {
      classificationIncompleteCount += 1;
    }
    if (effective.isCoreComplete) {
      coreCompleteCount += 1;
    } else {
      coreIncompleteCount += 1;
    }

    if (effective.effectiveSource === "unclassified") {
      classificationUnclassifiedCount += 1;
    } else if (effective.effectiveSource === "master_synced") {
      masterLinkedCount += 1;
    } else if (
      effective.effectiveSource === "manual" ||
      (effective.effectiveSource === "ai_inferred" && effective.manuallyVerified)
    ) {
      manuallyVerifiedCount += 1;
    } else if (effective.effectiveSource === "ai_inferred") {
      if (
        cls &&
        (cls.pillar || cls.editorialFormat || cls.hookPattern || cls.ctaType)
      ) {
        aiInferredAcceptedCount += 1;
      } else {
        classificationUnclassifiedCount += 1;
      }
    }

    if (stagedAiSuggestion && !effective.manuallyVerified) {
      aiPendingReviewCount += 1;
    }

    return {
      id: item.id,
      accountId: item.accountId,
      accountUsername:
        accountUsernameMap?.get(item.accountId) ??
        item.account.username ??
        "unknown",
      platform: item.platform,
      platformContentId: item.platformContentId,
      contentType: item.contentType,
      mediaProductType: item.mediaProductType,
      title: item.title,
      caption: item.caption,
      url: item.url,
      publishedAt: item.publishedAt ? item.publishedAt.toISOString() : null,
      publishedDateKeyIst: item.publishedAt
        ? toZonedDateKey(item.publishedAt, "Asia/Kolkata")
        : null,
      lastInsightsSyncAt: item.lastInsightsSyncAt
        ? item.lastInsightsSyncAt.toISOString()
        : null,
      isStandalone: item.isStandalone,
      masterContent: item.masterContent
        ? {
            id: item.masterContent.id,
            title: item.masterContent.title,
            status: item.masterContent.status,
            contentPillar: item.masterContent.contentPillar,
          }
        : null,
      snapshotStatus: latestSnap?.status ?? null,
      snapshotCapturedAt: latestSnap?.capturedAt
        ? latestSnap.capturedAt.toISOString()
        : null,
      snapshotErrorMessage: latestSnap?.errorMessage ?? null,
      metricStatus,
      unsupportedMetricKeys,
      hasRetentionExpiredMetric,
      hasPermissionDeniedMetric,
      views: numericSnap?.views ?? null,
      reach: numericSnap?.reach ?? null,
      avgWatchTimeMs: numericSnap?.avgWatchTimeMs ?? null,
      durationSec: effective.durationSec,
      classification: cls
        ? {
            id: cls.id,
            pillar: cls.pillar,
            editorialFormat: cls.editorialFormat,
            language: cls.language,
            tone: cls.tone,
            hookText: cls.hookText,
            hookTextOrigin: cls.hookTextOrigin,
            hookPattern: cls.hookPattern,
            ctaText: cls.ctaText,
            ctaType: cls.ctaType,
            classificationSource: cls.classificationSource,
            aiConfidence: cls.aiConfidence,
            manuallyVerified: cls.manuallyVerified,
            notes: cls.notes,
            updatedAt: cls.updatedAt.toISOString(),
          }
        : null,
      stagedAiSuggestion,
      effective,
    };
  });

  return {
    summary: {
      totalSyncedPosts: contents.length,
      evaluatedOkCount,
      evaluatedPartialCount,
      evaluatedTotalCount: evaluatedOkCount + evaluatedPartialCount,
      notYetRefreshedCount,
      pendingProcessingCount,
      retentionExpiredCount,
      errorOrPermissionCount,
      postsWithUnsupportedMetricsCount,
      unsupportedMetricSlotsCount,
      classificationCompleteCount,
      classificationIncompleteCount,
      coreCompleteCount,
      coreIncompleteCount,
      classificationUnclassifiedCount,
      aiPendingReviewCount,
      masterLinkedCount,
      manuallyVerifiedCount,
      aiInferredAcceptedCount,
      availablePillars: [...pillarSet].sort(),
    },
    posts,
  };
}
