import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { encryptToken } from "@/lib/social/token-crypto";
import { createFixture } from "@/test-utils/fixture";
import { ScriptedInsightsProvider } from "@/test-utils/scripted-insights-provider";
import {
  linkContentToMasterContentAction,
  listReconciliationCandidatesAction,
  refreshAccountInsightsAction,
  refreshContentInsightsAction,
  refreshEligibleMediaInsightsAction,
  runControlledInsightsBackfillAction,
  saveContentClassificationAction,
  setContentStandaloneAction,
  suggestContentClassificationAction,
  unlinkContentFromMasterContentAction,
} from "./actions";

const NOW = new Date("2026-12-10T10:00:00.000Z");

test("analytics server actions enforce Zod validation and Real vs Demo scope isolation", async () => {
  const realFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `mock_${tag}`,
      status: "connected",
    },
  });
  const demoContent = await db.content.create({
    data: {
      accountId: demoAccount.id,
      platform: "instagram",
      platformContentId: `mock-post-${tag}`,
      contentType: "reel",
      mediaProductType: "REELS",
    },
  });
  const demoMaster = await db.masterContent.create({
    data: {
      accountId: demoAccount.id,
      title: "Demo Master Draft",
      status: "ready",
    },
  });

  try {
    // Zod validation errors
    const invalidLink = await linkContentToMasterContentAction({
      contentId: "",
      masterContentId: "x",
    });
    assert.equal(invalidLink.ok, false);
    if (!invalidLink.ok) assert.equal(invalidLink.code, "validation_error");

    const invalidRefresh = await refreshAccountInsightsAction({
      accountId: realFixture.account.id,
      lookbackDays: 999,
    });
    assert.equal(invalidRefresh.status, "error");

    // Cross-scope (Demo targets rejected when active Real account exists)
    const demoCandidates = await listReconciliationCandidatesAction({
      contentId: demoContent.id,
    });
    assert.equal(demoCandidates.ok, false);
    if (!demoCandidates.ok) assert.equal(demoCandidates.code, "forbidden");

    const demoLink = await linkContentToMasterContentAction({
      contentId: demoContent.id,
      masterContentId: demoMaster.id,
    });
    assert.equal(demoLink.ok, false);
    if (!demoLink.ok) assert.equal(demoLink.code, "forbidden");

    const demoStandalone = await setContentStandaloneAction({
      contentId: demoContent.id,
      isStandalone: true,
    });
    assert.equal(demoStandalone.ok, false);
    if (!demoStandalone.ok) assert.equal(demoStandalone.code, "forbidden");

    const demoRefresh = await refreshAccountInsightsAction(
      { accountId: demoAccount.id },
      { provider: new ScriptedInsightsProvider(), now: NOW }
    );
    assert.equal(demoRefresh.status, "error");
    assert.match(demoRefresh.message ?? "", /outside the active workspace scope/i);
  } finally {
    await db.content.delete({ where: { id: demoContent.id } });
    await db.masterContent.delete({ where: { id: demoMaster.id } });
    await db.account.delete({ where: { id: demoAccount.id } });
    await realFixture.cleanup();
  }
});

test("analytics server actions execute scoped link/unlink/standalone and mocked insights refresh flows", async () => {
  const fixture = await createFixture();
  try {
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-tok"),
        tokenExpiresAt: new Date("2027-02-07T00:00:00Z"),
        scopes:
          "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_insights",
      },
    });
    const master = await db.masterContent.create({
      data: {
        accountId: fixture.account.id,
        title: "Real Action Test Draft",
        status: "ready",
        reviewStatus: "approved",
      },
    });

    const candidates = await listReconciliationCandidatesAction({
      contentId: fixture.content.id,
    });
    assert.equal(candidates.ok, true);
    if (candidates.ok) {
      assert.equal(candidates.candidates.length, 1);
    }

    const linked = await linkContentToMasterContentAction({
      contentId: fixture.content.id,
      masterContentId: master.id,
      markMasterContentPublished: true,
    });
    assert.equal(linked.ok, true);
    if (linked.ok) {
      assert.equal(linked.masterContentStatus, "published");
    }

    const unlinked = await unlinkContentFromMasterContentAction({
      contentId: fixture.content.id,
      revertStatus: true,
    });
    assert.equal(unlinked.ok, true);
    if (unlinked.ok) {
      assert.equal(unlinked.revertedMasterContentStatus, "ready");
    }

    const standalone = await setContentStandaloneAction({
      contentId: fixture.content.id,
      isStandalone: true,
    });
    assert.equal(standalone.ok, true);

    const provider = new ScriptedInsightsProvider({
      onAccountInsights: () => ({
        apiVersion: "v26.0",
        followerCountTotal: 150,
        followerCountStatus: "ok",
        days: [
          {
            periodDateKey: "2026-12-09",
            periodStart: new Date("2026-12-08T18:30:00Z"),
            periodEnd: new Date("2026-12-09T18:30:00Z"),
            views: null,
            reach: 700,
            accountsEngaged: null,
            totalInteractions: null,
            profileViews: null,
            profileLinksTaps: null,
            follows: 4,
            unfollows: 1,
            metricStatus: { reach: "ok", follows: "ok", unfollows: "ok" },
          },
        ],
        periodSummary: {
          periodDateKeyStart: "2026-11-10",
          periodDateKeyEnd: "2026-12-09",
          periodStart: new Date("2026-11-10T10:00:00Z"),
          periodEnd: new Date("2026-12-10T10:00:00Z"),
          uniqueReach: 14500,
          views: 21000,
          accountsEngaged: 890,
          totalInteractions: 1120,
          profileViews: null,
          profileLinksTaps: 42,
          metricStatus: {
            uniqueReach: "ok",
            views: "ok",
            accountsEngaged: "ok",
            totalInteractions: "ok",
            profileLinksTaps: "ok",
          },
        },
        metricStatus: { views: "ok", reach: "ok" },
        rateLimit: {
          usagePercentMax: 5,
          estimatedTimeToRegainAccessMin: 0,
          shouldThrottle: false,
        },
        rawMetadata: { apiVersion: "v26.0" },
      }),
      onMediaInsights: ({ platformMediaId }) => ({
        platformMediaId,
        apiVersion: "v26.0",
        status: "ok",
        views: 1100,
        reach: 850,
        likes: 45,
        comments: 5,
        shares: 4,
        saves: 21,
        totalInteractions: 75,
        avgWatchTimeMs: 12000,
        totalWatchTimeMs: 13200000,
        profileVisits: null,
        followsGained: null,
        metricStatus: { views: "ok", reach: "ok" },
        rateLimit: {
          usagePercentMax: 5,
          estimatedTimeToRegainAccessMin: 0,
          shouldThrottle: false,
        },
        rawMetadata: { apiVersion: "v26.0" },
      }),
    });

    const acctRes = await refreshAccountInsightsAction(
      { accountId: fixture.account.id, lookbackDays: 30 },
      { provider, now: NOW }
    );
    assert.equal(acctRes.status, "success");
    if (acctRes.status === "success") {
      assert.equal(acctRes.snapshotsCreated, 2); // 1 daily + 1 period
      assert.equal(acctRes.periodSnapshotsCreated, 1);
    }

    const mediaRes = await refreshContentInsightsAction(
      { contentId: fixture.content.id },
      { provider, now: NOW }
    );
    assert.equal(mediaRes.status, "success");

    const bulkRes = await refreshEligibleMediaInsightsAction(
      { accountId: fixture.account.id, limit: 10, force: true },
      { provider, now: new Date(NOW.getTime() + 1000) }
    );
    assert.equal(bulkRes.status, "success");
    if (bulkRes.status === "success") {
      assert.equal(bulkRes.mediaProcessed, 1);
      assert.equal(bulkRes.snapshotsSkippedUnchanged, 1);
    }

    // Phase 7A server actions: limit > 10 rejected, AI suggestion staged without overwriting manual save
    const overLimit = await runControlledInsightsBackfillAction(
      { accountId: fixture.account.id, limit: 15 },
      { provider, now: NOW }
    );
    assert.equal(overLimit.status, "error");

    const manualCls = await saveContentClassificationAction({
      contentId: fixture.content.id,
      accountId: fixture.account.id,
      pillar: "AI Workflows",
      editorialFormat: "talking_head_reel",
      language: "hinglish",
      hookPattern: "problem_callout",
      ctaType: "keyword_comment",
      mode: "manual_save",
    });
    assert.equal(manualCls.ok, true);

    const aiSuggest = await suggestContentClassificationAction(
      { contentId: fixture.content.id },
      {
        provider: {
          suggestContentClassification: async () => ({
            pillar: "Automation",
            editorialFormat: "demo_walkthrough",
            language: "english",
            tone: "practical_direct",
            hookText: "Caption opening",
            hookPattern: "demo_first",
            ctaText: "Comment AGENT",
            ctaType: "keyword_comment",
            confidence: 0.78,
            evidenceNote: "Caption-derived only.",
          }),
        },
        now: NOW,
      }
    );
    assert.equal(aiSuggest.ok, true);
    if (aiSuggest.ok) {
      assert.equal(aiSuggest.preservedExistingManual, true);
    }
  } finally {
    await db.contentClassification.deleteMany({ where: { accountId: fixture.account.id } });
    await db.accountAnalyticsPeriodSnapshot.deleteMany({ where: { accountId: fixture.account.id } });
    await db.accountAnalyticsSnapshot.deleteMany({ where: { accountId: fixture.account.id } });
    await db.analyticsSnapshot.deleteMany({ where: { contentId: fixture.content.id } });
    await db.syncRun.deleteMany({ where: { accountId: fixture.account.id } });
    await db.masterContent.deleteMany({ where: { accountId: fixture.account.id } });
    await fixture.cleanup();
  }
});
