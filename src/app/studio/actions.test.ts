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
