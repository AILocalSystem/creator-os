import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import {
  getAnalyticsWorkspaceData,
  getContentPerformanceDetail,
  getLinkedPostsForMasterContent,
} from "./queries";

const NOW = new Date("2026-12-10T12:00:00.000Z");

test("getAnalyticsWorkspaceData isolates accounts, separates views/post-reach/account-reach, and computes baselines & lead attribution", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    const master = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "n8n WhatsApp Agent Breakdown",
        contentPillar: "AI Agents",
        format: "talking_head_reel",
        status: "published",
        sourceKind: "recommendation",
        sourceContextJson: JSON.stringify({
          topic: "n8n WhatsApp Agent",
          sourceDemandKeys: ["topic:n8n_whatsapp"],
          evidence: [],
        }),
        scriptPackageJson: JSON.stringify({
          sections: [
            { key: "hook", label: "Hook", startSec: 0, endSec: 5, text: "Stop replying manually on WhatsApp", source: "ai" },
            { key: "problem", label: "Problem", startSec: 5, endSec: 12, text: "Leads go cold", source: "ai" },
            { key: "context", label: "Context", startSec: 12, endSec: 20, text: "Use n8n", source: "ai" },
            { key: "core_explanation", label: "Core Explanation", startSec: 20, endSec: 38, text: "Connect webhook", source: "ai" },
            { key: "practical_example", label: "Practical Example", startSec: 38, endSec: 50, text: "Travel booking flow", source: "ai" },
            { key: "cta", label: "CTA", startSec: 50, endSec: 55, text: "Comment AGENT", source: "ai" },
          ],
          totalDurationSec: 55,
          wordCount: 30,
        }),
        publishingAssetsJson: JSON.stringify({
          caption: "Full guide",
          alternativeCaption: "Alt guide",
          primaryCta: "Comment AGENT",
          keywords: ["n8n"],
          hashtags: ["#ai"],
          pinnedComment: "Comment AGENT below",
          source: "ai",
          editedFields: [],
        }),
      },
    });

    // Update fixtureA.content to be linked to master
    await db.content.update({
      where: { id: fixtureA.content.id },
      data: {
        mediaProductType: "REELS",
        publishedAt: new Date(NOW.getTime() - 5 * 24 * 60 * 60 * 1000),
        masterContentId: master.id,
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixtureA.content.id,
        snapshotDateKey: "2026-12-09",
        views: 5000,
        reach: 4000,
        likes: 200,
        comments: 20,
        shares: 30,
        saves: 150,
        totalInteractions: 400,
      },
    });

    // Create 4 more reels on fixtureA so baseline sampleCount = 5 (views: 1000, 1200, 1400, 1600, 5000 -> median 1400)
    const extraContentIds: string[] = [];
    for (const [idx, views] of [1000, 1200, 1400, 1600].entries()) {
      const c = await db.content.create({
        data: {
          accountId: fixtureA.account.id,
          platform: "instagram",
          platformContentId: `extra-${idx}-${fixtureA.tag}`,
          contentType: "reel",
          mediaProductType: "REELS",
          publishedAt: new Date(NOW.getTime() - (idx + 6) * 24 * 60 * 60 * 1000),
          isStandalone: idx === 3,
        },
      });
      extraContentIds.push(c.id);
      await db.analyticsSnapshot.create({
        data: {
          contentId: c.id,
          snapshotDateKey: "2026-12-09",
          views,
          reach: Math.round(views * 0.8),
          likes: 20,
          comments: 2,
          shares: 1,
          saves: 5,
          totalInteractions: 28,
        },
      });
    }

    // Account-level daily snapshots (3 days: reach 1000, 1200, 1400 -> avg 1200, sum 3600)
    // Plus verified period snapshot with uniqueReach = 2900 (< sum of daily reach 3600!)
    for (const [offset, reachVal] of [1000, 1200, 1400].entries()) {
      const dateKey = `2026-12-0${7 + offset}`;
      await db.accountAnalyticsSnapshot.create({
        data: {
          accountId: fixtureA.account.id,
          periodDateKey: dateKey,
          periodStart: new Date(`2026-12-0${6 + offset}T18:30:00Z`),
          periodEnd: new Date(`2026-12-0${7 + offset}T18:30:00Z`),
          views: null,
          reach: reachVal,
          followerCountTotal: offset === 2 ? 1420 : null,
        },
      });
    }
    await db.accountAnalyticsPeriodSnapshot.create({
      data: {
        accountId: fixtureA.account.id,
        rangeDays: 30,
        periodDateKeyStart: "2026-11-10",
        periodDateKeyEnd: "2026-12-09",
        periodStart: new Date("2026-11-10T12:00:00Z"),
        periodEnd: new Date("2026-12-10T12:00:00Z"),
        uniqueReach: 2900,
        views: 7800,
        accountsEngaged: 320,
        totalInteractions: 410,
        profileLinksTaps: 14,
        followerCountTotal: 1420,
        metricStatusJson: JSON.stringify({
          uniqueReach: "ok",
          views: "ok",
          accountsEngaged: "ok",
          totalInteractions: "ok",
          profileLinksTaps: "ok",
        }),
      },
    });

    // Lead attributed to fixtureA.content
    const inter = await fixtureA.createInteraction("Need an AI agent for my travel agency");
    await db.commentAnalysis.create({
      data: {
        interactionId: inter.id,
        primaryCategory: "BUYING_INTENT",
        topic: "n8n WhatsApp Agent",
        sentiment: "positive",
        businessSignal: true,
        leadIntent: "AI_AGENT_BUILD",
        inputHash: `q-${fixtureA.tag}`,
      },
    });
    await db.lead.create({
      data: {
        audienceMemberId: fixtureA.audienceMember.id,
        interactionId: inter.id,
        contentId: fixtureA.content.id,
        platform: "instagram",
        intent: "AI_AGENT_BUILD",
        stage: "high_intent",
        status: "new",
        score: 85,
        scoreFactors: JSON.stringify(["Explicit agency workflow ask"]),
      },
    });

    // Account B data that must NEVER leak into Account A query
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixtureB.content.id,
        snapshotDateKey: "2026-12-09",
        views: 99999,
        reach: 88888,
      },
    });

    const workspace = await getAnalyticsWorkspaceData([fixtureA.account], {
      range: "30d",
      now: NOW,
    });

    assert.equal(workspace.kpis.publishedPostsCount, 5);
    assert.equal(workspace.kpis.totalViews, 10200);
    assert.equal(workspace.kpis.accountPeriodUniqueReach, 2900);
    assert.equal(workspace.kpis.accountAvgDailyReach, 1200);
    assert.equal(workspace.kpis.accountDailyReachSampleCount, 3);
    assert.equal(workspace.kpis.accountPeriodViews, 7800);
    assert.notEqual(workspace.kpis.accountPeriodViews, workspace.kpis.totalViews);
    assert.notEqual(workspace.kpis.postReachTotal, workspace.kpis.accountPeriodUniqueReach);
    assert.equal(workspace.kpis.accountHasDailyViews, false);
    assert.equal(workspace.kpis.linkedPostsCount, 1);

    // 7d view has no matching 7d period snapshot -> period reach stays null (NEVER sums daily reach!)
    const sevenDayWorkspace = await getAnalyticsWorkspaceData([fixtureA.account], {
      range: "7d",
      now: NOW,
    });
    assert.equal(sevenDayWorkspace.kpis.accountPeriodUniqueReach, null);
    assert.equal(sevenDayWorkspace.kpis.accountAvgDailyReach, 1200);
    assert.equal(workspace.kpis.standaloneCount, 1);
    assert.equal(workspace.kpis.unlinkedQueueCount, 3);
    assert.equal(workspace.kpis.totalAttributedLeads, 1);
    assert.equal(workspace.attributionSummary.leadsByIntent[0].intent, "AI_AGENT_BUILD");

    const linkedRow = workspace.rows.find((r) => r.id === fixtureA.content.id);
    assert.ok(linkedRow);
    // 5000 vs median 1400 -> +257.14% -> outperforming
    assert.equal(linkedRow!.performanceTier, "outperforming");
    assert.equal(linkedRow!.engagementRateByReach, 10);
    assert.equal(linkedRow!.saveRateByReach, 3.75);
    assert.equal(linkedRow!.masterContent?.hookPreview, "Stop replying manually on WhatsApp");

    // Link status filter
    const linkedOnly = await getAnalyticsWorkspaceData([fixtureA.account], {
      range: "30d",
      linkStatus: "linked",
      now: NOW,
    });
    assert.equal(linkedOnly.rows.length, 1);

    // Detail query + cross-account guard
    const deniedDetail = await getContentPerformanceDetail(fixtureB.content.id, [fixtureA.account.id], NOW);
    assert.equal(deniedDetail, null);

    const detail = await getContentPerformanceDetail(fixtureA.content.id, [fixtureA.account.id], NOW);
    assert.ok(detail);
    assert.equal(detail!.attributedLeads.length, 1);
    assert.equal(detail!.linkedMasterContent?.sections.length, 6);
    assert.equal(detail!.topComments.length, 1);

    const studioPosts = await getLinkedPostsForMasterContent(master.id, [fixtureA.account.id]);
    assert.equal(studioPosts.length, 1);
    assert.equal(studioPosts[0].views, 5000);
    assert.equal(studioPosts[0].leadCount, 1);
    // Detail and linked summary both compute leave-one-out canonical REEL baseline (1000,1200,1400,1600 -> 1300)
    assert.equal(detail!.latestMetrics.baselineMedianViews, 1300);
    assert.equal(studioPosts[0].baselineMedianViews, detail!.latestMetrics.baselineMedianViews);

    // Cleanup extra rows
    await db.accountAnalyticsPeriodSnapshot.deleteMany({ where: { accountId: fixtureA.account.id } });
    await db.accountAnalyticsSnapshot.deleteMany({ where: { accountId: fixtureA.account.id } });
    await db.analyticsSnapshot.deleteMany({
      where: { contentId: { in: [fixtureA.content.id, fixtureB.content.id, ...extraContentIds] } },
    });
    await db.content.deleteMany({ where: { id: { in: extraContentIds } } });
    await db.masterContent.deleteMany({ where: { accountId: fixtureA.account.id } });
  } finally {
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("getAnalyticsWorkspaceData never coerces missing metrics to 0", async () => {
  const fixture = await createFixture();
  try {
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        publishedAt: new Date(NOW.getTime() - 2 * 24 * 60 * 60 * 1000),
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixture.content.id,
        snapshotDateKey: "2026-12-09",
        status: "pending_processing",
        views: null,
        reach: null,
      },
    });

    const workspace = await getAnalyticsWorkspaceData([fixture.account], {
      range: "30d",
      now: NOW,
    });

    assert.equal(workspace.kpis.totalViews, null);
    assert.equal(workspace.kpis.postReachTotal, null);
    assert.equal(workspace.kpis.medianEngagementRateByReach, null);
    assert.equal(workspace.rows[0].views, null);
    assert.equal(workspace.rows[0].engagementRateByReach, null);

    // Non-request comments must report analyzedCommentCount === 0 (not total interaction length)
    const nonRequestInteraction = await db.interaction.create({
      data: {
        platform: "instagram",
        accountId: fixture.account.id,
        contentId: fixture.content.id,
        externalId: "non-req-comment-1",
        text: "Nice post!",
        interactionType: "comment",
      },
    });
    await db.commentAnalysis.create({
      data: {
        interactionId: nonRequestInteraction.id,
        primaryCategory: "PRAISE",
        sentiment: "positive",
        inputHash: "non-req-hash",
      },
    });
    const afterCommentWorkspace = await getAnalyticsWorkspaceData([fixture.account], {
      range: "30d",
      now: NOW,
    });
    assert.equal(afterCommentWorkspace.rows[0].analyzedCommentCount, 0);
  } finally {
    await db.analyticsSnapshot.deleteMany({ where: { contentId: fixture.content.id } });
    await fixture.cleanup();
  }
});

test("getAnalyticsWorkspaceData range='all' exposes historical unlinked posts older than 30d for reconciliation", async () => {
  const fixture = await createFixture();
  try {
    // 60 days old -> excluded by default 30d range, included by range="all"
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        publishedAt: new Date(NOW.getTime() - 60 * 24 * 60 * 60 * 1000),
        isStandalone: false,
        masterContentId: null,
      },
    });

    const thirtyDayView = await getAnalyticsWorkspaceData([fixture.account], {
      range: "30d",
      now: NOW,
    });
    assert.equal(thirtyDayView.kpis.unlinkedQueueCount, 0);
    assert.equal(thirtyDayView.rows.length, 0);

    const allTimeView = await getAnalyticsWorkspaceData([fixture.account], {
      range: "all",
      now: NOW,
    });
    assert.equal(allTimeView.kpis.unlinkedQueueCount, 1);
    assert.equal(allTimeView.rows.length, 1);
    assert.equal(allTimeView.rows[0].id, fixture.content.id);
  } finally {
    await fixture.cleanup();
  }
});
