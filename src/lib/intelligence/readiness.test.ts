import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { saveContentClassification } from "./classify-content";
import { getPhase7ReadinessData } from "./readiness";

test("getPhase7ReadinessData accurately counts ok/partial/unsynced/pending/expired/error/unsupported/classified and isolates accounts", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    // Post 1 (fixtureA.content): ok snapshot + complete manual classification
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixtureA.content.id,
        snapshotDateKey: "2026-12-18",
        status: "ok",
        views: 1200,
        reach: 900,
        metricStatusJson: JSON.stringify({ views: "ok", reach: "ok" }),
      },
    });
    await saveContentClassification([fixtureA.account.id], {
      contentId: fixtureA.content.id,
      pillar: "AI Agents",
      editorialFormat: "talking_head_reel",
      language: "hinglish",
      hookPattern: "question",
      ctaType: "keyword_comment",
      mode: "manual_save",
    });

    // Post 2: partial snapshot with 2 unsupported slots (counts as evaluated!)
    const partialPost = await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `p-partial-${fixtureA.tag}`,
        contentType: "carousel",
        mediaProductType: "CAROUSEL_ALBUM",
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: partialPost.id,
        snapshotDateKey: "2026-12-18",
        status: "partial",
        views: 400,
        metricStatusJson: JSON.stringify({
          views: "ok",
          avgWatchTimeMs: "unsupported",
          totalWatchTimeMs: "unsupported",
        }),
      },
    });

    // Post 3: never refreshed
    const unsyncedPost = await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `p-unsynced-${fixtureA.tag}`,
        contentType: "reel",
      },
    });

    // Post 4: pending processing
    const pendingPost = await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `p-pending-${fixtureA.tag}`,
        contentType: "reel",
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: pendingPost.id,
        snapshotDateKey: "2026-12-18",
        status: "pending_processing",
      },
    });

    // Post 5: retention expired
    const expiredPost = await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `p-expired-${fixtureA.tag}`,
        contentType: "reel",
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: expiredPost.id,
        snapshotDateKey: "2026-12-18",
        status: "unavailable",
        metricStatusJson: JSON.stringify({ views: "retention_expired" }),
      },
    });

    // Post 6: API/permission error
    const errorPost = await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `p-err-${fixtureA.tag}`,
        contentType: "reel",
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: errorPost.id,
        snapshotDateKey: "2026-12-18",
        status: "error",
        errorMessage: "API error",
      },
    });

    // Account B post must never bleed into Account A readiness
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixtureB.content.id,
        snapshotDateKey: "2026-12-18",
        status: "ok",
        views: 99999,
      },
    });

    const readiness = await getPhase7ReadinessData([fixtureA.account.id]);
    assert.equal(readiness.summary.totalSyncedPosts, 6);
    assert.equal(readiness.summary.evaluatedOkCount, 1);
    assert.equal(readiness.summary.evaluatedPartialCount, 1);
    assert.equal(readiness.summary.evaluatedTotalCount, 2);
    assert.equal(readiness.summary.notYetRefreshedCount, 1);
    assert.equal(readiness.summary.pendingProcessingCount, 1);
    assert.equal(readiness.summary.retentionExpiredCount, 1);
    assert.equal(readiness.summary.errorOrPermissionCount, 1);
    assert.equal(readiness.summary.postsWithUnsupportedMetricsCount, 1);
    assert.equal(readiness.summary.unsupportedMetricSlotsCount, 2);
    assert.equal(readiness.summary.classificationCompleteCount, 1);
    assert.equal(readiness.summary.classificationIncompleteCount, 5);
    assert.equal(readiness.summary.coreCompleteCount, 1);
    assert.equal(readiness.summary.coreIncompleteCount, 5);
    assert.equal(readiness.summary.manuallyVerifiedCount, 1);
    assert.equal(
      readiness.posts.some((p) => p.id === fixtureB.content.id),
      false
    );
    assert.ok(unsyncedPost.id);
  } finally {
    await db.analyticsSnapshot.deleteMany({
      where: { content: { accountId: { in: [fixtureA.account.id, fixtureB.account.id] } } },
    });
    await db.contentClassification.deleteMany({ where: { accountId: fixtureA.account.id } });
    await db.content.deleteMany({
      where: { accountId: fixtureA.account.id, id: { not: fixtureA.content.id } },
    });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("getPhase7ReadinessData counts coreCompleteCount when Main Topic + Opening Style + Viewer Action are set even with null optional format/language", async () => {
  const empty = await getPhase7ReadinessData([]);
  assert.equal(empty.summary.coreCompleteCount, 0);
  assert.equal(empty.summary.coreIncompleteCount, 0);

  const fixture = await createFixture();
  const extraIds: string[] = [];
  try {
    // Post 1 (fixture.content): full 5-field classification -> complete + coreComplete
    await saveContentClassification([fixture.account.id], {
      contentId: fixture.content.id,
      pillar: "WhatsApp AI Agents",
      editorialFormat: "talking_head_reel",
      language: "hinglish",
      hookPattern: "question",
      ctaType: "keyword_comment",
      mode: "manual_save",
    });

    // Post 2: core 3 fields via confirm_ai with editorialFormat: null & language: null -> incomplete (5-field) YET coreComplete!
    const coreOnlyPost = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `p-core-only-${fixture.tag}`,
        contentType: "reel",
      },
    });
    extraIds.push(coreOnlyPost.id);
    await saveContentClassification([fixture.account.id], {
      contentId: coreOnlyPost.id,
      pillar: "AI Voice & Calling Agents",
      editorialFormat: null,
      language: null,
      hookPattern: "problem_callout",
      ctaType: "dm_inquiry",
      mode: "confirm_ai",
    });

    // Post 3: missing ctaType (Viewer Action) even though optional format & language exist -> coreIncomplete!
    const missingCoreCtaPost = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `p-missing-cta-${fixture.tag}`,
        contentType: "reel",
      },
    });
    extraIds.push(missingCoreCtaPost.id);
    await saveContentClassification([fixture.account.id], {
      contentId: missingCoreCtaPost.id,
      pillar: "AI Marketing & Growth Channels",
      editorialFormat: "demo_walkthrough",
      language: "english",
      hookPattern: "direct_howto",
      ctaType: null,
      mode: "manual_save",
    });

    // Post 4: unclassified -> coreIncomplete
    const unclassifiedPost = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `p-unclassified-${fixture.tag}`,
        contentType: "carousel",
      },
    });
    extraIds.push(unclassifiedPost.id);

    const readiness = await getPhase7ReadinessData([fixture.account.id]);
    assert.equal(readiness.summary.totalSyncedPosts, 4);
    assert.equal(readiness.summary.classificationCompleteCount, 1);
    assert.equal(readiness.summary.classificationIncompleteCount, 3);
    assert.equal(readiness.summary.coreCompleteCount, 2);
    assert.equal(readiness.summary.coreIncompleteCount, 2);
    assert.equal(readiness.summary.manuallyVerifiedCount, 3);
    assert.equal(readiness.summary.aiInferredAcceptedCount, 0);

    const coreOnlyRow = readiness.posts.find((p) => p.id === coreOnlyPost.id);
    assert.ok(coreOnlyRow);
    assert.equal(coreOnlyRow.effective.effectiveSource, "ai_inferred");
    assert.equal(coreOnlyRow.effective.manuallyVerified, true);
    assert.equal(coreOnlyRow.effective.isComplete, false);
    assert.deepEqual(coreOnlyRow.effective.missingFields, ["editorialFormat", "language"]);
    assert.equal(coreOnlyRow.effective.isCoreComplete, true);
    assert.deepEqual(coreOnlyRow.effective.missingCoreFields, []);
  } finally {
    await db.contentClassification.deleteMany({ where: { accountId: fixture.account.id } });
    await db.content.deleteMany({ where: { id: { in: extraIds } } });
    await fixture.cleanup();
  }
});
