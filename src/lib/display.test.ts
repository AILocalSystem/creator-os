import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import {
  buildCommentSearchWhere,
  formatCommunityStateLabel,
  formatDemandSlugLabel,
  formatIstTimestamp,
  formatLeadIntentLabel,
  formatLeadStatusLabel,
  formatPlatformLabel,
  formatPrimaryCategoryLabel,
  formatUtcTimestamp,
  getAuthorDisplay,
  getContentTitle,
} from "./display";

test("getContentTitle prefers title, falls back to normalized caption, then fallback", () => {
  assert.equal(
    getContentTitle({ title: "YouTube Title", caption: "Ignored caption" }),
    "YouTube Title"
  );
  assert.equal(
    getContentTitle({ title: null, caption: "First line\n\nSecond line   here" }),
    "First line Second line here"
  );
  assert.equal(
    getContentTitle({ title: "   ", caption: "   " }, { fallback: "unknown content" }),
    "unknown content"
  );
  assert.equal(getContentTitle(null, { fallback: "-" }), "-");
});

test("getContentTitle truncates long captions cleanly", () => {
  const longCaption = "A".repeat(120);
  const result = getContentTitle({ title: null, caption: longCaption }, { maxLength: 20 });
  assert.equal(result.length, 20);
  assert.ok(result.endsWith("…"));
});

test("getAuthorDisplay prefers authorName, falls back to @authorUsername, then unknown", () => {
  assert.equal(
    getAuthorDisplay({ authorName: "Jane Doe", authorUsername: "janedoe" }),
    "Jane Doe"
  );
  assert.equal(
    getAuthorDisplay({ authorName: null, authorUsername: "ig_handle" }),
    "@ig_handle"
  );
  assert.equal(
    getAuthorDisplay({ authorName: "  ", authorUsername: "@already_prefixed" }),
    "@already_prefixed"
  );
  assert.equal(getAuthorDisplay({ authorName: null, authorUsername: null }), "unknown");
  assert.equal(getAuthorDisplay(null), "unknown");
});

test("buildCommentSearchWhere builds text, authorName, and authorUsername OR clauses", () => {
  const where = buildCommentSearchWhere({ platform: "instagram", q: "@alice" });
  assert.equal(where.platform, "instagram");
  assert.deepEqual(where.OR, [
    { text: { contains: "@alice", mode: "insensitive" } },
    { authorName: { contains: "@alice", mode: "insensitive" } },
    { authorUsername: { contains: "@alice", mode: "insensitive" } },
    { authorUsername: { contains: "alice", mode: "insensitive" } },
  ]);

  assert.deepEqual(buildCommentSearchWhere({ platform: "", q: "   " }), {});
});

test("buildCommentSearchWhere matches real IG interactions by text, authorName, and authorUsername", async () => {
  const fixture = await createFixture();
  const byText = await fixture.createInteraction(`Need pricing_${fixture.tag}`, {
    authorUsername: "user_one",
  });
  const byUsername = await fixture.createInteraction("Great reel!", {
    authorUsername: `handle_${fixture.tag}`,
  });
  const byAuthorName = await db.interaction.create({
    data: {
      platform: "youtube",
      accountId: fixture.account.id,
      contentId: fixture.content.id,
      externalId: `test-name-${fixture.tag}`,
      text: "Nice breakdown",
      interactionType: "comment",
      authorName: `DisplayName_${fixture.tag}`,
      publishedAt: new Date(),
    },
  });

  try {
    const textMatches = await db.interaction.findMany({
      where: buildCommentSearchWhere({ platform: "instagram", q: `pricing_${fixture.tag}` }),
    });
    assert.deepEqual(textMatches.map((m) => m.id), [byText.id]);

    const handleMatches = await db.interaction.findMany({
      where: buildCommentSearchWhere({ platform: "instagram", q: `@handle_${fixture.tag}` }),
    });
    assert.deepEqual(handleMatches.map((m) => m.id), [byUsername.id]);

    const nameMatches = await db.interaction.findMany({
      where: buildCommentSearchWhere({ q: `DisplayName_${fixture.tag}` }),
    });
    assert.deepEqual(nameMatches.map((m) => m.id), [byAuthorName.id]);
  } finally {
    await db.interaction.delete({ where: { id: byAuthorName.id } }).catch(() => {});
    await fixture.cleanup();
  }
});

test("formatUtcTimestamp formats valid timestamps cleanly and handles null/invalid", () => {
  assert.equal(formatUtcTimestamp("2026-12-09T14:30:00.000Z"), "Dec 9, 2026, 14:30 UTC");
  assert.equal(formatUtcTimestamp(null), null);
  assert.equal(formatUtcTimestamp("not-a-date"), "not-a-date");
});

test("formatIstTimestamp formats Asia/Kolkata IST and enum formatters humanize internal codes", () => {
  const ist = formatIstTimestamp("2026-12-09T14:30:00.000Z");
  assert.ok(ist?.includes("20:00 IST"), `Expected 20:00 IST, got ${ist}`);
  assert.equal(formatIstTimestamp(null), null);
  assert.equal(formatLeadIntentLabel("AI_AGENT_BUILD"), "AI Agent Build");
  assert.equal(formatLeadStatusLabel("not_relevant"), "Dismissed");
  assert.equal(formatCommunityStateLabel("returning_engager"), "Returning Viewer");
  assert.equal(formatPrimaryCategoryLabel("NEW_VIDEO_IDEA"), "Video Idea");
  assert.equal(formatPlatformLabel("instagram"), "Instagram");
  assert.equal(formatDemandSlugLabel("topic:n8n_whatsapp_agent"), "N8n Whatsapp Agent");
});
