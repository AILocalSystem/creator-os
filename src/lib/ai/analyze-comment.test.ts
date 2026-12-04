import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { ScriptedProvider } from "@/test-utils/scripted-provider";
import { analyzeInteraction } from "./analyze-comment";

const VALID_OUTPUT = {
  primaryCategory: "TOPIC_REQUEST",
  topic: "WhatsApp AI Agents",
  sentiment: "neutral",
  contentSignal: true,
  businessSignal: false,
  communitySignal: false,
  requiresReply: true,
  requiresHumanReview: false,
  confidence: 0.92,
};

test("valid output is persisted and preserves the original (multilingual) text", async () => {
  const fixture = await createFixture();
  try {
    const text = "हे WhatsApp सोबत काम करेल का?";
    const interaction = await fixture.createInteraction(text);
    const provider = new ScriptedProvider([VALID_OUTPUT]);

    const result = await analyzeInteraction(interaction.id, provider);
    assert.equal(result.status, "analyzed");

    const stored = await db.interaction.findUniqueOrThrow({ where: { id: interaction.id } });
    assert.equal(stored.text, text, "original text must never be overwritten");

    const analysis = await db.commentAnalysis.findUniqueOrThrow({ where: { interactionId: interaction.id } });
    assert.equal(analysis.primaryCategory, "TOPIC_REQUEST");
  } finally {
    await fixture.cleanup();
  }
});

test("unchanged text is skipped on a second run (duplicate analysis prevention)", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Can this work with WhatsApp?");
    const provider = new ScriptedProvider([VALID_OUTPUT, VALID_OUTPUT]);

    const first = await analyzeInteraction(interaction.id, provider);
    assert.equal(first.status, "analyzed");
    assert.equal(provider.calls.length, 1);

    const second = await analyzeInteraction(interaction.id, provider);
    assert.equal(second.status, "skipped_unchanged");
    assert.equal(provider.calls.length, 1, "provider must not be called again for unchanged text");
  } finally {
    await fixture.cleanup();
  }
});

test("low confidence forces requiresHumanReview even when the AI says false", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Maybe this works, not sure");
    const provider = new ScriptedProvider([{ ...VALID_OUTPUT, confidence: 0.4, requiresHumanReview: false }]);

    await analyzeInteraction(interaction.id, provider);
    const analysis = await db.commentAnalysis.findUniqueOrThrow({ where: { interactionId: interaction.id } });
    assert.equal(analysis.requiresHumanReview, true);
  } finally {
    await fixture.cleanup();
  }
});

test("invalid output triggers exactly one retry, then succeeds", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Some comment");
    const provider = new ScriptedProvider([{ primaryCategory: "NOT_REAL" }, VALID_OUTPUT]);

    const result = await analyzeInteraction(interaction.id, provider);
    assert.equal(result.status, "analyzed");
    assert.equal(provider.calls.length, 2);
    assert.ok(provider.calls[1].retryHint, "second attempt should carry feedback about what was wrong");
  } finally {
    await fixture.cleanup();
  }
});

test("invalid output twice → failed, and nothing malformed is persisted", async () => {
  const fixture = await createFixture();
  let interaction: Awaited<ReturnType<typeof fixture.createInteraction>> | undefined;
  try {
    interaction = await fixture.createInteraction("Some comment");
    const provider = new ScriptedProvider([{ primaryCategory: "NOT_REAL" }, { primaryCategory: "STILL_NOT_REAL" }]);

    const result = await analyzeInteraction(interaction.id, provider);
    assert.equal(result.status, "failed");

    const analysis = await db.commentAnalysis.findUnique({ where: { interactionId: interaction.id } });
    assert.equal(analysis, null, "no malformed analysis should ever be stored");
  } finally {
    // The failure path logs a SystemLog row (by design) — clean it up so it
    // doesn't pollute the Action Center's "failed analyses" attention query.
    if (interaction) {
      await db.systemLog.deleteMany({
        where: { category: "ai", message: "Comment analysis failed after retry", metadata: { contains: interaction.id } },
      });
    }
    await fixture.cleanup();
  }
});

// Regression coverage: the creator's own comments/replies on their own
// content are not audience data and must never be classified, scored, or
// notified as leads. Identity is checked by platformAccountId OR username
// (real Instagram data showed a comment's from.id can differ from the
// account's own platformAccountId — see analyze-comment.ts) — never
// inferred from comment text.

test("creator-authored comment is skipped before any AI call — never creates a lead", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Will dm you", {
      authorExternalId: fixture.account.platformAccountId,
      interactionType: "comment",
    });
    const provider = new ScriptedProvider([]); // must never be called

    const result = await analyzeInteraction(interaction.id, provider);
    assert.equal(result.status, "skipped_creator_authored");
    assert.equal(provider.calls.length, 0, "the AI provider must never be called for creator-authored text");

    const analysis = await db.commentAnalysis.findUnique({ where: { interactionId: interaction.id } });
    assert.equal(analysis, null, "no analysis should be stored for creator-authored interactions");

    const lead = await db.lead.findUnique({ where: { interactionId: interaction.id } });
    assert.equal(lead, null, "creator-authored interactions must never create a lead");

    // The interaction row itself must stay intact (spec: only excluded from
    // audience intelligence, never deleted).
    const stored = await db.interaction.findUniqueOrThrow({ where: { id: interaction.id } });
    assert.equal(stored.text, "Will dm you");
  } finally {
    await fixture.cleanup();
  }
});

test("creator-authored reply is skipped the same way as a creator-authored comment", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Sent you a message! Check it out!", {
      authorExternalId: fixture.account.platformAccountId,
      interactionType: "reply",
    });
    const provider = new ScriptedProvider([]);

    const result = await analyzeInteraction(interaction.id, provider);
    assert.equal(result.status, "skipped_creator_authored");
    assert.equal(provider.calls.length, 0);

    const lead = await db.lead.findUnique({ where: { interactionId: interaction.id } });
    assert.equal(lead, null);
  } finally {
    await fixture.cleanup();
  }
});

test("creator-authored comment is skipped by username when the platform id namespace differs (real Instagram behavior)", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Thanks for asking!", {
      authorExternalId: "17841400000000001", // different namespace than platformAccountId — matches real data
      authorUsername: fixture.account.username,
    });
    const provider = new ScriptedProvider([]);

    const result = await analyzeInteraction(interaction.id, provider);
    assert.equal(result.status, "skipped_creator_authored");
    assert.equal(provider.calls.length, 0);

    const lead = await db.lead.findUnique({ where: { interactionId: interaction.id } });
    assert.equal(lead, null);
  } finally {
    await fixture.cleanup();
  }
});

test("an audience member's comment (different author id) is still analyzed normally", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Can you build this for my business?", {
      authorExternalId: "some-other-instagram-user-id",
    });
    const provider = new ScriptedProvider([
      { ...VALID_OUTPUT, businessSignal: true, leadIntent: "SERVICE", leadStage: "discovery", primaryCategory: "SERVICE_REQUEST" },
    ]);

    const result = await analyzeInteraction(interaction.id, provider);
    assert.equal(result.status, "analyzed");
    assert.equal(provider.calls.length, 1, "a genuine audience comment must still reach the AI provider");

    const analysis = await db.commentAnalysis.findUniqueOrThrow({ where: { interactionId: interaction.id } });
    assert.equal(analysis.primaryCategory, "SERVICE_REQUEST");
  } finally {
    await fixture.cleanup();
  }
});

test("real Instagram posts have no title, only a caption — the caption reaches the provider as post context", async () => {
  const fixture = await createFixture();
  try {
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        title: null, // real Instagram Content rows never have a title, only a caption
        caption:
          "I charged a real estate builder ₹35,000 just to set up a WhatsApp AI Agent. Comment 'Setup' and I'll send you the details.",
      },
    });
    const interaction = await fixture.createInteraction("Setup");
    const provider = new ScriptedProvider([VALID_OUTPUT]);

    await analyzeInteraction(interaction.id, provider);

    assert.equal(provider.calls.length, 1);
    assert.equal(provider.calls[0].contentTitle, null);
    assert.ok(
      provider.calls[0].contentCaption?.includes("WhatsApp AI Agent"),
      "the real post caption must reach the provider as context, not just the (always-null) title"
    );
    assert.equal(provider.calls[0].interactionType, "comment");
  } finally {
    await fixture.cleanup();
  }
});

test("an audience comment with no authorExternalId at all is still analyzed normally", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Nice video!"); // no authorExternalId override
    const provider = new ScriptedProvider([VALID_OUTPUT]);
    const result = await analyzeInteraction(interaction.id, provider);
    assert.equal(result.status, "analyzed");
    assert.equal(provider.calls.length, 1);
  } finally {
    await fixture.cleanup();
  }
});
