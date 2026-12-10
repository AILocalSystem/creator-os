import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import {
  ScriptedStudioProvider,
  makeScriptedCaptionResponse,
} from "@/test-utils/scripted-studio-provider";
import {
  createManualContentDraft,
  createRecommendationIdeaDraft,
  generateFullScriptForMasterContent,
  getStudioContentById,
  regenerateCaptionForMasterContent,
  regenerateScriptSectionForMasterContent,
  saveManualStudioEdits,
  updateMasterContentReviewStatus,
} from "@/lib/studio/generate-content";
import { getCalendarDisplayState, isNeedsReApproval } from "./lifecycle";
import {
  createQuickCalendarIdea,
  planMasterContent,
  rejectMasterContent,
  restoreMasterContent,
  unscheduleMasterContent,
} from "./schedule";

function validAiOutput(tag = "V1") {
  return {
    sections: [
      { key: "hook", text: `${tag}: Hook for n8n builders.`, estimatedSec: 5 },
      { key: "problem", text: `${tag}: Problem explanation here.`, estimatedSec: 8 },
      { key: "context", text: `${tag}: Context explanation here.`, estimatedSec: 8 },
      {
        key: "core_explanation",
        text: `${tag}: Core explanation with concrete workflow steps for builders.`,
        estimatedSec: 17,
      },
      {
        key: "practical_example",
        text: `${tag}: Practical example from a booking flow.`,
        estimatedSec: 12,
      },
      { key: "cta", text: `${tag}: Comment WORKFLOW below.`, estimatedSec: 5 },
    ],
    publishingAssets: {
      caption: `${tag} caption for Instagram reel.`,
      alternativeCaption: `${tag} alt caption for Instagram reel.`,
      primaryCta: "Comment WORKFLOW",
      keywords: ["n8n", "automation"],
      hashtags: ["#n8n", "#automation"],
      pinnedComment: "Which step did you find most useful?",
    },
  };
}

test("planning unapproved vs approved items, approving planned items, and request_changes invariants", async () => {
  const fixture = await createFixture();
  try {
    const idea = await createManualContentDraft(
      fixture.account.id,
      {},
      "Early Tentative Idea",
      "Automation"
    );

    // 1) Planning an early idea sets plannedFor/plannedTimezone but NEVER status="scheduled"
    const plannedIdea = await planMasterContent(idea.id, [fixture.account.id], {
      date: "2027-06-18",
      time: "19:00",
      timezone: "Asia/Kolkata",
      seriesOrCampaign: "June AI Series",
    });
    assert.equal(plannedIdea.ok, true);
    if (!plannedIdea.ok) return;
    assert.equal(plannedIdea.transition, "planned_tentative");
    assert.equal(plannedIdea.item.status, "idea");
    assert.equal(plannedIdea.item.reviewStatus, "not_started");
    assert.equal(plannedIdea.item.plannedFor, "2027-06-18T13:30:00.000Z");
    assert.equal(plannedIdea.item.plannedTimezone, "Asia/Kolkata");
    assert.equal(plannedIdea.item.seriesOrCampaign, "June AI Series");
    assert.equal(getCalendarDisplayState(plannedIdea.item), "planned_idea");

    // 2) Generating a script on a planned idea preserves plannedFor & sets scripted + in_review
    const provider = new ScriptedStudioProvider({
      fullResponses: [validAiOutput("Gen")],
    });
    const scripted = await generateFullScriptForMasterContent(
      idea.id,
      [fixture.account.id],
      provider
    );
    assert.equal(scripted.ok, true);
    if (!scripted.ok) return;
    assert.equal(scripted.item.status, "scripted");
    assert.equal(scripted.item.reviewStatus, "in_review");
    assert.equal(scripted.item.plannedFor, "2027-06-18T13:30:00.000Z");
    assert.equal(getCalendarDisplayState(scripted.item), "planned_in_review");
    assert.equal(isNeedsReApproval(scripted.item), false);

    // 3) Approving an item WITH plannedFor transitions directly to status="scheduled"
    const approvedPlanned = await updateMasterContentReviewStatus(
      idea.id,
      [fixture.account.id],
      "approve"
    );
    assert.equal(approvedPlanned.ok, true);
    if (!approvedPlanned.ok) return;
    assert.equal(approvedPlanned.item.reviewStatus, "approved");
    assert.equal(approvedPlanned.item.status, "scheduled");
    assert.equal(approvedPlanned.item.plannedFor, "2027-06-18T13:30:00.000Z");
    assert.equal(getCalendarDisplayState(approvedPlanned.item), "scheduled");

    // 4) Requesting changes on a scheduled item keeps plannedFor & moves to scripted + changes_requested
    const changesReq = await updateMasterContentReviewStatus(
      idea.id,
      [fixture.account.id],
      "request_changes"
    );
    assert.equal(changesReq.ok, true);
    if (!changesReq.ok) return;
    assert.equal(changesReq.item.reviewStatus, "changes_requested");
    assert.equal(changesReq.item.status, "scripted");
    assert.equal(changesReq.item.plannedFor, "2027-06-18T13:30:00.000Z");
    assert.equal(getCalendarDisplayState(changesReq.item), "planned_changes_requested");

    // 5) Approving an unplanned item transitions to status="ready", then planning transitions to "scheduled"
    const unplanned = await createManualContentDraft(fixture.account.id, {}, "Ready Queue Draft");
    const approvedUnplanned = await updateMasterContentReviewStatus(
      unplanned.id,
      [fixture.account.id],
      "approve"
    );
    assert.equal(approvedUnplanned.ok, true);
    if (!approvedUnplanned.ok) return;
    assert.equal(approvedUnplanned.item.status, "ready");
    assert.equal(approvedUnplanned.item.plannedFor, null);

    const plannedReady = await planMasterContent(unplanned.id, [fixture.account.id], {
      date: "2027-06-19",
      time: "19:00",
    });
    assert.equal(plannedReady.ok, true);
    if (!plannedReady.ok) return;
    assert.equal(plannedReady.transition, "scheduled");
    assert.equal(plannedReady.item.status, "scheduled");
    assert.equal(plannedReady.item.reviewStatus, "approved");
  } finally {
    await db.masterContent.deleteMany({ where: { accountId: fixture.account.id } });
    await fixture.cleanup();
  }
});

test("post-approval edits across all 4 Studio paths preserve plannedFor and trigger Needs Re-Approval", async () => {
  const fixture = await createFixture();
  try {
    const draft = await createManualContentDraft(fixture.account.id, {}, "Scheduled Reel");
    const provider = new ScriptedStudioProvider({
      fullResponses: [validAiOutput("Init"), validAiOutput("FullRegen")],
      sectionResponses: [
        { key: "hook", text: "Sharper regenerated hook line.", estimatedSec: 5 },
      ],
      captionResponses: [
        makeScriptedCaptionResponse({
          caption: "Regenerated caption text.",
          alternativeCaption: "Regenerated alt caption.",
        }),
      ],
    });

    await generateFullScriptForMasterContent(draft.id, [fixture.account.id], provider);
    await planMasterContent(draft.id, [fixture.account.id], {
      date: "2027-07-10",
      time: "19:00",
    });
    const scheduled = await updateMasterContentReviewStatus(
      draft.id,
      [fixture.account.id],
      "approve"
    );
    assert.equal(scheduled.ok, true);
    if (!scheduled.ok) return;
    assert.equal(scheduled.item.status, "scheduled");
    const slotIso = scheduled.item.plannedFor;
    assert.equal(slotIso, "2027-07-10T13:30:00.000Z");

    // 0) Planning-only update (reschedule + seriesOrCampaign) preserves approved + scheduled!
    const rescheduled = await planMasterContent(draft.id, [fixture.account.id], {
      date: "2027-07-11",
      time: "20:00",
      seriesOrCampaign: "July Launch",
    });
    assert.equal(rescheduled.ok, true);
    if (!rescheduled.ok) return;
    assert.equal(rescheduled.transition, "rescheduled");
    assert.equal(rescheduled.item.status, "scheduled");
    assert.equal(rescheduled.item.reviewStatus, "approved");

    // Metadata-only save (seriesOrCampaign / contentPillar / topic / format without changing publishing content) preserves approval!
    const metaOnlySave = await saveManualStudioEdits(draft.id, [fixture.account.id], {
      seriesOrCampaign: "Updated Series Name",
      contentPillar: "AI Agents",
      topic: "Updated Internal Topic Tag",
      format: "carousel",
    });
    assert.equal(metaOnlySave.ok, true);
    if (!metaOnlySave.ok) return;
    assert.equal(metaOnlySave.item.status, "scheduled");
    assert.equal(metaOnlySave.item.reviewStatus, "approved");
    assert.equal(metaOnlySave.item.format, "carousel");

    // Publishing asset / CTA edit -> resets reviewStatus to in_review & preserves plannedFor + reviewedAt
    const ctaEdit = await saveManualStudioEdits(draft.id, [fixture.account.id], {
      publishingAssets: {
        primaryCta: "Comment AGENT for the checklist",
        hashtags: ["#aiagents", "#n8n"],
      },
    });
    assert.equal(ctaEdit.ok, true);
    if (!ctaEdit.ok) return;
    assert.equal(ctaEdit.item.status, "scripted");
    assert.equal(ctaEdit.item.reviewStatus, "in_review");
    assert.equal(ctaEdit.item.plannedFor, "2027-07-11T14:30:00.000Z");
    assert.equal(getCalendarDisplayState(ctaEdit.item), "planned_needs_reapproval");

    await updateMasterContentReviewStatus(draft.id, [fixture.account.id], "approve");

    // Request Changes on scheduled item -> scripted + changes_requested while preserving plannedFor & last approval timestamp
    const reqChangesOnScheduled = await updateMasterContentReviewStatus(
      draft.id,
      [fixture.account.id],
      "request_changes"
    );
    assert.equal(reqChangesOnScheduled.ok, true);
    if (!reqChangesOnScheduled.ok) return;
    assert.equal(reqChangesOnScheduled.item.status, "scripted");
    assert.equal(reqChangesOnScheduled.item.reviewStatus, "changes_requested");
    assert.equal(reqChangesOnScheduled.item.plannedFor, "2027-07-11T14:30:00.000Z");
    assert.ok(reqChangesOnScheduled.item.reviewedAt);
    assert.equal(getCalendarDisplayState(reqChangesOnScheduled.item), "planned_changes_requested");

    // Re-approve restores scheduled!
    const reapproved = await updateMasterContentReviewStatus(draft.id, [fixture.account.id], "approve");
    assert.equal(reapproved.ok, true);
    if (!reapproved.ok) return;
    assert.equal(reapproved.item.status, "scheduled");
    assert.equal(reapproved.item.reviewStatus, "approved");

    // Verify Request Changes on a NEVER-approved item leaves reviewedAt null!
    const freshScript = await createManualContentDraft(fixture.account.id, {}, "Never Approved Draft");
    await generateFullScriptForMasterContent(
      freshScript.id,
      [fixture.account.id],
      new ScriptedStudioProvider({ fullResponses: [validAiOutput("Fresh")] })
    );
    const reqNeverApproved = await updateMasterContentReviewStatus(
      freshScript.id,
      [fixture.account.id],
      "request_changes"
    );
    assert.equal(reqNeverApproved.ok, true);
    if (!reqNeverApproved.ok) return;
    assert.equal(reqNeverApproved.item.reviewedAt, null);
    assert.equal(isNeedsReApproval(reqNeverApproved.item), false);

    // Path 1: Manual publishing-content edit (section / caption / title) -> Needs Re-Approval
    const manualEdit = await saveManualStudioEdits(draft.id, [fixture.account.id], {
      sections: [{ key: "hook", text: "Manually tweaked hook after approval." }],
    });
    assert.equal(manualEdit.ok, true);
    if (!manualEdit.ok) return;
    assert.equal(manualEdit.item.status, "scripted");
    assert.equal(manualEdit.item.reviewStatus, "in_review");
    assert.equal(manualEdit.item.plannedFor, "2027-07-11T14:30:00.000Z");
    assert.equal(manualEdit.item.plannedTimezone, "Asia/Kolkata");
    assert.ok(manualEdit.item.reviewedAt);
    assert.equal(isNeedsReApproval(manualEdit.item), true);
    assert.equal(getCalendarDisplayState(manualEdit.item), "planned_needs_reapproval");

    // Re-approve -> immediately restores "scheduled" on preserved slot
    await updateMasterContentReviewStatus(draft.id, [fixture.account.id], "approve");

    // Path 2: Single-section regeneration -> Needs Re-Approval & preserves plannedFor
    const secRegen = await regenerateScriptSectionForMasterContent(
      draft.id,
      [fixture.account.id],
      { sectionKey: "hook" },
      provider
    );
    assert.equal(secRegen.ok, true);
    if (!secRegen.ok) return;
    assert.equal(secRegen.item.status, "scripted");
    assert.equal(secRegen.item.reviewStatus, "in_review");
    assert.equal(secRegen.item.plannedFor, "2027-07-11T14:30:00.000Z");
    assert.equal(getCalendarDisplayState(secRegen.item), "planned_needs_reapproval");

    await updateMasterContentReviewStatus(draft.id, [fixture.account.id], "approve");

    // Path 3: Caption regeneration -> Needs Re-Approval & preserves plannedFor
    const capRegen = await regenerateCaptionForMasterContent(
      draft.id,
      [fixture.account.id],
      provider
    );
    assert.equal(capRegen.ok, true);
    if (!capRegen.ok) return;
    assert.equal(capRegen.item.status, "scripted");
    assert.equal(capRegen.item.reviewStatus, "in_review");
    assert.equal(capRegen.item.plannedFor, "2027-07-11T14:30:00.000Z");
    assert.equal(getCalendarDisplayState(capRegen.item), "planned_needs_reapproval");

    await updateMasterContentReviewStatus(draft.id, [fixture.account.id], "approve");

    // Path 4: Full script regeneration -> Needs Re-Approval & preserves plannedFor
    const fullRegen = await generateFullScriptForMasterContent(
      draft.id,
      [fixture.account.id],
      provider
    );
    assert.equal(fullRegen.ok, true);
    if (!fullRegen.ok) return;
    assert.equal(fullRegen.item.status, "scripted");
    assert.equal(fullRegen.item.reviewStatus, "in_review");
    assert.equal(fullRegen.item.plannedFor, "2027-07-11T14:30:00.000Z");
    assert.equal(getCalendarDisplayState(fullRegen.item), "planned_needs_reapproval");
  } finally {
    await db.masterContent.deleteMany({ where: { accountId: fixture.account.id } });
    await fixture.cleanup();
  }
});

test("unschedule vs reject vs restore invariants, past-slot handling, and conflict warnings", async () => {
  const fixture = await createFixture();
  try {
    // 1) Recommendation-backed scripted item preserves sourceContextJson across reject -> restore
    const rec = await createRecommendationIdeaDraft(fixture.account.id, {
      topic: "Webhook Retries",
      evidenceBasis: "4 comments asked",
      whyAudienceWantsIt: "Avoid duplicate messages",
      sourceDemandKeys: ["text:webhook"],
      evidence: [
        {
          demandLabel: "Webhook Retries",
          supportingCommentCount: 4,
          uniqueAudienceCount: 4,
          representativeComments: [{ text: "Retry loop?" }],
        },
      ],
    });
    const provider = new ScriptedStudioProvider({ fullResponses: [validAiOutput("Rec")] });
    await generateFullScriptForMasterContent(rec.id, [fixture.account.id], provider);
    await planMasterContent(rec.id, [fixture.account.id], {
      date: "2027-08-05",
      time: "19:00",
    });
    await updateMasterContentReviewStatus(rec.id, [fixture.account.id], "approve");

    // Unschedule reverts scheduled -> ready, clears plannedFor, keeps script & assets
    const unscheduled = await unscheduleMasterContent(rec.id, [fixture.account.id]);
    assert.equal(unscheduled.ok, true);
    if (!unscheduled.ok) return;
    assert.equal(unscheduled.previousStatus, "scheduled");
    assert.equal(unscheduled.nextStatus, "ready");
    assert.equal(unscheduled.item.plannedFor, null);
    assert.equal(unscheduled.item.plannedTimezone, null);
    assert.ok(unscheduled.item.scriptPackage);
    assert.ok(unscheduled.item.sourceContext);

    // Re-plan, then reject/archive -> clears plannedFor, sets status="rejected", keeps evidence
    await planMasterContent(rec.id, [fixture.account.id], {
      date: "2027-08-06",
      time: "19:00",
    });
    const rejected = await rejectMasterContent(rec.id, [fixture.account.id]);
    assert.equal(rejected.ok, true);
    if (!rejected.ok) return;
    assert.equal(rejected.item.status, "rejected");
    assert.equal(rejected.item.plannedFor, null);
    assert.equal(rejected.item.plannedTimezone, null);
    assert.ok(rejected.item.sourceContext);

    // Cannot plan a rejected item directly
    const planRejected = await planMasterContent(rec.id, [fixture.account.id], {
      date: "2027-08-07",
      time: "19:00",
    });
    assert.equal(planRejected.ok, false);
    if (!planRejected.ok) assert.equal(planRejected.code, "rejected_immutable");

    // Restore scripted rejected item -> scripted + in_review (clears reviewedAt so it shows Planned · In Review, not Needs Re-Approval), plannedFor=null
    const restoredScripted = await restoreMasterContent(rec.id, [fixture.account.id]);
    assert.equal(restoredScripted.ok, true);
    if (!restoredScripted.ok) return;
    assert.equal(restoredScripted.item.status, "scripted");
    assert.equal(restoredScripted.item.reviewStatus, "in_review");
    assert.equal(restoredScripted.item.reviewedAt, null);
    assert.equal(isNeedsReApproval(restoredScripted.item), false);
    assert.equal(restoredScripted.item.plannedFor, null);

    // Restore unscripted rejected idea -> idea + not_started
    const rawIdea = await createManualContentDraft(fixture.account.id, {}, "Archived Idea");
    await rejectMasterContent(rawIdea.id, [fixture.account.id]);
    const restoredIdea = await restoreMasterContent(rawIdea.id, [fixture.account.id]);
    assert.equal(restoredIdea.ok, true);
    if (!restoredIdea.ok) return;
    assert.equal(restoredIdea.item.status, "idea");
    assert.equal(restoredIdea.item.reviewStatus, "not_started");

    // 2) Past planned dates cannot be set via planMasterContent, and past-due scheduled items stay "scheduled"
    const pastPlanErr = await planMasterContent(rawIdea.id, [fixture.account.id], {
      date: "2020-01-10",
      time: "19:00",
    });
    assert.equal(pastPlanErr.ok, false);
    if (!pastPlanErr.ok) assert.equal(pastPlanErr.code, "validation_error");

    const overdueRow = await db.masterContent.create({
      data: {
        accountId: fixture.account.id,
        title: "Overdue Scheduled Item",
        status: "scheduled",
        reviewStatus: "approved",
        reviewedAt: new Date("2025-01-01T10:00:00Z"),
        plannedFor: new Date("2025-01-05T13:30:00Z"),
        plannedTimezone: "Asia/Kolkata",
      },
    });
    const fetchedOverdue = await getStudioContentById(overdueRow.id, [fixture.account.id]);
    assert.ok(fetchedOverdue);
    assert.equal(fetchedOverdue.status, "scheduled");
    assert.equal(getCalendarDisplayState(fetchedOverdue), "scheduled_overdue");

    // 3) Same-day & near-time (±30 min) non-blocking conflict warnings + quick idea creation
    const idea1 = await createQuickCalendarIdea(fixture.account.id, [fixture.account.id], {
      title: "Morning Reel Idea",
      format: "carousel",
      contentPillar: "Design",
      seriesOrCampaign: "Carousel Series",
      plannedSlot: { date: "2027-09-12", time: "19:00", timezone: "Asia/Kolkata" },
    });
    assert.equal(idea1.ok, true);
    if (!idea1.ok) return;
    assert.equal(idea1.item.format, "carousel");
    assert.equal(idea1.item.status, "idea");

    // 19:20 IST -> near_time conflict (20 min diff)
    const idea2 = await createQuickCalendarIdea(fixture.account.id, [fixture.account.id], {
      title: "Near-Time Conflict Idea",
      format: "educational_short",
      plannedSlot: { date: "2027-09-12", time: "19:20", timezone: "Asia/Kolkata" },
    });
    assert.equal(idea2.ok, true);
    if (!idea2.ok) return;
    assert.equal(idea2.conflicts.length, 1);
    assert.equal(idea2.conflicts[0].reason, "near_time");
    assert.equal(idea2.conflicts[0].diffMinutes, 20);

    // 10:00 IST same day -> same_day conflict
    const idea3 = await planMasterContent(rawIdea.id, [fixture.account.id], {
      date: "2027-09-12",
      time: "10:00",
    });
    assert.equal(idea3.ok, true);
    if (!idea3.ok) return;
    assert.equal(idea3.conflicts.length, 2);
    assert.ok(idea3.conflicts.every((c) => c.reason === "same_day"));
  } finally {
    await db.masterContent.deleteMany({ where: { accountId: fixture.account.id } });
    await fixture.cleanup();
  }
});

test("calendar schedule mutations enforce strict account isolation", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    const draftB = await createManualContentDraft(fixtureB.account.id, {}, "Account B Draft");

    const planCross = await planMasterContent(draftB.id, [fixtureA.account.id], {
      date: "2027-10-01",
      time: "19:00",
    });
    assert.equal(planCross.ok, false);
    if (!planCross.ok) assert.equal(planCross.code, "not_found");

    const unschedCross = await unscheduleMasterContent(draftB.id, [fixtureA.account.id]);
    assert.equal(unschedCross.ok, false);
    if (!unschedCross.ok) assert.equal(unschedCross.code, "not_found");

    const rejectCross = await rejectMasterContent(draftB.id, [fixtureA.account.id]);
    assert.equal(rejectCross.ok, false);
    if (!rejectCross.ok) assert.equal(rejectCross.code, "not_found");

    const restoreCross = await restoreMasterContent(draftB.id, [fixtureA.account.id]);
    assert.equal(restoreCross.ok, false);
    if (!restoreCross.ok) assert.equal(restoreCross.code, "not_found");

    const quickCross = await createQuickCalendarIdea(fixtureB.account.id, [fixtureA.account.id], {
      title: "Cross Account Idea",
    });
    assert.equal(quickCross.ok, false);
    if (!quickCross.ok) assert.equal(quickCross.code, "forbidden");
  } finally {
    await db.masterContent.deleteMany({
      where: { accountId: { in: [fixtureA.account.id, fixtureB.account.id] } },
    });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});
