import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getCalendarDisplayState,
  isNeedsReApproval,
  resolvePostApprovalEditPatch,
  resolveRestoreFromRejectedPatch,
  resolveReviewDecisionPatch,
  resolveStatusOnPlan,
  resolveStatusOnUnschedule,
} from "./lifecycle";

test("resolveStatusOnPlan reserves scheduled strictly for approved items", () => {
  assert.equal(resolveStatusOnPlan({ status: "idea", reviewStatus: "not_started" }), "idea");
  assert.equal(resolveStatusOnPlan({ status: "scripted", reviewStatus: "in_review" }), "scripted");
  assert.equal(
    resolveStatusOnPlan({ status: "scripted", reviewStatus: "changes_requested" }),
    "scripted"
  );
  assert.equal(resolveStatusOnPlan({ status: "ready", reviewStatus: "approved" }), "scheduled");
  assert.equal(resolveStatusOnPlan({ status: "scheduled", reviewStatus: "approved" }), "scheduled");
  assert.throws(() => resolveStatusOnPlan({ status: "rejected", reviewStatus: "approved" }));
  assert.throws(() => resolveStatusOnPlan({ status: "published", reviewStatus: "approved" }));
});

test("resolveStatusOnUnschedule reverts approved scheduled items to ready and preserves unapproved items", () => {
  assert.equal(
    resolveStatusOnUnschedule({ status: "scheduled", reviewStatus: "approved" }),
    "ready"
  );
  assert.equal(
    resolveStatusOnUnschedule({ status: "idea", reviewStatus: "not_started" }),
    "idea"
  );
  assert.equal(
    resolveStatusOnUnschedule({ status: "scripted", reviewStatus: "in_review" }),
    "scripted"
  );
  assert.equal(
    resolveStatusOnUnschedule({ status: "scripted", reviewStatus: "changes_requested" }),
    "scripted"
  );
});

test("resolveReviewDecisionPatch chooses scheduled vs ready based on plannedFor", () => {
  const now = new Date("2026-12-15T10:00:00.000Z");
  const plannedApprove = resolveReviewDecisionPatch(
    { plannedFor: new Date("2026-12-20T13:30:00.000Z"), plannedTimezone: "Asia/Kolkata" },
    "approve",
    now
  );
  assert.deepEqual(plannedApprove, {
    reviewStatus: "approved",
    status: "scheduled",
    reviewedAt: now,
  });

  const unplannedApprove = resolveReviewDecisionPatch(
    { plannedFor: null, plannedTimezone: null },
    "approve",
    now
  );
  assert.deepEqual(unplannedApprove, {
    reviewStatus: "approved",
    status: "ready",
    reviewedAt: now,
  });

  const reqChanges = resolveReviewDecisionPatch(
    { plannedFor: new Date("2026-12-20T13:30:00.000Z"), plannedTimezone: "Asia/Kolkata" },
    "request_changes",
    now
  );
  assert.deepEqual(reqChanges, {
    reviewStatus: "changes_requested",
    status: "scripted",
  });
});

test("resolvePostApprovalEditPatch resets approved/ready/scheduled items only on publishing-content edits", () => {
  assert.deepEqual(
    resolvePostApprovalEditPatch({ status: "scheduled", reviewStatus: "approved" }, true),
    { status: "scripted", reviewStatus: "in_review" }
  );
  assert.deepEqual(
    resolvePostApprovalEditPatch({ status: "ready", reviewStatus: "approved" }, true),
    { status: "scripted", reviewStatus: "in_review" }
  );
  assert.equal(
    resolvePostApprovalEditPatch({ status: "scheduled", reviewStatus: "approved" }, false),
    null
  );
  assert.equal(
    resolvePostApprovalEditPatch({ status: "scripted", reviewStatus: "in_review" }, true),
    null
  );
});

test("resolveRestoreFromRejectedPatch distinguishes scripted vs unscripted rejected items", () => {
  assert.deepEqual(
    resolveRestoreFromRejectedPatch({ scriptPackageJson: '{"sections":[]}', script: "Hook" }),
    {
      status: "scripted",
      reviewStatus: "in_review",
      reviewedAt: null,
      plannedFor: null,
      plannedTimezone: null,
    }
  );
  assert.deepEqual(resolveRestoreFromRejectedPatch({ scriptPackageJson: null, script: null }), {
    status: "idea",
    reviewStatus: "not_started",
    reviewedAt: null,
    plannedFor: null,
    plannedTimezone: null,
  });
});

test("getCalendarDisplayState & isNeedsReApproval map every lifecycle state accurately", () => {
  const now = new Date("2026-12-15T10:00:00.000Z");
  const futureSlot = "2026-12-20T13:30:00.000Z";
  const pastSlot = "2026-12-10T13:30:00.000Z";

  assert.equal(
    getCalendarDisplayState(
      { status: "scheduled", reviewStatus: "approved", reviewedAt: now, plannedFor: futureSlot },
      now
    ),
    "scheduled"
  );
  assert.equal(
    getCalendarDisplayState(
      { status: "scheduled", reviewStatus: "approved", reviewedAt: now, plannedFor: pastSlot },
      now
    ),
    "scheduled_overdue"
  );
  assert.equal(
    getCalendarDisplayState(
      { status: "scripted", reviewStatus: "in_review", reviewedAt: now, plannedFor: futureSlot },
      now
    ),
    "planned_needs_reapproval"
  );
  assert.equal(
    isNeedsReApproval({ status: "scripted", reviewStatus: "in_review", reviewedAt: now }),
    true
  );
  assert.equal(
    getCalendarDisplayState(
      { status: "scripted", reviewStatus: "in_review", reviewedAt: null, plannedFor: futureSlot },
      now
    ),
    "planned_in_review"
  );
  assert.equal(
    isNeedsReApproval({ status: "scripted", reviewStatus: "in_review", reviewedAt: null }),
    false
  );
  assert.equal(
    getCalendarDisplayState(
      {
        status: "scripted",
        reviewStatus: "changes_requested",
        reviewedAt: now,
        plannedFor: futureSlot,
      },
      now
    ),
    "planned_changes_requested"
  );
  assert.equal(
    getCalendarDisplayState(
      { status: "idea", reviewStatus: "not_started", reviewedAt: null, plannedFor: futureSlot },
      now
    ),
    "planned_idea"
  );
  assert.equal(
    getCalendarDisplayState(
      { status: "ready", reviewStatus: "approved", reviewedAt: now, plannedFor: null },
      now
    ),
    "ready_unscheduled"
  );
  assert.equal(
    getCalendarDisplayState(
      { status: "idea", reviewStatus: "not_started", reviewedAt: null, plannedFor: null },
      now
    ),
    "unplanned_draft"
  );
  assert.equal(
    getCalendarDisplayState(
      { status: "rejected", reviewStatus: "approved", reviewedAt: now, plannedFor: null },
      now
    ),
    "rejected"
  );
  assert.equal(
    getCalendarDisplayState(
      { status: "published", reviewStatus: "approved", reviewedAt: now, plannedFor: pastSlot },
      now
    ),
    "published"
  );
});
