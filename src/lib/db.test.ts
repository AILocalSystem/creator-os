import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "./db";
import { encryptToken, decryptToken } from "./social/token-crypto";

test("PostgreSQL integration: transactions, FK cascade, self-referencing replies, UTC timestamps, case-insensitive search, and encrypted token round-trip", async () => {
  const tag = `pgtest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const rawToken = `ig_synthetic_token_${tag}`;
  const encrypted = encryptToken(rawToken);
  const plannedInstant = new Date("2026-12-25T13:30:00.000Z");

  const account = await db.$transaction(async (tx) => {
    const createdAccount = await tx.account.create({
      data: {
        platform: "instagram",
        platformAccountId: `17841400000${Math.floor(Math.random() * 100000)}`,
        username: `Example_Creator_${tag}`,
        accessTokenRef: encrypted,
        tokenExpiresAt: new Date("2027-02-01T00:00:00.000Z"),
        status: "connected",
      },
    });

    await tx.masterContent.create({
      data: {
        accountId: createdAccount.id,
        title: `WhatsApp AI Agent Guide ${tag}`,
        topic: "AI Automation",
        plannedFor: plannedInstant,
        plannedTimezone: "Asia/Kolkata",
      },
    });

    const content = await tx.content.create({
      data: {
        accountId: createdAccount.id,
        platform: "instagram",
        platformContentId: `post-${tag}`,
        contentType: "reel",
        caption: "Synthetic Postgres test caption",
      },
    });

    const rootComment = await tx.interaction.create({
      data: {
        platform: "instagram",
        accountId: createdAccount.id,
        contentId: content.id,
        externalId: `root-${tag}`,
        authorUsername: `Alice_Builder_${tag}`,
        text: `Can you share the N8N Workflow? ${tag}`,
        interactionType: "comment",
        publishedAt: new Date("2026-12-20T10:00:00.000Z"),
      },
    });

    await tx.interaction.create({
      data: {
        platform: "instagram",
        accountId: createdAccount.id,
        contentId: content.id,
        parentInteractionId: rootComment.id,
        externalId: `reply-${tag}`,
        authorUsername: createdAccount.username,
        text: `Sure thing! ${tag}`,
        interactionType: "reply",
        publishedAt: new Date("2026-12-20T10:05:00.000Z"),
      },
    });

    return createdAccount;
  });

  try {
    // 1. Token decryption compatibility across Postgres storage
    const fetched = await db.account.findUniqueOrThrow({ where: { id: account.id } });
    assert.ok(fetched.accessTokenRef);
    assert.equal(decryptToken(fetched.accessTokenRef), rawToken);

    // 2. UTC timestamp precision & plannedTimezone preservation
    const master = await db.masterContent.findFirstOrThrow({
      where: { accountId: account.id },
    });
    assert.equal(master.plannedFor?.toISOString(), plannedInstant.toISOString());
    assert.equal(master.plannedTimezone, "Asia/Kolkata");

    // 3. Case-insensitive search behavior on PostgreSQL
    const commentMatches = await db.interaction.findMany({
      where: {
        accountId: account.id,
        text: { contains: "n8n workflow", mode: "insensitive" },
      },
    });
    assert.equal(commentMatches.length, 1);

    // 4. Self-referencing reply FK relation
    const replies = await db.interaction.findMany({
      where: { accountId: account.id, parentInteractionId: { not: null } },
      include: { parent: true },
    });
    assert.equal(replies.length, 1);
    assert.ok(replies[0].parent?.externalId.startsWith("root-"));
  } finally {
    // 5. FK cascade deletes child content, masterContent, and interactions
    await db.account.delete({ where: { id: account.id } });
  }

  const remaining = await db.content.count({ where: { accountId: account.id } });
  assert.equal(remaining, 0);
});
