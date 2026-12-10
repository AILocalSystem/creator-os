import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { parseCommentStatusFilter as parseClientStatusFilter } from "./comment-status-filter";
import {
  getCommentsExplorerData,
  parseCommentStatusFilter,
} from "./get-comments-explorer-data";

test("comments-filter-bar client component stays isolated from server-only db/env modules", () => {
  const filterBarSource = fs.readFileSync(
    path.join(process.cwd(), "src", "components", "comments-filter-bar.tsx"),
    "utf8"
  );
  const clientHelperSource = fs.readFileSync(
    path.join(process.cwd(), "src", "lib", "comments", "comment-status-filter.ts"),
    "utf8"
  );

  assert.equal(filterBarSource.includes("get-comments-explorer-data"), false);
  assert.equal(filterBarSource.includes("@/lib/db"), false);
  assert.equal(filterBarSource.includes("@/lib/env"), false);
  assert.equal(clientHelperSource.includes("@/lib/db"), false);
  assert.equal(clientHelperSource.includes("@/lib/env"), false);
  assert.equal(parseClientStatusFilter("creator_excluded"), "creator_excluded");
});

test("parseCommentStatusFilter accepts valid statuses and falls back to all", () => {
  assert.equal(parseCommentStatusFilter("pending"), "pending");
  assert.equal(parseCommentStatusFilter("analyzed"), "analyzed");
  assert.equal(parseCommentStatusFilter("creator_excluded"), "creator_excluded");
  assert.equal(parseCommentStatusFilter("unknown"), "all");
  assert.equal(parseCommentStatusFilter(undefined), "all");
});

test("distinguishes Analyzed, Pending audience, and Creator (excluded) counts and row statuses with search & scope isolation", async () => {
  const realFixture = await createFixture();
  const demoFixture = await createFixture();

  await db.account.update({
    where: { id: realFixture.account.id },
    data: {
      platform: "instagram",
      platformAccountId: `20000000000000001-${realFixture.tag}`,
      username: `Example_Creator_${realFixture.tag}`,
    },
  });
  await db.account.update({
    where: { id: demoFixture.account.id },
    data: {
      platform: "instagram",
      platformAccountId: `mock-ig-${demoFixture.tag}`,
      username: `demo_${demoFixture.tag}`,
    },
  });

  // 1) Analyzed audience comment
  const analyzedAudience = await realFixture.createInteraction("How much for consulting?", {
    authorExternalId: `fan-1-${realFixture.tag}`,
    authorUsername: `buyer_${realFixture.tag}`,
    publishedAt: new Date("2026-12-09T12:00:00.000Z"),
  });
  await db.commentAnalysis.create({
    data: {
      interactionId: analyzedAudience.id,
      primaryCategory: "SERVICE_REQUEST",
      sentiment: "positive",
      confidence: 0.94,
      inputHash: `hash-analyzed-${realFixture.tag}`,
    },
  });

  // 2) Creator-authored unanalyzed comment (mismatched Meta ID + lowercase username in SQLite)
  const creatorByUsername = await realFixture.createInteraction("DMing you the pricing details!", {
    authorExternalId: `17841400000000001-${realFixture.tag}`,
    authorUsername: `example_creator_${realFixture.tag}`,
    publishedAt: new Date("2026-12-09T11:00:00.000Z"),
  });

  // 3) Creator-authored unanalyzed comment (matching platformAccountId + leading @)
  const creatorById = await realFixture.createInteraction("Thanks for watching!", {
    authorExternalId: `20000000000000001-${realFixture.tag}`,
    authorUsername: `@EXAMPLE_CREATOR_${realFixture.tag}`,
    publishedAt: new Date("2026-12-09T10:00:00.000Z"),
  });

  // 4) Eligible pending audience comments
  const pendingAudience1 = await realFixture.createInteraction("Can you share pricing for workshops?", {
    authorExternalId: `fan-2-${realFixture.tag}`,
    authorUsername: `founder_${realFixture.tag}`,
    publishedAt: new Date("2026-12-09T09:00:00.000Z"),
  });
  const pendingAudience2 = await realFixture.createInteraction("Great breakdown on n8n!", {
    authorExternalId: `fan-3-${realFixture.tag}`,
    authorUsername: `builder_${realFixture.tag}`,
    publishedAt: new Date("2026-12-09T08:00:00.000Z"),
  });

  // 5) Demo account comment (must never appear when scoped to real account)
  await demoFixture.createInteraction("Demo pricing question", {
    authorUsername: `demo_user_${demoFixture.tag}`,
    publishedAt: new Date("2026-12-09T13:00:00.000Z"),
  });

  try {
    const allData = await getCommentsExplorerData({
      accountIds: [realFixture.account.id],
    });
    assert.deepEqual(allData.counts, {
      total: 5,
      analyzed: 1,
      pendingAudience: 2,
      creatorExcluded: 2,
      shown: 5,
    });

    const rowMap = new Map(allData.comments.map((c) => [c.id, c]));
    assert.equal(rowMap.get(analyzedAudience.id)?.analysisStatus, "analyzed");
    assert.equal(rowMap.get(creatorByUsername.id)?.analysisStatus, "creator_excluded");
    assert.equal(rowMap.get(creatorById.id)?.analysisStatus, "creator_excluded");
    assert.equal(rowMap.get(pendingAudience1.id)?.analysisStatus, "pending");
    assert.equal(rowMap.get(pendingAudience2.id)?.analysisStatus, "pending");

    // Status filters preserve full-scope counts while filtering shown rows
    const pendingOnly = await getCommentsExplorerData({
      accountIds: [realFixture.account.id],
      status: "pending",
    });
    assert.equal(pendingOnly.counts.total, 5);
    assert.equal(pendingOnly.counts.pendingAudience, 2);
    assert.equal(pendingOnly.counts.shown, 2);
    assert.deepEqual(
      pendingOnly.comments.map((c) => c.id),
      [pendingAudience1.id, pendingAudience2.id]
    );

    const creatorOnly = await getCommentsExplorerData({
      accountIds: [realFixture.account.id],
      status: "creator_excluded",
    });
    assert.equal(creatorOnly.counts.creatorExcluded, 2);
    assert.deepEqual(
      creatorOnly.comments.map((c) => c.id),
      [creatorByUsername.id, creatorById.id]
    );

    const analyzedOnly = await getCommentsExplorerData({
      accountIds: [realFixture.account.id],
      status: "analyzed",
    });
    assert.equal(analyzedOnly.counts.analyzed, 1);
    assert.deepEqual(
      analyzedOnly.comments.map((c) => c.id),
      [analyzedAudience.id]
    );

    // Search query `q` scopes counts & rows accurately
    const searchPricing = await getCommentsExplorerData({
      accountIds: [realFixture.account.id],
      q: "pricing",
    });
    assert.deepEqual(searchPricing.counts, {
      total: 2,
      analyzed: 0,
      pendingAudience: 1,
      creatorExcluded: 1,
      shown: 2,
    });
    assert.deepEqual(
      searchPricing.comments.map((c) => c.id),
      [creatorByUsername.id, pendingAudience1.id]
    );

    // Take limit is respected
    const limited = await getCommentsExplorerData({
      accountIds: [realFixture.account.id],
      take: 2,
    });
    assert.equal(limited.counts.total, 5);
    assert.equal(limited.counts.shown, 2);

    // Empty accountIds returns zero counts and no rows
    const emptyScope = await getCommentsExplorerData({ accountIds: [] });
    assert.deepEqual(emptyScope.counts, {
      total: 0,
      analyzed: 0,
      pendingAudience: 0,
      creatorExcluded: 0,
      shown: 0,
    });
    assert.equal(emptyScope.comments.length, 0);
  } finally {
    await realFixture.cleanup();
    await demoFixture.cleanup();
  }
});
