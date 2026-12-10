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
  } finally {
    await db.masterContent.deleteMany({
      where: { accountId: { in: [fixtureA.account.id, fixtureB.account.id] } },
    });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});
