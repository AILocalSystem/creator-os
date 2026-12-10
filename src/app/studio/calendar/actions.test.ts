import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import {
  createQuickCalendarIdeaAction,
  planMasterContentAction,
  rejectMasterContentAction,
  restoreMasterContentAction,
  unscheduleMasterContentAction,
} from "./actions";

test("calendar server actions enforce real/demo isolation, Zod validation, and lifecycle invariants", async () => {
  const realFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `mock-${tag}`,
      status: "connected",
    },
  });

  try {
    // Active real account puts getServerDataScope() in "real" mode:
    // demo accountId must be rejected as forbidden.
    const demoQuick = await createQuickCalendarIdeaAction({
      accountId: demoAccount.id,
      title: "Demo Idea Blocked In Real Mode",
    });
    assert.equal(demoQuick.ok, false);
    if (!demoQuick.ok) assert.equal(demoQuick.code, "forbidden");

    // Zod rejects invalid calendar date (2026-02-30)
    const invalidDate = await createQuickCalendarIdeaAction({
      accountId: realFixture.account.id,
      title: "Valid Title",
      plannedSlot: { date: "2026-02-30", time: "19:00", timezone: "Asia/Kolkata" },
    });
    assert.equal(invalidDate.ok, false);
    if (!invalidDate.ok) assert.equal(invalidDate.code, "validation_error");

    // Seed a demo draft and confirm all calendar mutations reject mutating it in real mode
    const demoDraft = await db.masterContent.create({
      data: {
        accountId: demoAccount.id,
        title: "Demo Draft",
        status: "idea",
      },
    });
    const crossPlan = await planMasterContentAction({
      masterContentId: demoDraft.id,
      date: "2027-06-15",
      time: "19:00",
    });
    assert.equal(crossPlan.ok, false);
    if (!crossPlan.ok) assert.equal(crossPlan.code, "not_found");

    const crossUnsched = await unscheduleMasterContentAction({
      masterContentId: demoDraft.id,
    });
    assert.equal(crossUnsched.ok, false);
    if (!crossUnsched.ok) assert.equal(crossUnsched.code, "not_found");

    const crossReject = await rejectMasterContentAction({
      masterContentId: demoDraft.id,
    });
    assert.equal(crossReject.ok, false);
    if (!crossReject.ok) assert.equal(crossReject.code, "not_found");

    const crossRestore = await restoreMasterContentAction({
      masterContentId: demoDraft.id,
    });
    assert.equal(crossRestore.ok, false);
    if (!crossRestore.ok) assert.equal(crossRestore.code, "not_found");

    // Valid in-scope quick idea + plan + unschedule + reject + restore roundtrip
    const created = await createQuickCalendarIdeaAction({
      accountId: realFixture.account.id,
      title: "Real Scoped Calendar Idea",
      format: "carousel",
      contentPillar: "n8n",
      seriesOrCampaign: "Action Series",
      plannedSlot: { date: "2027-06-20", time: "19:00", timezone: "Asia/Kolkata" },
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.item.status, "idea");
    assert.equal(created.item.plannedFor, "2027-06-20T13:30:00.000Z");

    // Stale optimistic updatedAt returns conflict
    await new Promise((r) => setTimeout(r, 15));
    const replanned = await planMasterContentAction({
      masterContentId: created.id,
      date: "2027-06-21",
      time: "20:00",
      expectedUpdatedAt: created.item.updatedAt,
    });
    assert.equal(replanned.ok, true);
    if (!replanned.ok) return;
    assert.equal(replanned.transition, "rescheduled");

    const stalePlan = await planMasterContentAction({
      masterContentId: created.id,
      date: "2027-06-22",
      time: "19:00",
      expectedUpdatedAt: created.item.updatedAt,
    });
    assert.equal(stalePlan.ok, false);
    if (!stalePlan.ok) assert.equal(stalePlan.code, "conflict");

    // Unschedule keeps idea status
    const unsched = await unscheduleMasterContentAction({
      masterContentId: created.id,
      expectedUpdatedAt: replanned.item.updatedAt,
    });
    assert.equal(unsched.ok, true);
    if (!unsched.ok) return;
    assert.equal(unsched.nextStatus, "idea");
    assert.equal(unsched.item.plannedFor, null);

    // Reject & restore
    const rejected = await rejectMasterContentAction({
      masterContentId: created.id,
    });
    assert.equal(rejected.ok, true);
    if (!rejected.ok) return;
    assert.equal(rejected.item.status, "rejected");

    const restored = await restoreMasterContentAction({
      masterContentId: created.id,
    });
    assert.equal(restored.ok, true);
    if (!restored.ok) return;
    assert.equal(restored.item.status, "idea");
    assert.equal(restored.item.reviewStatus, "not_started");
  } finally {
    await db.masterContent.deleteMany({
      where: { accountId: { in: [realFixture.account.id, demoAccount.id] } },
    });
    await db.account.delete({ where: { id: demoAccount.id } }).catch(() => {});
    await realFixture.cleanup();
  }
});
