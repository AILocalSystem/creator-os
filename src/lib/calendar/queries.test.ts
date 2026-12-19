import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { getCalendarWorkspaceData } from "./queries";

test("calendar queries bucket IST midnight boundaries, separate overdue vs upcoming, filter, and isolate accounts", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    const now = new Date("2026-12-15T10:00:00.000Z"); // 2026-12-15 15:30 IST

    // 1) Scheduled at 2026-12-18 00:15 IST (= 2026-12-17T18:45:00Z) -> must bucket under 2026-12-18
    const midnightIst = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Midnight IST Scheduled Carousel",
        format: "carousel",
        contentPillar: "n8n",
        seriesOrCampaign: "Dec Sprint",
        status: "scheduled",
        reviewStatus: "approved",
        reviewedAt: new Date("2026-12-14T10:00:00.000Z"),
        plannedFor: new Date("2026-12-17T18:45:00.000Z"),
        plannedTimezone: "Asia/Kolkata",
      },
    });

    // 2) Needs Re-Approval on same IST day (2026-12-18 19:00 IST) -> conflict count = 2
    const needsReApproval = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Edited After Approval Reel",
        format: "talking_head_reel",
        contentPillar: "Voice AI",
        status: "scripted",
        reviewStatus: "in_review",
        reviewedAt: new Date("2026-12-14T12:00:00.000Z"),
        plannedFor: new Date("2026-12-18T13:30:00.000Z"),
        plannedTimezone: "Asia/Kolkata",
      },
    });

    // 3) Overdue scheduled item (2026-12-10 19:00 IST < now)
    const overdueItem = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Overdue Scheduled Post",
        format: "single_post",
        status: "scheduled",
        reviewStatus: "approved",
        reviewedAt: new Date("2026-12-01T10:00:00.000Z"),
        plannedFor: new Date("2026-12-10T13:30:00.000Z"),
        plannedTimezone: "Asia/Kolkata",
      },
    });

    // 4) Approved Ready queue (unplanned)
    const readyQueueItem = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Ready To Plan Reel",
        format: "talking_head_reel",
        status: "ready",
        reviewStatus: "approved",
        reviewedAt: new Date("2026-12-14T08:00:00.000Z"),
      },
    });

    // 5) Unscheduled Drafts queue
    const draftQueueItem = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Unplanned Idea",
        format: "educational_short",
        status: "idea",
        reviewStatus: "not_started",
      },
    });

    // 6) Rejected / Archived item (hidden by default)
    const rejectedItem = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Archived Concept",
        status: "rejected",
        reviewStatus: "not_started",
      },
    });

    // 7) Out-of-scope Account B item (must never leak into Account A queries)
    await db.masterContent.create({
      data: {
        accountId: fixtureB.account.id,
        title: "Secret Account B Scheduled",
        status: "scheduled",
        reviewStatus: "approved",
        reviewedAt: new Date("2026-12-14T10:00:00.000Z"),
        plannedFor: new Date("2026-12-18T13:30:00.000Z"),
        plannedTimezone: "Asia/Kolkata",
      },
    });

    const acctAOption = {
      id: fixtureA.account.id,
      platform: fixtureA.account.platform,
      username: fixtureA.account.username,
      displayName: fixtureA.account.displayName,
    };

    const workspace = await getCalendarWorkspaceData([acctAOption], {
      view: "month",
      anchorDate: "2026-12-15",
      now,
    });

    assert.equal(workspace.todayDateKey, "2026-12-15");
    assert.equal(workspace.itemsByDateKey["2026-12-17"], undefined);
    assert.equal(workspace.itemsByDateKey["2026-12-18"]?.length, 2);
    assert.equal(workspace.itemsByDateKey["2026-12-18"]?.[0].id, midnightIst.id);
    assert.equal(workspace.itemsByDateKey["2026-12-18"]?.[0].plannedTimeIst, "00:15");
    assert.equal(workspace.itemsByDateKey["2026-12-18"]?.[1].id, needsReApproval.id);
    assert.equal(
      workspace.itemsByDateKey["2026-12-18"]?.[1].displayState,
      "planned_needs_reapproval"
    );

    assert.equal(workspace.sameDayConflictCounts["2026-12-18"], 2);
    assert.equal(workspace.overduePlanned.map((i) => i.id).join(","), overdueItem.id);
    assert.deepEqual(
      workspace.upcomingPlanned.map((i) => i.id),
      [midnightIst.id, needsReApproval.id]
    );
    assert.deepEqual(
      workspace.approvedReadyQueue.map((i) => i.id),
      [readyQueueItem.id]
    );
    assert.deepEqual(
      workspace.unscheduledDraftsQueue.map((i) => i.id),
      [draftQueueItem.id]
    );
    assert.equal(workspace.archivedCount, 1);
    assert.equal(workspace.archivedItems.length, 0);
    assert.ok(workspace.filterOptions.pillars.includes("n8n"));
    assert.ok(workspace.filterOptions.seriesOrCampaigns.includes("Dec Sprint"));

    // Filter: status="needs_reapproval"
    const reapprovalFiltered = await getCalendarWorkspaceData([acctAOption], {
      view: "month",
      anchorDate: "2026-12-15",
      status: "needs_reapproval",
      now,
    });
    assert.deepEqual(
      reapprovalFiltered.items.map((i) => i.id),
      [needsReApproval.id]
    );

    // Filter: format="carousel" & search="Midnight"
    const formatFiltered = await getCalendarWorkspaceData([acctAOption], {
      view: "week",
      anchorDate: "2026-12-15",
      format: "carousel",
      search: "midnight",
      now,
    });
    assert.deepEqual(
      formatFiltered.items.map((i) => i.id),
      [midnightIst.id]
    );
    assert.equal(formatFiltered.window.dateKeys.length, 7);

    // Filter: includeRejected = true surfaces archived items
    const withArchived = await getCalendarWorkspaceData([acctAOption], {
      view: "agenda",
      anchorDate: "2026-12-15",
      includeRejected: true,
      now,
    });
    assert.deepEqual(
      withArchived.archivedItems.map((i) => i.id),
      [rejectedItem.id]
    );

    // Passing out-of-scope accountId returns empty dataset with zero leak
    const crossAccountFilter = await getCalendarWorkspaceData([acctAOption], {
      view: "month",
      anchorDate: "2026-12-15",
      accountId: fixtureB.account.id,
      now,
    });
    assert.equal(crossAccountFilter.items.length, 0);
    assert.equal(crossAccountFilter.upcomingPlanned.length, 0);
    assert.equal(crossAccountFilter.planningInsights.activeItemCount, 0);
  } finally {
    await db.masterContent.deleteMany({
      where: { accountId: { in: [fixtureA.account.id, fixtureB.account.id] } },
    });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("calendar planning insights aggregate topics, formats, active experiments, linked posts, and gentle imbalance warnings", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    const now = new Date("2026-12-15T10:00:00.000Z");

    // 4 planned talking-head reels in same topic "n8n" (100% topic & format concentration)
    const createdPlannedIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const created = await db.masterContent.create({
        data: {
          accountId: fixtureA.account.id,
          title: `n8n Reel ${i + 1}`,
          format: "talking_head_reel",
          contentPillar: "n8n",
          sourceKind: i === 0 ? "recommendation" : "manual",
          status: i === 0 ? "scheduled" : "scripted",
          reviewStatus: i === 0 ? "approved" : "in_review",
          reviewedAt: i === 0 ? new Date("2026-12-14T10:00:00.000Z") : null,
          plannedFor: new Date(`2026-12-${18 + i}T13:30:00.000Z`),
          plannedTimezone: "Asia/Kolkata",
          sourceContextJson:
            i === 0
              ? JSON.stringify({
                  topic: "n8n Reel 1",
                  sourceDemandKeys: ["text:n8n"],
                  evidence: [],
                  experiment: {
                    whatToChangeOrTest: "Show error log first.",
                    whatToObserve: "Save rate.",
                    suggestedVideoStyle: null,
                    supportingPostIds: [],
                    disclaimer: "Not guaranteed.",
                  },
                })
              : null,
        },
      });
      createdPlannedIds.push(created.id);
    }

    // 3 unassigned-topic active drafts (triggers missing_main_topic warning)
    for (let i = 0; i < 3; i++) {
      await db.masterContent.create({
        data: {
          accountId: fixtureA.account.id,
          title: `Unassigned Draft ${i + 1}`,
          format: "carousel",
          contentPillar: null,
          status: "idea",
          reviewStatus: "not_started",
        },
      });
    }

    // 1 rejected item (must be excluded from all insights counts)
    await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Rejected Experiment",
        contentPillar: "Rejected Topic",
        status: "rejected",
        sourceContextJson: JSON.stringify({
          topic: "Rejected Experiment",
          sourceDemandKeys: [],
          evidence: [],
          experiment: {
            whatToChangeOrTest: "Should not appear.",
            whatToObserve: "None.",
            suggestedVideoStyle: null,
            supportingPostIds: [],
            disclaimer: "Not guaranteed.",
          },
        }),
      },
    });

    // 1 linked IG post + 1 unlinked non-standalone IG post + 1 standalone IG post (not counted in unlinked)
    await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `cal-linked-${fixtureA.account.id}`,
        contentType: "reel",
        masterContentId: createdPlannedIds[0],
        isStandalone: false,
      },
    });
    await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `cal-unlinked-${fixtureA.account.id}`,
        contentType: "reel",
        masterContentId: null,
        isStandalone: false,
      },
    });
    await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `cal-standalone-${fixtureA.account.id}`,
        contentType: "reel",
        masterContentId: null,
        isStandalone: true,
      },
    });

    // Account B post must not leak into unlinkedPublishedPostsCount
    await db.content.create({
      data: {
        accountId: fixtureB.account.id,
        platform: "instagram",
        platformContentId: `cal-other-${fixtureB.account.id}`,
        contentType: "reel",
        masterContentId: null,
        isStandalone: false,
      },
    });

    const workspace = await getCalendarWorkspaceData(
      [
        {
          id: fixtureA.account.id,
          platform: fixtureA.account.platform,
          username: fixtureA.account.username,
          displayName: fixtureA.account.displayName,
        },
      ],
      { view: "month", anchorDate: "2026-12-15", now }
    );

    const insights = workspace.planningInsights;
    assert.equal(insights.activeItemCount, 7);
    assert.equal(insights.recommendationBackedCount, 1);
    assert.equal(insights.manualCount, 6);
    assert.equal(insights.unassignedTopicCount, 3);
    assert.equal(insights.mainTopicDistribution[0]?.mainTopic, "n8n");
    assert.equal(insights.mainTopicDistribution[0]?.plannedCount, 4);
    assert.equal(insights.mainTopicDistribution[0]?.shareOfPlannedPct, 100);
    assert.equal(insights.formatDistribution[0]?.format, "talking_head_reel");
    assert.equal(insights.formatDistribution[0]?.plannedCount, 4);
    assert.equal(insights.activeExperiments.length, 1);
    assert.equal(insights.activeExperiments[0]?.masterContentId, createdPlannedIds[0]);
    assert.equal(insights.activeExperiments[0]?.linkedPostCount, 1);
    assert.equal(
      workspace.items.find((i) => i.id === createdPlannedIds[0])?.linkedPublishedPostCount,
      1
    );
    assert.deepEqual(insights.plannedVsPublished, {
      activeCount: 7,
      plannedCount: 4,
      approvedScheduledCount: 1,
      publishedOrLinkedDraftsCount: 1,
      linkedPublishedPostsCount: 1,
      unlinkedPublishedPostsCount: 2, // fixtureA.content + cal-unlinked
    });
    assert.deepEqual(
      insights.imbalanceWarnings.map((w) => w.kind).sort(),
      ["format_concentration", "missing_main_topic", "topic_concentration"]
    );
  } finally {
    await db.content.deleteMany({
      where: {
        accountId: { in: [fixtureA.account.id, fixtureB.account.id] },
        id: { notIn: [fixtureA.content.id, fixtureB.content.id] },
      },
    });
    await db.masterContent.deleteMany({
      where: { accountId: { in: [fixtureA.account.id, fixtureB.account.id] } },
    });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});
