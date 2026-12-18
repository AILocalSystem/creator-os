import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { encryptToken } from "@/lib/social/token-crypto";
import type { MetricStatusCode } from "@/lib/analytics/metrics";
import {
  PlatformApiError,
  PlatformAuthError,
  PlatformRateLimitError,
  type NormalizedMediaInsightsResult,
} from "@/lib/social/provider";
import { createFixture } from "@/test-utils/fixture";
import { ScriptedInsightsProvider } from "@/test-utils/scripted-insights-provider";
import {
  runControlledInsightsBackfill,
  syncAccountInsights,
  syncContentInsights,
  syncEligibleMediaInsights,
} from "./sync-insights";

const NOW = new Date("2026-12-10T10:00:00.000Z");

async function cleanupAccountAnalytics(accountId: string) {
  await db.accountAnalyticsPeriodSnapshot.deleteMany({ where: { accountId } });
  await db.accountAnalyticsSnapshot.deleteMany({ where: { accountId } });
  await db.analyticsSnapshot.deleteMany({ where: { content: { accountId } } });
  await db.syncRun.deleteMany({ where: { accountId } });
}

test("demo accounts never invoke live InsightsProvider calls", async () => {
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `mock_${tag}`,
      status: "connected",
    },
  });
  const provider = new ScriptedInsightsProvider();
  try {
    const res = await syncAccountInsights(demoAccount.id, { provider, now: NOW });
    assert.equal(res.status, "demo_skipped");
    assert.equal(provider.accountCalls.length, 0);
  } finally {
    await cleanupAccountAnalytics(demoAccount.id);
    await db.account.delete({ where: { id: demoAccount.id } });
  }
});

test("pre-flight missing insights scope returns permission_missing without expiring account or wiping snapshots", async () => {
  const fixture = await createFixture();
  try {
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-tok"),
        tokenExpiresAt: new Date("2027-02-07T00:00:00Z"),
        scopes: "instagram_business_basic,instagram_business_manage_comments",
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixture.content.id,
        snapshotDateKey: "2026-12-09",
        views: 1500,
      },
    });

    const provider = new ScriptedInsightsProvider();
    const res = await syncAccountInsights(fixture.account.id, { provider, now: NOW });
    assert.equal(res.status, "permission_missing");
    assert.equal(provider.accountCalls.length, 0);

    const acct = await db.account.findUniqueOrThrow({ where: { id: fixture.account.id } });
    assert.equal(acct.status, "connected");
    const snapCount = await db.analyticsSnapshot.count({ where: { contentId: fixture.content.id } });
    assert.equal(snapCount, 1);
  } finally {
    await cleanupAccountAnalytics(fixture.account.id);
    await fixture.cleanup();
  }
});

test("pre-flight expired token marks account expired and skips provider calls", async () => {
  const fixture = await createFixture();
  try {
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("expired-tok"),
        tokenExpiresAt: new Date("2026-11-01T00:00:00Z"),
        scopes: "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_insights",
      },
    });
    const provider = new ScriptedInsightsProvider();
    const res = await syncAccountInsights(fixture.account.id, { provider, now: NOW });
    assert.equal(res.status, "auth_failed");
    if (res.status === "auth_failed") assert.equal(res.reason, "expired");
    assert.equal(provider.accountCalls.length, 0);

    const acct = await db.account.findUniqueOrThrow({ where: { id: fixture.account.id } });
    assert.equal(acct.status, "expired");
  } finally {
    await cleanupAccountAnalytics(fixture.account.id);
    await fixture.cleanup();
  }
});

test("syncAccountInsights persists daily vs period snapshots, tracks created/updated/unchanged counts, and enforces cooldown", async () => {
  const fixture = await createFixture();
  try {
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-tok-secret"),
        tokenExpiresAt: new Date("2027-02-07T00:00:00Z"),
        scopes: "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_insights",
      },
    });

    let reachDay = 900;
    let periodReach = 1500;
    let periodViews = 2200;
    const provider = new ScriptedInsightsProvider({
      onAccountInsights: () => ({
        apiVersion: "v26.0",
        followerCountTotal: 85,
        followerCountStatus: "ok",
        days: [
          {
            periodDateKey: "2026-12-08",
            periodStart: new Date("2026-12-07T18:30:00Z"),
            periodEnd: new Date("2026-12-08T18:30:00Z"),
            views: null,
            reach: 700,
            accountsEngaged: null,
            totalInteractions: null,
            profileViews: null,
            profileLinksTaps: null,
            follows: null,
            unfollows: null,
            metricStatus: { reach: "ok", follows: "threshold_unmet" },
          },
          {
            periodDateKey: "2026-12-09",
            periodStart: new Date("2026-12-08T18:30:00Z"),
            periodEnd: new Date("2026-12-09T18:30:00Z"),
            views: null,
            reach: reachDay,
            accountsEngaged: null,
            totalInteractions: null,
            profileViews: null,
            profileLinksTaps: null,
            follows: null,
            unfollows: null,
            metricStatus: { reach: "ok", follows: "threshold_unmet" },
          },
        ],
        periodSummary: {
          periodDateKeyStart: "2026-11-10",
          periodDateKeyEnd: "2026-12-09",
          periodStart: new Date("2026-11-10T10:00:00Z"),
          periodEnd: new Date("2026-12-10T10:00:00Z"),
          uniqueReach: periodReach,
          views: periodViews,
          accountsEngaged: 110,
          totalInteractions: 145,
          profileViews: null,
          profileLinksTaps: null,
          metricStatus: {
            uniqueReach: "ok",
            views: "ok",
            accountsEngaged: "ok",
            totalInteractions: "ok",
            profileLinksTaps: "unsupported",
          },
        },
        metricStatus: { follows: "threshold_unmet", uniqueReach: "ok", views: "ok" },
        rateLimit: { usagePercentMax: 10, estimatedTimeToRegainAccessMin: 0, shouldThrottle: false },
        rawMetadata: { apiVersion: "v26.0" },
      }),
    });

    const first = await syncAccountInsights(fixture.account.id, { provider, now: NOW });
    assert.equal(first.status, "success");
    if (first.status === "success") {
      assert.equal(first.daysSynced, 2);
      assert.equal(first.snapshotsCreated, 3); // 2 daily + 1 period
      assert.equal(first.snapshotsUpdated, 0);
      assert.equal(first.periodSnapshotsCreated, 1);
      assert.match(first.message ?? "", /3 created, 0 updated/);
    }

    // Within 15 min cooldown -> blocked unless force=true
    const cooledDown = await syncAccountInsights(fixture.account.id, {
      provider,
      now: new Date(NOW.getTime() + 5 * 60 * 1000),
    });
    assert.equal(cooledDown.status, "cooldown_active");
    assert.equal(provider.accountCalls.length, 1);

    // Repeat refresh with identical data -> 0 created, 0 updated, 3 unchanged
    const unchanged = await syncAccountInsights(fixture.account.id, {
      provider,
      now: new Date(NOW.getTime() + 5 * 60 * 1000),
      force: true,
    });
    assert.equal(unchanged.status, "success");
    if (unchanged.status === "success") {
      assert.equal(unchanged.snapshotsCreated, 0);
      assert.equal(unchanged.snapshotsUpdated, 0);
      assert.equal(unchanged.snapshotsSkippedUnchanged, 3);
    }

    // Updated day + updated period -> counts updates without duplicates, keeps period out of daily rows
    reachDay = 1050;
    periodReach = 1650;
    periodViews = 2500;
    const forced = await syncAccountInsights(fixture.account.id, {
      provider,
      now: new Date(NOW.getTime() + 6 * 60 * 1000),
      force: true,
    });
    assert.equal(forced.status, "success");
    if (forced.status === "success") {
      assert.equal(forced.snapshotsCreated, 0);
      assert.equal(forced.snapshotsUpdated, 2); // 1 changed daily + 1 changed period
      assert.equal(forced.snapshotsSkippedUnchanged, 1); // unchanged 2026-12-08
      assert.equal(forced.periodSnapshotsUpdated, 1);
    }

    const dailyRows = await db.accountAnalyticsSnapshot.findMany({
      where: { accountId: fixture.account.id },
      orderBy: { periodDateKey: "asc" },
    });
    assert.equal(dailyRows.length, 2);
    assert.equal(dailyRows[0].views, null, "period views must never be copied into daily rows");
    assert.equal(dailyRows[1].views, null, "period views must never be copied into daily rows");
    assert.equal(dailyRows[1].reach, 1050);
    assert.equal(dailyRows[1].followerCountTotal, 85);
    assert.equal(JSON.stringify(dailyRows).includes("valid-tok-secret"), false);

    const periodRows = await db.accountAnalyticsPeriodSnapshot.findMany({
      where: { accountId: fixture.account.id },
    });
    assert.equal(periodRows.length, 1);
    assert.equal(periodRows[0].status, "partial");
    assert.equal(periodRows[0].uniqueReach, 1650);
    assert.equal(periodRows[0].views, 2500);
    assert.equal(periodRows[0].profileLinksTaps, null);
    assert.equal(JSON.stringify(periodRows).includes("valid-tok-secret"), false);
  } finally {
    await cleanupAccountAnalytics(fixture.account.id);
    await fixture.cleanup();
  }
});

test("syncAccountInsights handles zero-result runs cleanly without creating empty snapshots", async () => {
  const fixture = await createFixture();
  try {
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-tok-zero"),
        tokenExpiresAt: new Date("2027-02-07T00:00:00Z"),
        scopes: "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_insights",
      },
    });

    const provider = new ScriptedInsightsProvider({
      onAccountInsights: () => ({
        apiVersion: "v26.0",
        followerCountTotal: null,
        followerCountStatus: "null_pending",
        days: [],
        periodSummary: null,
        metricStatus: {},
        rateLimit: { usagePercentMax: 5, estimatedTimeToRegainAccessMin: 0, shouldThrottle: false },
        rawMetadata: { apiVersion: "v26.0" },
      }),
    });

    const res = await syncAccountInsights(fixture.account.id, { provider, now: NOW });
    assert.equal(res.status, "success");
    if (res.status === "success") {
      assert.equal(res.daysSynced, 0);
      assert.equal(res.snapshotsCreated, 0);
      assert.equal(res.snapshotsUpdated, 0);
      assert.equal(res.periodSnapshotsCreated, 0);
      assert.match(res.message ?? "", /0 processed, 0 created, 0 updated/);

      const run = await db.syncRun.findUniqueOrThrow({ where: { id: res.syncRunId } });
      assert.equal(run.objectsFetched, 0);
    }

    assert.equal(await db.accountAnalyticsSnapshot.count({ where: { accountId: fixture.account.id } }), 0);
    assert.equal(await db.accountAnalyticsPeriodSnapshot.count({ where: { accountId: fixture.account.id } }), 0);
  } finally {
    await cleanupAccountAnalytics(fixture.account.id);
    await fixture.cleanup();
  }
});

test("syncContentInsights deduplicates unchanged same-day snapshots, appends on change, and preserves pending/zero semantics", async () => {
  const fixture = await createFixture();
  try {
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-tok"),
        tokenExpiresAt: new Date("2027-02-07T00:00:00Z"),
        scopes: "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_insights",
      },
    });
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        mediaProductType: "REELS",
        publishedAt: new Date(NOW.getTime() - 12 * 60 * 60 * 1000),
      },
    });

    let mode: "pending" | "zero" | "grown" = "pending";
    const provider = new ScriptedInsightsProvider({
      onMediaInsights: ({ platformMediaId }): NormalizedMediaInsightsResult => {
        if (mode === "pending") {
          const metricStatus: Record<string, MetricStatusCode> = {
            views: "null_pending",
            reach: "null_pending",
          };
          return {
            platformMediaId,
            apiVersion: "v26.0",
            status: "pending_processing",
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
            metricStatus,
            rateLimit: { usagePercentMax: 5, estimatedTimeToRegainAccessMin: 0, shouldThrottle: false },
            rawMetadata: { apiVersion: "v26.0" },
          };
        }
        return {
          platformMediaId,
          apiVersion: "v26.0",
          status: "ok",
          views: mode === "zero" ? 0 : 2500,
          reach: mode === "zero" ? 0 : 1800,
          likes: mode === "zero" ? 0 : 120,
          comments: mode === "zero" ? 0 : 14,
          shares: mode === "zero" ? 0 : 18,
          saves: mode === "zero" ? 0 : 48,
          totalInteractions: mode === "zero" ? 0 : 200,
          avgWatchTimeMs: mode === "zero" ? null : 14200,
          totalWatchTimeMs: mode === "zero" ? null : 35500000,
          profileVisits: null,
          followsGained: null,
          metricStatus: { views: "ok", reach: "ok", saves: "ok" },
          rateLimit: { usagePercentMax: 5, estimatedTimeToRegainAccessMin: 0, shouldThrottle: false },
          rawMetadata: { apiVersion: "v26.0" },
        };
      },
    });

    // 1. Pending (<48h) keeps metrics null (never 0)
    await syncContentInsights(fixture.content.id, { provider, now: NOW });
    let snaps = await db.analyticsSnapshot.findMany({
      where: { contentId: fixture.content.id },
      orderBy: { capturedAt: "asc" },
    });
    assert.equal(snaps.length, 1);
    assert.equal(snaps[0].status, "pending_processing");
    assert.equal(snaps[0].views, null);

    // 2. Same-day unchanged -> skips creating duplicate row
    const resUnchanged = await syncContentInsights(fixture.content.id, {
      provider,
      now: new Date(NOW.getTime() + 1000),
      force: true,
    });
    assert.equal(resUnchanged.status, "success");
    if (resUnchanged.status === "success") assert.equal(resUnchanged.snapshotsSkippedUnchanged, 1);
    assert.equal(await db.analyticsSnapshot.count({ where: { contentId: fixture.content.id } }), 1);

    // 3. Explicit zero -> creates new row with 0 and engagementRate = null (zero reach guard)
    mode = "zero";
    await syncContentInsights(fixture.content.id, {
      provider,
      now: new Date(NOW.getTime() + 2000),
      force: true,
    });
    snaps = await db.analyticsSnapshot.findMany({
      where: { contentId: fixture.content.id },
      orderBy: { capturedAt: "asc" },
    });
    assert.equal(snaps.length, 2);
    assert.equal(snaps[1].views, 0);
    assert.equal(snaps[1].engagementRate, null);

    // 4. Growth -> appends 3rd snapshot
    mode = "grown";
    await syncContentInsights(fixture.content.id, {
      provider,
      now: new Date(NOW.getTime() + 3000),
      force: true,
    });
    snaps = await db.analyticsSnapshot.findMany({
      where: { contentId: fixture.content.id },
      orderBy: { capturedAt: "asc" },
    });
    assert.equal(snaps.length, 3);
    assert.equal(snaps[2].views, 2500);
    assert.ok(Math.abs((snaps[2].engagementRate ?? 0) - (200 / 1800) * 100) < 0.001);
  } finally {
    await cleanupAccountAnalytics(fixture.account.id);
    await fixture.cleanup();
  }
});

test("syncEligibleMediaInsights halts on BUC >= 80% or PlatformRateLimitError while preserving partial progress", async () => {
  const fixture = await createFixture();
  try {
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-tok"),
        tokenExpiresAt: new Date("2027-02-07T00:00:00Z"),
        scopes: "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_insights",
      },
    });
    const post2 = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `media-2-${fixture.tag}`,
        contentType: "reel",
        mediaProductType: "REELS",
      },
    });
    const post3 = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `media-3-${fixture.tag}`,
        contentType: "reel",
        mediaProductType: "REELS",
      },
    });

    // Case A: BUC >= 80% on 1st item halts remaining loop cleanly
    let callIdx = 0;
    const bucProvider = new ScriptedInsightsProvider({
      onMediaInsights: ({ platformMediaId }) => {
        callIdx += 1;
        return {
          platformMediaId,
          apiVersion: "v26.0",
          status: "ok",
          views: 1000,
          reach: 800,
          likes: 50,
          comments: 5,
          shares: 3,
          saves: 12,
          totalInteractions: 70,
          avgWatchTimeMs: 11000,
          totalWatchTimeMs: 11000000,
          profileVisits: null,
          followsGained: null,
          metricStatus: { views: "ok" },
          rateLimit: {
            usagePercentMax: callIdx === 1 ? 84 : 10,
            estimatedTimeToRegainAccessMin: callIdx === 1 ? 15 : 0,
            shouldThrottle: callIdx === 1,
          },
          rawMetadata: { apiVersion: "v26.0" },
        };
      },
    });

    const bucRes = await syncEligibleMediaInsights(fixture.account.id, {
      provider: bucProvider,
      now: NOW,
      limit: 10,
    });
    assert.equal(bucRes.status, "success");
    if (bucRes.status === "success") {
      assert.equal(bucRes.mediaProcessed, 1);
      assert.equal(bucRes.haltedByRateLimit, true);
      assert.equal(bucRes.retryAfterMinutes, 15);
    }

    // Case B: PlatformRateLimitError on 2nd remaining post keeps 1st post snapshot & keeps account connected
    let rateCallIdx = 0;
    const rateErrProvider = new ScriptedInsightsProvider({
      onMediaInsights: ({ platformMediaId }) => {
        rateCallIdx += 1;
        if (rateCallIdx === 2) {
          throw new PlatformRateLimitError("Rate limit hit", { httpStatus: 429, metaErrorCode: 4 });
        }
        return {
          platformMediaId,
          apiVersion: "v26.0",
          status: "ok",
          views: 900,
          reach: 700,
          likes: 40,
          comments: 4,
          shares: 2,
          saves: 10,
          totalInteractions: 56,
          avgWatchTimeMs: 9000,
          totalWatchTimeMs: 8100000,
          profileVisits: null,
          followsGained: null,
          metricStatus: { views: "ok" },
          rateLimit: { usagePercentMax: 20, estimatedTimeToRegainAccessMin: 0, shouldThrottle: false },
          rawMetadata: { apiVersion: "v26.0" },
        };
      },
    });

    const rateRes = await syncEligibleMediaInsights(fixture.account.id, {
      provider: rateErrProvider,
      now: new Date(NOW.getTime() + 60_000),
      force: true,
      limit: 10,
    });
    assert.equal(rateRes.status, "rate_limited");
    if (rateRes.status === "rate_limited") {
      assert.equal(rateRes.mediaProcessed, 1);
    }
    const acctAfter = await db.account.findUniqueOrThrow({ where: { id: fixture.account.id } });
    assert.equal(acctAfter.status, "connected");

    // Case C: PlatformAuthError mid-loop sets Account.status = expired
    const authErrProvider = new ScriptedInsightsProvider({
      onMediaInsights: () => {
        throw new PlatformAuthError("Token revoked", { httpStatus: 401, metaErrorCode: 190 });
      },
    });
    const authRes = await syncEligibleMediaInsights(fixture.account.id, {
      provider: authErrProvider,
      now: new Date(NOW.getTime() + 120_000),
      force: true,
    });
    assert.equal(authRes.status, "auth_failed");
    const acctExpired = await db.account.findUniqueOrThrow({ where: { id: fixture.account.id } });
    assert.equal(acctExpired.status, "expired");

    assert.ok(post2.id && post3.id);
  } finally {
    await cleanupAccountAnalytics(fixture.account.id);
    await db.content.deleteMany({
      where: { accountId: fixture.account.id, id: { not: fixture.content.id } },
    });
    await fixture.cleanup();
  }
});

test("runControlledInsightsBackfill caps batch at 10, prioritizes unsynced posts, and isolates single-media failures", async () => {
  const fixture = await createFixture();
  try {
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-tok-backfill"),
        tokenExpiresAt: new Date("2027-02-07T00:00:00Z"),
        scopes: "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_insights",
      },
    });

    // Existing fixture.content already synced earlier with a saved snapshot that must be preserved
    await db.content.update({
      where: { id: fixture.content.id },
      data: { lastInsightsSyncAt: new Date(NOW.getTime() - 60 * 60 * 1000) },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixture.content.id,
        snapshotDateKey: "2026-12-09",
        status: "ok",
        views: 1500,
      },
    });

    // Create 12 unsynced posts
    const unsyncedIds: string[] = [];
    for (let i = 0; i < 12; i++) {
      const c = await db.content.create({
        data: {
          accountId: fixture.account.id,
          platform: "instagram",
          platformContentId: `unsynced-${i}-${fixture.tag}`,
          contentType: "reel",
          mediaProductType: "REELS",
          publishedAt: new Date(NOW.getTime() - (i + 1) * 86_400_000),
          lastInsightsSyncAt: null,
        },
      });
      unsyncedIds.push(c.id);
    }

    let idx = 0;
    const provider = new ScriptedInsightsProvider({
      onMediaInsights: ({ platformMediaId }) => {
        idx += 1;
        if (idx === 2) {
          throw new PlatformApiError("Transient single post API failure", { httpStatus: 500 });
        }
        return {
          platformMediaId,
          apiVersion: "v26.0",
          status: "partial",
          views: 800,
          reach: 600,
          likes: 20,
          comments: 2,
          shares: 1,
          saves: 5,
          totalInteractions: 28,
          avgWatchTimeMs: null,
          totalWatchTimeMs: null,
          profileVisits: null,
          followsGained: null,
          metricStatus: { views: "ok", reach: "ok", avgWatchTimeMs: "unsupported" },
          rateLimit: { usagePercentMax: 15, estimatedTimeToRegainAccessMin: 0, shouldThrottle: false },
          rawMetadata: { apiVersion: "v26.0" },
        };
      },
    });

    // Even if limit: 50 is requested, backfill caps strictly at 10 and prioritizes unsynced posts
    const res = await runControlledInsightsBackfill(fixture.account.id, {
      provider,
      now: NOW,
      limit: 50,
    });

    assert.equal(res.status, "success");
    if (res.status === "success") {
      assert.equal(provider.mediaCalls.length, 10, "backfill must cap at 10 posts max");
      assert.equal(res.mediaProcessed, 9);
      assert.equal(res.mediaFailed, 1);
      assert.equal(res.snapshotsCreated, 9);
      assert.equal(
        provider.mediaCalls.some((c) => c.platformMediaId === fixture.content.platformContentId),
        false,
        "already-synced post must not be processed while unsynced posts exist"
      );
    }

    // Earlier snapshot on fixture.content remains completely untouched
    const existingSnap = await db.analyticsSnapshot.findFirstOrThrow({
      where: { contentId: fixture.content.id },
    });
    assert.equal(existingSnap.views, 1500);
    assert.ok(unsyncedIds.length === 12);
  } finally {
    await cleanupAccountAnalytics(fixture.account.id);
    await db.content.deleteMany({
      where: { accountId: fixture.account.id, id: { not: fixture.content.id } },
    });
    await fixture.cleanup();
  }
});
