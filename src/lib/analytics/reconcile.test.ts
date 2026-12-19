import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import {
  linkContentToMasterContent,
  listReconciliationCandidates,
  setContentStandalone,
  unlinkContentFromMasterContent,
} from "./reconcile";

test("listReconciliationCandidates enforces scope, excludes rejected by default, attaches non-binding hints, and never auto-links", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    await db.content.update({
      where: { id: fixtureA.content.id },
      data: {
        caption: "How to build a WhatsApp AI Agent workflow in n8n",
        publishedAt: new Date("2026-12-05T13:30:00Z"),
      },
    });

    const matchDraft = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "WhatsApp AI Agent with n8n",
        topic: "n8n WhatsApp Agent",
        status: "scheduled",
        reviewStatus: "approved",
        plannedFor: new Date("2026-12-04T13:30:00Z"),
      },
    });
    const rejectedDraft = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Archived Old Idea",
        status: "rejected",
      },
    });
    const foreignDraft = await db.masterContent.create({
      data: {
        accountId: fixtureB.account.id,
        title: "Other Account WhatsApp AI Agent",
        status: "ready",
      },
    });

    const forbidden = await listReconciliationCandidates(fixtureA.content.id, [fixtureB.account.id]);
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) assert.equal(forbidden.code, "forbidden");

    const listed = await listReconciliationCandidates(fixtureA.content.id, [fixtureA.account.id]);
    assert.equal(listed.ok, true);
    if (!listed.ok) return;

    assert.equal(listed.candidates.length, 1);
    assert.equal(listed.candidates[0].id, matchDraft.id);
    assert.ok(listed.candidates[0].suggestedMatchReason?.includes("Suggested match"));
    assert.equal(listed.candidates.some((c) => c.id === rejectedDraft.id), false);
    assert.equal(listed.candidates.some((c) => c.id === foreignDraft.id), false);

    // Must never auto-link
    const contentAfter = await db.content.findUniqueOrThrow({ where: { id: fixtureA.content.id } });
    assert.equal(contentAfter.masterContentId, null);

    const withRejected = await listReconciliationCandidates(fixtureA.content.id, [fixtureA.account.id], {
      includeRejected: true,
    });
    assert.equal(withRejected.ok, true);
    if (withRejected.ok) {
      assert.equal(withRejected.candidates.length, 2);
    }
  } finally {
    await db.masterContent.deleteMany({
      where: { accountId: { in: [fixtureA.account.id, fixtureB.account.id] } },
    });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("linkContentToMasterContent validates same-account scope, enforces duplicate guard, and preserves Studio creative data", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    const plannedFor = new Date("2026-12-06T13:30:00Z");
    const masterA = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Original Studio Script",
        status: "scheduled",
        reviewStatus: "approved",
        plannedFor,
        plannedTimezone: "Asia/Kolkata",
        scriptPackageJson: '{"sections":[{"key":"hook","text":"Keep me intact"}]}',
        publishingAssetsJson: '{"caption":"Studio caption intact"}',
        sourceContextJson: '{"topic":"n8n"}',
      },
    });
    const masterB = await db.masterContent.create({
      data: {
        accountId: fixtureB.account.id,
        title: "Account B Draft",
        status: "ready",
      },
    });

    // Cross-account link blocked
    const crossAttempt = await linkContentToMasterContent(
      [fixtureA.account.id, fixtureB.account.id],
      { contentId: fixtureA.content.id, masterContentId: masterB.id }
    );
    assert.equal(crossAttempt.ok, false);
    if (!crossAttempt.ok) assert.equal(crossAttempt.code, "forbidden");

    // Mark standalone first, then link -> clears isStandalone and keeps status unless markMasterContentPublished=true
    await setContentStandalone([fixtureA.account.id], fixtureA.content.id, true);
    const linked = await linkContentToMasterContent([fixtureA.account.id], {
      contentId: fixtureA.content.id,
      masterContentId: masterA.id,
      markMasterContentPublished: false,
    });
    assert.equal(linked.ok, true);
    if (!linked.ok) return;
    assert.equal(linked.masterContentStatus, "scheduled");

    const post1 = await db.content.findUniqueOrThrow({ where: { id: fixtureA.content.id } });
    assert.equal(post1.masterContentId, masterA.id);
    assert.equal(post1.isStandalone, false);

    // Second IG post linking to same MasterContent requires explicit duplicate confirmation
    const post2 = await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `dup-${randomUUID().slice(0, 8)}`,
        contentType: "reel",
        caption: "Re-upload",
      },
    });

    const dupBlocked = await linkContentToMasterContent([fixtureA.account.id], {
      contentId: post2.id,
      masterContentId: masterA.id,
    });
    assert.equal(dupBlocked.ok, false);
    if (!dupBlocked.ok) {
      assert.equal(dupBlocked.code, "duplicate_link_confirmation_required");
      assert.equal(dupBlocked.existingContentId, fixtureA.content.id);
    }

    const dupConfirmed = await linkContentToMasterContent([fixtureA.account.id], {
      contentId: post2.id,
      masterContentId: masterA.id,
      allowMultipleSamePlatformLinks: true,
      markMasterContentPublished: true,
    });
    assert.equal(dupConfirmed.ok, true);
    if (dupConfirmed.ok) assert.equal(dupConfirmed.masterContentStatus, "published");

    // Studio fields remain 100% intact
    const masterAfter = await db.masterContent.findUniqueOrThrow({ where: { id: masterA.id } });
    assert.equal(masterAfter.plannedFor?.toISOString(), plannedFor.toISOString());
    assert.equal(masterAfter.scriptPackageJson, '{"sections":[{"key":"hook","text":"Keep me intact"}]}');
    assert.equal(masterAfter.publishingAssetsJson, '{"caption":"Studio caption intact"}');
    assert.equal(masterAfter.sourceContextJson, '{"topic":"n8n"}');
  } finally {
    await db.content.deleteMany({
      where: { accountId: fixtureA.account.id, id: { not: fixtureA.content.id } },
    });
    await db.masterContent.deleteMany({
      where: { accountId: { in: [fixtureA.account.id, fixtureB.account.id] } },
    });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("unlinkContentFromMasterContent preserves snapshots and optionally reverts status; setContentStandalone guards linked posts", async () => {
  const fixture = await createFixture();
  try {
    const master = await db.masterContent.create({
      data: {
        accountId: fixture.account.id,
        title: "Published Draft",
        status: "scheduled",
        reviewStatus: "approved",
        plannedFor: new Date("2026-12-08T13:30:00Z"),
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixture.content.id,
        snapshotDateKey: "2026-12-08",
        views: 3200,
        reach: 2400,
      },
    });

    await linkContentToMasterContent([fixture.account.id], {
      contentId: fixture.content.id,
      masterContentId: master.id,
      markMasterContentPublished: true,
    });

    const standaloneBlocked = await setContentStandalone([fixture.account.id], fixture.content.id, true);
    assert.equal(standaloneBlocked.ok, false);
    if (!standaloneBlocked.ok) assert.equal(standaloneBlocked.code, "already_linked");

    const unlinked = await unlinkContentFromMasterContent([fixture.account.id], {
      contentId: fixture.content.id,
      revertStatus: true,
    });
    assert.equal(unlinked.ok, true);
    if (!unlinked.ok) return;
    assert.equal(unlinked.previousMasterContentId, master.id);
    assert.equal(unlinked.revertedMasterContentStatus, "scheduled");

    const snapsAfter = await db.analyticsSnapshot.count({ where: { contentId: fixture.content.id } });
    assert.equal(snapsAfter, 1);

    const standaloneOk = await setContentStandalone([fixture.account.id], fixture.content.id, true);
    assert.equal(standaloneOk.ok, true);
    if (standaloneOk.ok) assert.equal(standaloneOk.isStandalone, true);
  } finally {
    await db.analyticsSnapshot.deleteMany({ where: { contentId: fixture.content.id } });
    await db.masterContent.deleteMany({ where: { accountId: fixture.account.id } });
    await fixture.cleanup();
  }
});
