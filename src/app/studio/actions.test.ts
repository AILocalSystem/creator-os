import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import {
  createManualStudioContentAction,
  generateFullScriptAction,
  regenerateCaptionAction,
  regenerateSectionAction,
  saveStudioDraftAction,
  setStudioReviewAction,
} from "./actions";

test("createManualStudioContentAction enforces real/demo scope and rejects out-of-scope accountIds", async () => {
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
    // Active real account puts getServerDataScope() into "real" mode,
    // so passing the demo accountId must be rejected as forbidden.
    const demoAttempt = await createManualStudioContentAction({
      accountId: demoAccount.id,
      title: "Demo Draft Should Fail In Real Mode",
    });
    assert.equal(demoAttempt.ok, false);
    if (!demoAttempt.ok) {
      assert.equal(demoAttempt.code, "forbidden");
    }

    // Passing a non-existent accountId must also be rejected.
    const unknownAttempt = await createManualStudioContentAction({
      accountId: "non-existent-account-id",
      title: "Unknown Account Draft",
    });
    assert.equal(unknownAttempt.ok, false);
    if (!unknownAttempt.ok) {
      assert.equal(unknownAttempt.code, "forbidden");
    }

    // Passing the scoped real accountId succeeds.
    const created = await createManualStudioContentAction({
      accountId: realFixture.account.id,
      title: "Real Scoped Draft",
      contentPillar: "n8n",
      brief: { language: "hinglish", durationPreset: "45_60s" },
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(created.item.accountId, realFixture.account.id);
    assert.equal(created.item.sourceKind, "manual");
    assert.equal(created.item.status, "idea");

    // Seed a demo MasterContent row directly and verify Studio actions reject mutating it in real mode.
    const demoDraft = await db.masterContent.create({
      data: {
        accountId: demoAccount.id,
        title: "Demo Only Draft",
        status: "idea",
        sourceKind: "manual",
      },
    });

    const crossSave = await saveStudioDraftAction({
      masterContentId: demoDraft.id,
      patch: { title: "Should Not Mutate Demo" },
    });
    assert.equal(crossSave.ok, false);
    if (!crossSave.ok) assert.equal(crossSave.code, "not_found");

    const crossReview = await setStudioReviewAction({
      masterContentId: demoDraft.id,
      decision: "approve",
    });
    assert.equal(crossReview.ok, false);
    if (!crossReview.ok) assert.equal(crossReview.code, "not_found");

    // In-scope save & review succeed
    const saved = await saveStudioDraftAction({
      masterContentId: created.id,
      expectedUpdatedAt: created.item.updatedAt,
      patch: { title: "Updated Real Scoped Draft" },
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    assert.equal(saved.item.title, "Updated Real Scoped Draft");

    const staleSave = await saveStudioDraftAction({
      masterContentId: created.id,
      expectedUpdatedAt: created.item.updatedAt,
      patch: { title: "Stale Save" },
    });
    assert.equal(staleSave.ok, false);
    if (!staleSave.ok) assert.equal(staleSave.code, "conflict");

    const reviewed = await setStudioReviewAction({
      masterContentId: created.id,
      decision: "approve",
    });
    assert.equal(reviewed.ok, true);
    if (reviewed.ok) {
      assert.equal(reviewed.item.reviewStatus, "approved");
      assert.equal(reviewed.item.status, "ready");
    }
  } finally {
    await db.masterContent.deleteMany({
      where: { accountId: { in: [realFixture.account.id, demoAccount.id] } },
    });
    await db.account.delete({ where: { id: demoAccount.id } }).catch(() => {});
    await realFixture.cleanup();
  }
});

test("studio generation actions validate inputs and reject out-of-scope IDs without calling AI", async () => {
  const invalidGen = await generateFullScriptAction({ masterContentId: "   " });
  assert.equal(invalidGen.ok, false);
  if (!invalidGen.ok) assert.equal(invalidGen.code, "validation_error");

  const missingGen = await generateFullScriptAction({ masterContentId: "missing-id" });
  assert.equal(missingGen.ok, false);

  const missingSec = await regenerateSectionAction({
    masterContentId: "missing-id",
    sectionKey: "hook",
  });
  assert.equal(missingSec.ok, false);

  const missingCap = await regenerateCaptionAction({ masterContentId: "missing-id" });
  assert.equal(missingCap.ok, false);
});

test("includeAccountLearning opt-in persists across create/save actions and respects real/demo isolation", async () => {
  const realFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-learn-${tag}`,
      username: `mock-learn-${tag}`,
      status: "connected",
    },
  });

  try {
    // Omitted opt-in never auto-enables learned context.
    const defaultDraft = await createManualStudioContentAction({
      accountId: realFixture.account.id,
      title: "Default Learning Draft",
      brief: { language: "english" },
    });
    assert.equal(defaultDraft.ok, true);
    if (!defaultDraft.ok) return;
    assert.equal(Boolean(defaultDraft.item.brief.includeAccountLearning), false);

    // Explicit opt-in persists cleanly on creation.
    const optedIn = await createManualStudioContentAction({
      accountId: realFixture.account.id,
      title: "Opted-In Learning Draft",
      contentPillar: "WhatsApp AI",
      brief: {
        language: "hinglish",
        durationPreset: "45_60s",
        includeAccountLearning: true,
      },
    });
    assert.equal(optedIn.ok, true);
    if (!optedIn.ok) return;
    assert.equal(optedIn.item.brief.includeAccountLearning, true);

    // Toggling off and back on persists cleanly via saveStudioDraftAction.
    const turnedOff = await saveStudioDraftAction({
      masterContentId: optedIn.id,
      expectedUpdatedAt: optedIn.item.updatedAt,
      patch: { brief: { includeAccountLearning: false } },
    });
    assert.equal(turnedOff.ok, true);
    if (!turnedOff.ok) return;
    assert.equal(turnedOff.item.brief.includeAccountLearning, false);

    const turnedOn = await saveStudioDraftAction({
      masterContentId: optedIn.id,
      expectedUpdatedAt: turnedOff.item.updatedAt,
      patch: { brief: { includeAccountLearning: true } },
    });
    assert.equal(turnedOn.ok, true);
    if (!turnedOn.ok) return;
    assert.equal(turnedOn.item.brief.includeAccountLearning, true);

    // Real/demo isolation still blocks mutating or invoking learning actions on demo drafts.
    const demoDraft = await db.masterContent.create({
      data: {
        accountId: demoAccount.id,
        title: "Demo Learning Draft",
        status: "idea",
        sourceKind: "manual",
      },
    });

    const demoCreateBlocked = await createManualStudioContentAction({
      accountId: demoAccount.id,
      title: "Blocked Demo Opt-In",
      brief: { includeAccountLearning: true },
    });
    assert.equal(demoCreateBlocked.ok, false);
    if (!demoCreateBlocked.ok) assert.equal(demoCreateBlocked.code, "forbidden");

    const demoSaveBlocked = await saveStudioDraftAction({
      masterContentId: demoDraft.id,
      patch: { brief: { includeAccountLearning: true } },
    });
    assert.equal(demoSaveBlocked.ok, false);
    if (!demoSaveBlocked.ok) assert.equal(demoSaveBlocked.code, "not_found");

    const demoGenBlocked = await generateFullScriptAction({
      masterContentId: demoDraft.id,
      includeAccountLearning: true,
    });
    assert.equal(demoGenBlocked.ok, false);
    if (!demoGenBlocked.ok) assert.equal(demoGenBlocked.code, "not_found");

    const demoSecBlocked = await regenerateSectionAction({
      masterContentId: demoDraft.id,
      sectionKey: "hook",
      includeAccountLearning: true,
    });
    assert.equal(demoSecBlocked.ok, false);
    if (!demoSecBlocked.ok) assert.equal(demoSecBlocked.code, "not_found");

    const demoCapBlocked = await regenerateCaptionAction({
      masterContentId: demoDraft.id,
      includeAccountLearning: true,
    });
    assert.equal(demoCapBlocked.ok, false);
    if (!demoCapBlocked.ok) assert.equal(demoCapBlocked.code, "not_found");
  } finally {
    await db.masterContent.deleteMany({
      where: { accountId: { in: [realFixture.account.id, demoAccount.id] } },
    });
    await db.account.delete({ where: { id: demoAccount.id } }).catch(() => {});
    await realFixture.cleanup();
  }
});

test("createManualStudioContentAction resolves sourcePostId server-side into sourceContextJson while keeping sourceKind=manual", async () => {
  const realFixture = await createFixture();
  const otherFixture = await createFixture();

  try {
    await db.contentClassification.create({
      data: {
        contentId: realFixture.content.id,
        accountId: realFixture.account.id,
        pillar: "n8n Automations",
        editorialFormat: "screen_demo_reel",
        hookPattern: "demo_first",
        ctaType: "keyword_comment",
        classificationSource: "manual",
        manuallyVerified: true,
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: realFixture.content.id,
        capturedAt: new Date("2026-12-10T12:00:00.000Z"),
        status: "ok",
        views: 1950,
        reach: 1500,
        likes: 90,
        comments: 10,
        saves: 60,
        shares: 15,
      },
    });

    const created = await createManualStudioContentAction({
      accountId: realFixture.account.id,
      title: "Follow-up n8n Reel",
      contentPillar: "n8n Automations",
      sourcePostId: realFixture.content.id,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(created.item.sourceKind, "manual");
    assert.ok(created.item.sourceContext);
    assert.equal(created.item.sourceContext!.evidenceBasis, "Inspired by past post");
    assert.deepEqual(created.item.sourceContext!.sourceDemandKeys, []);
    assert.deepEqual(created.item.sourceContext!.evidence, []);
    assert.deepEqual(created.item.sourceContext!.experiment?.supportingPostIds, [
      realFixture.content.id,
    ]);

    // Foreign sourcePostId is ignored (never attaches cross-account context)
    const crossPostAttempt = await createManualStudioContentAction({
      accountId: realFixture.account.id,
      title: "Cross Account Post Ref",
      sourcePostId: otherFixture.content.id,
    });
    assert.equal(crossPostAttempt.ok, true);
    if (crossPostAttempt.ok) {
      assert.equal(crossPostAttempt.item.sourceKind, "manual");
      assert.equal(crossPostAttempt.item.sourceContext, null);
    }
  } finally {
    await db.masterContent.deleteMany({
      where: { accountId: { in: [realFixture.account.id, otherFixture.account.id] } },
    });
    await db.analyticsSnapshot.deleteMany({
      where: {
        contentId: { in: [realFixture.content.id, otherFixture.content.id] },
      },
    });
    await db.contentClassification.deleteMany({
      where: {
        contentId: { in: [realFixture.content.id, otherFixture.content.id] },
      },
    });
    await otherFixture.cleanup();
    await realFixture.cleanup();
  }
});
