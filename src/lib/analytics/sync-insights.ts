import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { isDemoAccount } from "@/lib/accounts/account-mode";
import { toZonedDateKey } from "@/lib/calendar/timezone";
import { computeEngagementRateByReach } from "@/lib/analytics/metrics";
import {
  evaluateAccountInsightsHealth,
  sanitizeSyncErrorMessage,
} from "@/lib/instagram/sync-status";
import { decryptToken } from "@/lib/social/token-crypto";
import { InstagramProvider } from "@/lib/social/instagram-provider";
import {
  PlatformAuthError,
  PlatformPermissionError,
  PlatformRateLimitError,
  type InsightsProvider,
  type NormalizedMediaInsightsResult,
} from "@/lib/social/provider";

export const DEFAULT_INSIGHTS_COOLDOWN_MS = 15 * 60 * 1000;
const DEFAULT_ACCOUNT_LOOKBACK_DAYS = 30;
const MAX_ACCOUNT_LOOKBACK_DAYS = 90;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

export type InsightsSyncOutcome =
  | {
      status: "success";
      syncRunId: string;
      daysSynced?: number;
      mediaProcessed?: number;
      mediaFailed?: number;
      snapshotsCreated?: number;
      snapshotsUpdated?: number;
      snapshotsSkippedUnchanged?: number;
      periodSnapshotsCreated?: number;
      periodSnapshotsUpdated?: number;
      haltedByRateLimit?: boolean;
      retryAfterMinutes?: number | null;
      message?: string;
    }
  | {
      status: "cooldown_active";
      nextEligibleAt: string;
      message: string;
    }
  | {
      status: "demo_skipped";
      message: string;
    }
  | {
      status: "permission_missing";
      syncRunId?: string;
      message: string;
    }
  | {
      status: "auth_failed";
      syncRunId?: string;
      reason: "expired" | "missing_token" | "api_auth_error";
      message: string;
    }
  | {
      status: "rate_limited";
      syncRunId?: string;
      mediaProcessed?: number;
      snapshotsCreated?: number;
      message: string;
    }
  | {
      status: "error";
      syncRunId?: string;
      message: string;
    };

export interface SyncAccountInsightsOptions {
  provider?: InsightsProvider;
  now?: Date;
  lookbackDays?: number;
  force?: boolean;
  cooldownMs?: number;
  scopedAccountIds?: readonly string[];
}

export interface SyncContentInsightsOptions {
  provider?: InsightsProvider;
  now?: Date;
  force?: boolean;
  cooldownMs?: number;
  scopedAccountIds?: readonly string[];
}

export interface SyncBulkMediaInsightsOptions {
  provider?: InsightsProvider;
  now?: Date;
  limit?: number;
  force?: boolean;
  onlyUnsynced?: boolean;
  cooldownMs?: number;
  scopedAccountIds?: readonly string[];
}

async function finalizeSyncRun(
  syncRunId: string,
  status: "success" | "error",
  objectsFetched: number,
  errorMessage: string | null,
  finishedAt: Date
) {
  await db.syncRun
    .update({
      where: { id: syncRunId },
      data: {
        status,
        objectsFetched,
        errorMessage,
        finishedAt,
      },
    })
    .catch(() => {});
}

async function runAccountInsightsPreflight(
  accountId: string,
  syncType: "insights_account" | "insights_media",
  now: Date,
  scopedAccountIds?: readonly string[]
): Promise<
  | {
      ok: true;
      account: {
        id: string;
        platform: string;
        platformAccountId: string;
        username: string;
        status: string;
        accessTokenRef: string | null;
        scopes: string | null;
        tokenExpiresAt: Date | null;
      };
      accessToken: string;
      syncRunId: string;
    }
  | { ok: false; outcome: InsightsSyncOutcome }
> {
  if (scopedAccountIds && !scopedAccountIds.includes(accountId)) {
    return {
      ok: false,
      outcome: {
        status: "error",
        message: "Account is outside the active workspace scope.",
      },
    };
  }

  const account = await db.account.findUnique({
    where: { id: accountId },
    select: {
      id: true,
      platform: true,
      platformAccountId: true,
      username: true,
      status: true,
      accessTokenRef: true,
      scopes: true,
      tokenExpiresAt: true,
    },
  });

  if (!account) {
    return {
      ok: false,
      outcome: { status: "error", message: "Instagram account not found." },
    };
  }

  if (account.platform !== "instagram") {
    return {
      ok: false,
      outcome: {
        status: "error",
        message: "Insights sync is only supported for Instagram accounts.",
      },
    };
  }

  // Demo accounts must never hit live Meta endpoints
  if (isDemoAccount(account) || account.accessTokenRef === null) {
    if (isDemoAccount(account)) {
      return {
        ok: false,
        outcome: {
          status: "demo_skipped",
          message:
            "Demo accounts use seeded snapshots and never trigger live Meta Insights calls.",
        },
      };
    }
  }

  const health = evaluateAccountInsightsHealth(account, now);

  if (health.isExpired) {
    const message =
      "Instagram access token has expired. Please reconnect Instagram.";
    if (account.status !== "expired") {
      await db.account
        .update({ where: { id: account.id }, data: { status: "expired" } })
        .catch(() => {});
    }
    const syncRun = await db.syncRun.create({
      data: {
        accountId: account.id,
        syncType,
        status: "error",
        objectsFetched: 0,
        errorMessage: message,
        startedAt: now,
        finishedAt: now,
      },
    });
    return {
      ok: false,
      outcome: {
        status: "auth_failed",
        syncRunId: syncRun.id,
        reason: "expired",
        message,
      },
    };
  }

  if (!health.hasToken || account.status === "disconnected") {
    const message =
      account.status === "disconnected"
        ? "Instagram account is disconnected. Please reconnect Instagram."
        : "Account has no stored access token. Please reconnect Instagram.";
    const syncRun = await db.syncRun.create({
      data: {
        accountId: account.id,
        syncType,
        status: "error",
        objectsFetched: 0,
        errorMessage: message,
        startedAt: now,
        finishedAt: now,
      },
    });
    return {
      ok: false,
      outcome: {
        status: "auth_failed",
        syncRunId: syncRun.id,
        reason: "missing_token",
        message,
      },
    };
  }

  if (!health.hasInsightsPermission) {
    const message =
      "Missing instagram_business_manage_insights permission. Reconnect Instagram on /accounts to grant Insights access.";
    const syncRun = await db.syncRun.create({
      data: {
        accountId: account.id,
        syncType,
        status: "error",
        objectsFetched: 0,
        errorMessage: message,
        startedAt: now,
        finishedAt: now,
      },
    });
    await logger.warn("auth", "Insights sync skipped: missing insights scope", {
      accountId: account.id,
      syncRunId: syncRun.id,
    });
    return {
      ok: false,
      outcome: {
        status: "permission_missing",
        syncRunId: syncRun.id,
        message,
      },
    };
  }

  const syncRun = await db.syncRun.create({
    data: {
      accountId: account.id,
      syncType,
      status: "running",
      objectsFetched: 0,
      startedAt: now,
    },
  });

  const accessToken = decryptToken(account.accessTokenRef!);
  return { ok: true, account, accessToken, syncRunId: syncRun.id };
}

function hasAccountDayChanged(
  existing: {
    status: string;
    followerCountTotal: number | null;
    views: number | null;
    reach: number | null;
    accountsEngaged: number | null;
    totalInteractions: number | null;
    profileViews: number | null;
    profileLinksTaps: number | null;
    follows: number | null;
    unfollows: number | null;
    metricStatusJson: string | null;
  },
  incoming: {
    status: string;
    followerCountTotal: number | null;
    views: number | null;
    reach: number | null;
    accountsEngaged: number | null;
    totalInteractions: number | null;
    profileViews: number | null;
    profileLinksTaps: number | null;
    follows: number | null;
    unfollows: number | null;
    metricStatusJson: string;
  },
  updateFollowerTotal: boolean
): boolean {
  return (
    existing.status !== incoming.status ||
    (updateFollowerTotal && existing.followerCountTotal !== incoming.followerCountTotal) ||
    existing.views !== incoming.views ||
    existing.reach !== incoming.reach ||
    existing.accountsEngaged !== incoming.accountsEngaged ||
    existing.totalInteractions !== incoming.totalInteractions ||
    existing.profileViews !== incoming.profileViews ||
    existing.profileLinksTaps !== incoming.profileLinksTaps ||
    existing.follows !== incoming.follows ||
    existing.unfollows !== incoming.unfollows ||
    (existing.metricStatusJson ?? "{}") !== incoming.metricStatusJson
  );
}

function hasAccountPeriodChanged(
  existing: {
    status: string;
    followerCountTotal: number | null;
    uniqueReach: number | null;
    views: number | null;
    accountsEngaged: number | null;
    totalInteractions: number | null;
    profileViews: number | null;
    profileLinksTaps: number | null;
    metricStatusJson: string | null;
  },
  incoming: {
    status: string;
    followerCountTotal: number | null;
    uniqueReach: number | null;
    views: number | null;
    accountsEngaged: number | null;
    totalInteractions: number | null;
    profileViews: number | null;
    profileLinksTaps: number | null;
    metricStatusJson: string;
  }
): boolean {
  return (
    existing.status !== incoming.status ||
    existing.followerCountTotal !== incoming.followerCountTotal ||
    existing.uniqueReach !== incoming.uniqueReach ||
    existing.views !== incoming.views ||
    existing.accountsEngaged !== incoming.accountsEngaged ||
    existing.totalInteractions !== incoming.totalInteractions ||
    existing.profileViews !== incoming.profileViews ||
    existing.profileLinksTaps !== incoming.profileLinksTaps ||
    (existing.metricStatusJson ?? "{}") !== incoming.metricStatusJson
  );
}

/**
 * Syncs daily account-level Instagram Insights into `AccountAnalyticsSnapshot`
 * (idempotent by `[accountId, periodDateKey]`) and period-level aggregates into
 * `AccountAnalyticsPeriodSnapshot`, respecting cooldown and scopes.
 */
export async function syncAccountInsights(
  accountId: string,
  options: SyncAccountInsightsOptions = {}
): Promise<InsightsSyncOutcome> {
  const now = options.now ?? new Date();
  const cooldownMs = options.cooldownMs ?? DEFAULT_INSIGHTS_COOLDOWN_MS;

  if (!options.force) {
    const lastSuccess = await db.syncRun.findFirst({
      where: {
        accountId,
        syncType: "insights_account",
        status: "success",
      },
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true, startedAt: true },
    });
    const lastTs = lastSuccess?.finishedAt ?? lastSuccess?.startedAt ?? null;
    if (lastTs && now.getTime() - lastTs.getTime() < cooldownMs) {
      const nextEligible = new Date(lastTs.getTime() + cooldownMs);
      return {
        status: "cooldown_active",
        nextEligibleAt: nextEligible.toISOString(),
        message: "Account insights were recently refreshed. Try again after the cooldown window.",
      };
    }
  }

  const preflight = await runAccountInsightsPreflight(
    accountId,
    "insights_account",
    now,
    options.scopedAccountIds
  );
  if (!preflight.ok) {
    return preflight.outcome;
  }

  const { account, accessToken, syncRunId } = preflight;
  const provider = options.provider ?? new InstagramProvider();
  const lookbackDays = Math.max(
    1,
    Math.min(
      MAX_ACCOUNT_LOOKBACK_DAYS,
      options.lookbackDays ?? DEFAULT_ACCOUNT_LOOKBACK_DAYS
    )
  );
  const untilUnix = Math.floor(now.getTime() / 1000);
  const sinceUnix = untilUnix - lookbackDays * 24 * 60 * 60;

  try {
    const result = await provider.getAccountInsights(
      accessToken,
      account.platformAccountId,
      {
        sinceUnix,
        untilUnix,
        includeFollowerDelta: true,
        includePeriodTotals: true,
      }
    );

    // Keep daily snapshots strictly scoped to genuine returned daily time-series buckets.
    const dayBuckets = result.days;
    const latestKey =
      dayBuckets.length > 0
        ? dayBuckets[dayBuckets.length - 1]?.periodDateKey
        : undefined;

    let dailyCreated = 0;
    let dailyUpdated = 0;
    let dailyUnchanged = 0;

    if (dayBuckets.length > 0) {
      const existingRows = await db.accountAnalyticsSnapshot.findMany({
        where: {
          accountId: account.id,
          periodDateKey: { in: dayBuckets.map((d) => d.periodDateKey) },
        },
        select: {
          id: true,
          periodDateKey: true,
          status: true,
          followerCountTotal: true,
          views: true,
          reach: true,
          accountsEngaged: true,
          totalInteractions: true,
          profileViews: true,
          profileLinksTaps: true,
          follows: true,
          unfollows: true,
          metricStatusJson: true,
        },
      });
      const existingByDate = new Map(
        existingRows.map((row) => [row.periodDateKey, row])
      );

      for (const day of dayBuckets) {
        const mergedMetricStatus = {
          ...result.metricStatus,
          ...day.metricStatus,
        };
        const hasAnyPartial = Object.values(mergedMetricStatus).some(
          (s) => s !== "ok"
        );
        const dayStatus = hasAnyPartial ? "partial" : "ok";
        const isLatest = day.periodDateKey === latestKey;
        const updateFollowerTotal = isLatest && result.followerCountTotal !== null;
        const followerCountTotal = updateFollowerTotal
          ? result.followerCountTotal
          : null;
        const metricStatusJson = JSON.stringify(mergedMetricStatus);

        const existing = existingByDate.get(day.periodDateKey);
        if (!existing) {
          await db.accountAnalyticsSnapshot.create({
            data: {
              accountId: account.id,
              syncRunId,
              capturedAt: now,
              periodDateKey: day.periodDateKey,
              periodStart: day.periodStart,
              periodEnd: day.periodEnd,
              apiVersion: result.apiVersion,
              status: dayStatus,
              followerCountTotal,
              views: day.views,
              reach: day.reach,
              accountsEngaged: day.accountsEngaged,
              totalInteractions: day.totalInteractions,
              profileViews: day.profileViews,
              profileLinksTaps: day.profileLinksTaps,
              follows: day.follows,
              unfollows: day.unfollows,
              metricStatusJson,
              rawMetadata: JSON.stringify(result.rawMetadata),
            },
          });
          dailyCreated += 1;
        } else if (
          hasAccountDayChanged(
            existing,
            {
              status: dayStatus,
              followerCountTotal,
              views: day.views,
              reach: day.reach,
              accountsEngaged: day.accountsEngaged,
              totalInteractions: day.totalInteractions,
              profileViews: day.profileViews,
              profileLinksTaps: day.profileLinksTaps,
              follows: day.follows,
              unfollows: day.unfollows,
              metricStatusJson,
            },
            updateFollowerTotal
          )
        ) {
          await db.accountAnalyticsSnapshot.update({
            where: { id: existing.id },
            data: {
              syncRunId,
              capturedAt: now,
              periodStart: day.periodStart,
              periodEnd: day.periodEnd,
              apiVersion: result.apiVersion,
              status: dayStatus,
              ...(updateFollowerTotal ? { followerCountTotal } : {}),
              views: day.views,
              reach: day.reach,
              accountsEngaged: day.accountsEngaged,
              totalInteractions: day.totalInteractions,
              profileViews: day.profileViews,
              profileLinksTaps: day.profileLinksTaps,
              follows: day.follows,
              unfollows: day.unfollows,
              metricStatusJson,
              errorMessage: null,
              rawMetadata: JSON.stringify(result.rawMetadata),
            },
          });
          dailyUpdated += 1;
        } else {
          dailyUnchanged += 1;
        }
      }
    }

    let periodCreated = 0;
    let periodUpdated = 0;
    let periodUnchanged = 0;
    const summary = result.periodSummary;
    const hasAnySummaryValue = Boolean(
      summary &&
        (summary.uniqueReach !== null ||
          summary.views !== null ||
          summary.accountsEngaged !== null ||
          summary.totalInteractions !== null ||
          summary.profileViews !== null ||
          summary.profileLinksTaps !== null ||
          result.followerCountTotal !== null ||
          Object.keys(summary.metricStatus).length > 0)
    );

    if (summary && (hasAnySummaryValue || dayBuckets.length > 0)) {
      const periodStatusMap = {
        ...summary.metricStatus,
        ...(result.followerCountTotal !== null
          ? { followerCountTotal: result.followerCountStatus }
          : {}),
      };
      const statusVals = Object.values(periodStatusMap);
      const hasAnyOk = statusVals.some((s) => s === "ok");
      const hasNonOk = statusVals.some((s) => s !== "ok");
      const periodStatus = !hasAnyOk
        ? "unavailable"
        : hasNonOk
          ? "partial"
          : "ok";
      const periodMetricStatusJson = JSON.stringify(periodStatusMap);

      const existingPeriod = await db.accountAnalyticsPeriodSnapshot.findUnique({
        where: {
          accountId_rangeDays_periodDateKeyStart_periodDateKeyEnd: {
            accountId: account.id,
            rangeDays: lookbackDays,
            periodDateKeyStart: summary.periodDateKeyStart,
            periodDateKeyEnd: summary.periodDateKeyEnd,
          },
        },
        select: {
          id: true,
          status: true,
          followerCountTotal: true,
          uniqueReach: true,
          views: true,
          accountsEngaged: true,
          totalInteractions: true,
          profileViews: true,
          profileLinksTaps: true,
          metricStatusJson: true,
        },
      });

      if (!existingPeriod) {
        await db.accountAnalyticsPeriodSnapshot.create({
          data: {
            accountId: account.id,
            syncRunId,
            capturedAt: now,
            rangeDays: lookbackDays,
            periodDateKeyStart: summary.periodDateKeyStart,
            periodDateKeyEnd: summary.periodDateKeyEnd,
            periodStart: summary.periodStart,
            periodEnd: summary.periodEnd,
            apiVersion: result.apiVersion,
            status: periodStatus,
            followerCountTotal: result.followerCountTotal,
            uniqueReach: summary.uniqueReach,
            views: summary.views,
            accountsEngaged: summary.accountsEngaged,
            totalInteractions: summary.totalInteractions,
            profileViews: summary.profileViews,
            profileLinksTaps: summary.profileLinksTaps,
            metricStatusJson: periodMetricStatusJson,
            rawMetadata: JSON.stringify(result.rawMetadata),
          },
        });
        periodCreated = 1;
      } else if (
        hasAccountPeriodChanged(existingPeriod, {
          status: periodStatus,
          followerCountTotal: result.followerCountTotal,
          uniqueReach: summary.uniqueReach,
          views: summary.views,
          accountsEngaged: summary.accountsEngaged,
          totalInteractions: summary.totalInteractions,
          profileViews: summary.profileViews,
          profileLinksTaps: summary.profileLinksTaps,
          metricStatusJson: periodMetricStatusJson,
        })
      ) {
        await db.accountAnalyticsPeriodSnapshot.update({
          where: { id: existingPeriod.id },
          data: {
            syncRunId,
            capturedAt: now,
            periodStart: summary.periodStart,
            periodEnd: summary.periodEnd,
            apiVersion: result.apiVersion,
            status: periodStatus,
            followerCountTotal: result.followerCountTotal,
            uniqueReach: summary.uniqueReach,
            views: summary.views,
            accountsEngaged: summary.accountsEngaged,
            totalInteractions: summary.totalInteractions,
            profileViews: summary.profileViews,
            profileLinksTaps: summary.profileLinksTaps,
            metricStatusJson: periodMetricStatusJson,
            errorMessage: null,
            rawMetadata: JSON.stringify(result.rawMetadata),
          },
        });
        periodUpdated = 1;
      } else {
        periodUnchanged = 1;
      }
    }

    const totalCreated = dailyCreated + periodCreated;
    const totalUpdated = dailyUpdated + periodUpdated;
    const totalUnchanged = dailyUnchanged + periodUnchanged;
    const objectsFetched = dayBuckets.length + (periodCreated + periodUpdated + periodUnchanged);

    await finalizeSyncRun(syncRunId, "success", objectsFetched, null, now);
    await logger.info("sync", "Account insights synced", {
      accountId: account.id,
      syncRunId,
      daysSynced: dayBuckets.length,
      snapshotsCreated: totalCreated,
      snapshotsUpdated: totalUpdated,
      snapshotsSkippedUnchanged: totalUnchanged,
    });

    const periodNote =
      periodCreated > 0
        ? "period summary created"
        : periodUpdated > 0
          ? "period summary updated"
          : periodUnchanged > 0
            ? "period summary unchanged"
            : "no period summary";

    const message =
      dayBuckets.length === 0 && totalCreated === 0 && totalUpdated === 0
        ? "Account insights refreshed: 0 processed, 0 created, 0 updated (no metrics returned)."
        : `Account insights refreshed (${dayBuckets.length} daily processed: ${dailyCreated} daily created, ${dailyUpdated} daily updated${dailyUnchanged > 0 ? `, ${dailyUnchanged} daily unchanged` : ""}; ${periodNote} — ${totalCreated} created, ${totalUpdated} updated).`;

    return {
      status: "success",
      syncRunId,
      daysSynced: dayBuckets.length,
      snapshotsCreated: totalCreated,
      snapshotsUpdated: totalUpdated,
      snapshotsSkippedUnchanged: totalUnchanged,
      periodSnapshotsCreated: periodCreated,
      periodSnapshotsUpdated: periodUpdated,
      haltedByRateLimit: result.rateLimit.shouldThrottle,
      retryAfterMinutes: result.rateLimit.estimatedTimeToRegainAccessMin,
      message,
    };
  } catch (err) {
    return handleSyncError(account.id, syncRunId, err, now);
  }
}

function hasSnapshotMetricsChanged(
  latest: {
    status: string;
    views: number | null;
    reach: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    saves: number | null;
    totalInteractions: number | null;
    avgWatchTimeMs: number | null;
    totalWatchTimeMs: number | null;
    profileVisits: number | null;
    followsGained: number | null;
    metricStatusJson: string | null;
  },
  incoming: NormalizedMediaInsightsResult,
  incomingMetricStatusJson: string
): boolean {
  return (
    latest.status !== incoming.status ||
    latest.views !== incoming.views ||
    latest.reach !== incoming.reach ||
    latest.likes !== incoming.likes ||
    latest.comments !== incoming.comments ||
    latest.shares !== incoming.shares ||
    latest.saves !== incoming.saves ||
    latest.totalInteractions !== incoming.totalInteractions ||
    latest.avgWatchTimeMs !== incoming.avgWatchTimeMs ||
    latest.totalWatchTimeMs !== incoming.totalWatchTimeMs ||
    latest.profileVisits !== incoming.profileVisits ||
    latest.followsGained !== incoming.followsGained ||
    (latest.metricStatusJson ?? "{}") !== incomingMetricStatusJson
  );
}

async function persistMediaSnapshotIfChanged(params: {
  contentId: string;
  publishedAt: Date | null;
  syncRunId: string;
  now: Date;
  res: NormalizedMediaInsightsResult;
}): Promise<{ created: boolean }> {
  const { contentId, publishedAt, syncRunId, now, res } = params;

  // Distinguish <48h processing delay vs empty metrics cleanly
  let resolvedStatus = res.status;
  if (
    resolvedStatus === "pending_processing" &&
    publishedAt &&
    now.getTime() - publishedAt.getTime() > FORTY_EIGHT_HOURS_MS
  ) {
    resolvedStatus = "partial";
  }

  const normalizedRes: NormalizedMediaInsightsResult = {
    ...res,
    status: resolvedStatus,
  };

  const snapshotDateKey = toZonedDateKey(now, "Asia/Kolkata");
  const metricStatusJson = JSON.stringify(normalizedRes.metricStatus);
  const engagementRate = computeEngagementRateByReach({
    totalInteractions: normalizedRes.totalInteractions,
    likes: normalizedRes.likes,
    comments: normalizedRes.comments,
    shares: normalizedRes.shares,
    saves: normalizedRes.saves,
    reach: normalizedRes.reach,
  });

  const [sameDayExisting, latestSnapshot] = await Promise.all([
    db.analyticsSnapshot.findFirst({
      where: { contentId, snapshotDateKey },
      orderBy: { capturedAt: "desc" },
      select: { id: true },
    }),
    db.analyticsSnapshot.findFirst({
      where: { contentId },
      orderBy: { capturedAt: "desc" },
      select: {
        status: true,
        views: true,
        reach: true,
        likes: true,
        comments: true,
        shares: true,
        saves: true,
        totalInteractions: true,
        avgWatchTimeMs: true,
        totalWatchTimeMs: true,
        profileVisits: true,
        followsGained: true,
        metricStatusJson: true,
      },
    }),
  ]);

  const shouldAppend =
    !sameDayExisting ||
    !latestSnapshot ||
    hasSnapshotMetricsChanged(latestSnapshot, normalizedRes, metricStatusJson);

  let created = false;
  if (shouldAppend) {
    await db.analyticsSnapshot.create({
      data: {
        contentId,
        syncRunId,
        capturedAt: now,
        snapshotDateKey,
        apiVersion: normalizedRes.apiVersion,
        sourceType: "instagram_insights",
        status: normalizedRes.status,
        views: normalizedRes.views,
        reach: normalizedRes.reach,
        likes: normalizedRes.likes,
        comments: normalizedRes.comments,
        shares: normalizedRes.shares,
        saves: normalizedRes.saves,
        totalInteractions: normalizedRes.totalInteractions,
        avgWatchTimeMs: normalizedRes.avgWatchTimeMs,
        totalWatchTimeMs: normalizedRes.totalWatchTimeMs,
        profileVisits: normalizedRes.profileVisits,
        followsGained: normalizedRes.followsGained,
        engagementRate,
        metricStatusJson,
        errorMessage: normalizedRes.errorMessage
          ? sanitizeSyncErrorMessage(normalizedRes.errorMessage)
          : null,
        rawMetadata: JSON.stringify(normalizedRes.rawMetadata),
      },
    });
    created = true;
  }

  await db.content.update({
    where: { id: contentId },
    data: { lastInsightsSyncAt: now },
  });

  return { created };
}

/**
 * Refreshes Insights for a single published `Content` item.
 */
export async function syncContentInsights(
  contentId: string,
  options: SyncContentInsightsOptions = {}
): Promise<InsightsSyncOutcome> {
  const now = options.now ?? new Date();
  const cooldownMs = options.cooldownMs ?? DEFAULT_INSIGHTS_COOLDOWN_MS;

  const content = await db.content.findUnique({
    where: { id: contentId },
    select: {
      id: true,
      accountId: true,
      platform: true,
      platformContentId: true,
      contentType: true,
      mediaProductType: true,
      publishedAt: true,
      lastInsightsSyncAt: true,
    },
  });

  if (!content) {
    return { status: "error", message: "Published post not found." };
  }
  if (
    options.scopedAccountIds &&
    !options.scopedAccountIds.includes(content.accountId)
  ) {
    return {
      status: "error",
      message: "Published post is outside active account scope.",
    };
  }

  if (!options.force && content.lastInsightsSyncAt) {
    const elapsed = now.getTime() - content.lastInsightsSyncAt.getTime();
    if (elapsed < cooldownMs) {
      return {
        status: "cooldown_active",
        nextEligibleAt: new Date(
          content.lastInsightsSyncAt.getTime() + cooldownMs
        ).toISOString(),
        message: "Post insights were recently refreshed.",
      };
    }
  }

  const preflight = await runAccountInsightsPreflight(
    content.accountId,
    "insights_media",
    now,
    options.scopedAccountIds
  );
  if (!preflight.ok) {
    return preflight.outcome;
  }

  const { account, accessToken, syncRunId } = preflight;
  const provider = options.provider ?? new InstagramProvider();

  try {
    const res = await provider.getMediaInsights(
      accessToken,
      content.platformContentId,
      {
        mediaProductType: content.mediaProductType,
        mediaType: content.contentType,
      }
    );

    const { created } = await persistMediaSnapshotIfChanged({
      contentId: content.id,
      publishedAt: content.publishedAt,
      syncRunId,
      now,
      res,
    });

    await finalizeSyncRun(syncRunId, "success", 1, null, now);
    return {
      status: "success",
      syncRunId,
      mediaProcessed: 1,
      snapshotsCreated: created ? 1 : 0,
      snapshotsSkippedUnchanged: created ? 0 : 1,
      haltedByRateLimit: res.rateLimit.shouldThrottle,
      retryAfterMinutes: res.rateLimit.estimatedTimeToRegainAccessMin,
    };
  } catch (err) {
    return handleSyncError(account.id, syncRunId, err, now);
  }
}

/**
 * Refreshes Insights for eligible Instagram posts on an account within BUC budget,
 * respecting cooldowns and halting safely on rate-limit or auth/permission errors.
 */
export async function syncEligibleMediaInsights(
  accountId: string,
  options: SyncBulkMediaInsightsOptions = {}
): Promise<InsightsSyncOutcome> {
  const now = options.now ?? new Date();
  const cooldownMs = options.cooldownMs ?? DEFAULT_INSIGHTS_COOLDOWN_MS;
  const limit = Math.max(1, Math.min(50, options.limit ?? 15));

  const preflight = await runAccountInsightsPreflight(
    accountId,
    "insights_media",
    now,
    options.scopedAccountIds
  );
  if (!preflight.ok) {
    return preflight.outcome;
  }

  const { account, accessToken, syncRunId } = preflight;
  const provider = options.provider ?? new InstagramProvider();
  const cooldownCutoff = new Date(now.getTime() - cooldownMs);

  const candidates = await db.content.findMany({
    where: {
      accountId: account.id,
      platform: "instagram",
      ...(options.onlyUnsynced
        ? { lastInsightsSyncAt: null }
        : options.force
          ? {}
          : {
              OR: [
                { lastInsightsSyncAt: null },
                { lastInsightsSyncAt: { lte: cooldownCutoff } },
              ],
            }),
    },
    orderBy: [{ lastInsightsSyncAt: "asc" }, { publishedAt: "desc" }],
    take: limit,
    select: {
      id: true,
      platformContentId: true,
      contentType: true,
      mediaProductType: true,
      publishedAt: true,
      lastInsightsSyncAt: true,
    },
  });

  // Always prioritize never-refreshed posts (`lastInsightsSyncAt === null`) first
  candidates.sort((a, b) => {
    if (a.lastInsightsSyncAt === null && b.lastInsightsSyncAt !== null) return -1;
    if (a.lastInsightsSyncAt !== null && b.lastInsightsSyncAt === null) return 1;
    return 0;
  });

  if (candidates.length === 0) {
    await finalizeSyncRun(syncRunId, "success", 0, null, now);
    return {
      status: "success",
      syncRunId,
      mediaProcessed: 0,
      mediaFailed: 0,
      snapshotsCreated: 0,
      snapshotsSkippedUnchanged: 0,
      message: options.onlyUnsynced
        ? "All synced Instagram posts already have at least one Insights refresh attempt."
        : "All Instagram posts are within the 15-minute cooldown window.",
    };
  }

  let mediaProcessed = 0;
  let mediaFailed = 0;
  let snapshotsCreated = 0;
  let snapshotsSkippedUnchanged = 0;
  let haltedByRateLimit = false;
  let retryAfterMinutes: number | null = null;

  try {
    for (const item of candidates) {
      try {
        const res = await provider.getMediaInsights(
          accessToken,
          item.platformContentId,
          {
            mediaProductType: item.mediaProductType,
            mediaType: item.contentType,
          }
        );

        const { created } = await persistMediaSnapshotIfChanged({
          contentId: item.id,
          publishedAt: item.publishedAt,
          syncRunId,
          now,
          res,
        });

        mediaProcessed += 1;
        if (created) snapshotsCreated += 1;
        else snapshotsSkippedUnchanged += 1;

        if (res.rateLimit.shouldThrottle) {
          haltedByRateLimit = true;
          retryAfterMinutes = res.rateLimit.estimatedTimeToRegainAccessMin;
          break;
        }
      } catch (itemErr) {
        if (
          itemErr instanceof PlatformAuthError ||
          itemErr instanceof PlatformPermissionError ||
          itemErr instanceof PlatformRateLimitError
        ) {
          throw itemErr;
        }

        const sanitizedItemError = sanitizeSyncErrorMessage(
          itemErr instanceof Error ? itemErr.message : String(itemErr)
        );
        await persistMediaSnapshotIfChanged({
          contentId: item.id,
          publishedAt: item.publishedAt,
          syncRunId,
          now,
          res: {
            platformMediaId: item.platformContentId,
            apiVersion: "v26.0",
            status: "unavailable",
            views: null,
            reach: null,
            likes: null,
            comments: null,
            shares: null,
            saves: null,
            totalInteractions: null,
            avgWatchTimeMs: null,
            totalWatchTimeMs: null,
            profileVisits: null,
            followsGained: null,
            metricStatus: { views: "error" },
            rateLimit: {
              usagePercentMax: null,
              estimatedTimeToRegainAccessMin: null,
              shouldThrottle: false,
            },
            errorMessage: sanitizedItemError,
            rawMetadata: { error: sanitizedItemError },
          },
        });
        mediaFailed += 1;
      }
    }

    const parts: string[] = [];
    parts.push(
      `Posts backfill completed (${mediaProcessed} refreshed, ${snapshotsCreated} created, ${snapshotsSkippedUnchanged} unchanged${mediaFailed > 0 ? `, ${mediaFailed} failed` : ""}).`
    );
    if (haltedByRateLimit) {
      parts.push(
        `Stopped early near Meta BUC rate limit (${retryAfterMinutes ?? "wait"} min cooldown).`
      );
    }
    const note = parts.join(" ");

    await finalizeSyncRun(syncRunId, "success", mediaProcessed, note, now);
    return {
      status: "success",
      syncRunId,
      mediaProcessed,
      mediaFailed,
      snapshotsCreated,
      snapshotsSkippedUnchanged,
      haltedByRateLimit,
      retryAfterMinutes,
      message: note,
    };
  } catch (err) {
    return handleSyncError(account.id, syncRunId, err, now, {
      mediaProcessed,
      snapshotsCreated,
    });
  }
}

export const CONTROLLED_BACKFILL_MAX_BATCH = 10;

/**
 * Controlled Phase 7A.3 backfill: caps batch size at 10, prioritizes
 * never-refreshed posts first, preserves existing snapshots, isolates single-media
 * errors, and halts cleanly on BUC >= 80% / rate-limit / auth errors.
 */
export async function runControlledInsightsBackfill(
  accountId: string,
  options: SyncBulkMediaInsightsOptions = {}
): Promise<InsightsSyncOutcome> {
  const cappedLimit = Math.max(
    1,
    Math.min(CONTROLLED_BACKFILL_MAX_BATCH, options.limit ?? 5)
  );
  return syncEligibleMediaInsights(accountId, {
    ...options,
    limit: cappedLimit,
    onlyUnsynced: options.onlyUnsynced ?? true,
  });
}

async function handleSyncError(
  accountId: string,
  syncRunId: string,
  err: unknown,
  now: Date,
  partialProgress?: { mediaProcessed: number; snapshotsCreated: number }
): Promise<InsightsSyncOutcome> {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const message = sanitizeSyncErrorMessage(rawMsg);
  const objectsFetched = partialProgress?.mediaProcessed ?? 0;

  await finalizeSyncRun(syncRunId, "error", objectsFetched, message, now);

  if (err instanceof PlatformAuthError) {
    await db.account
      .update({ where: { id: accountId }, data: { status: "expired" } })
      .catch(() => {});
    await logger.error("auth", "Insights sync failed: auth rejected", {
      accountId,
      syncRunId,
      message,
    });
    return {
      status: "auth_failed",
      syncRunId,
      reason: "api_auth_error",
      message,
    };
  }

  if (err instanceof PlatformPermissionError) {
    await logger.warn("auth", "Insights sync failed: missing permission", {
      accountId,
      syncRunId,
      message,
    });
    return {
      status: "permission_missing",
      syncRunId,
      message,
    };
  }

  if (err instanceof PlatformRateLimitError) {
    await logger.warn("rate_limit", "Insights sync rate limited", {
      accountId,
      syncRunId,
      mediaProcessed: partialProgress?.mediaProcessed ?? 0,
      message,
    });
    return {
      status: "rate_limited",
      syncRunId,
      mediaProcessed: partialProgress?.mediaProcessed,
      snapshotsCreated: partialProgress?.snapshotsCreated,
      message,
    };
  }

  await logger.error("sync", "Insights sync failed", {
    accountId,
    syncRunId,
    message,
  });
  return {
    status: "error",
    syncRunId,
    message,
  };
}
