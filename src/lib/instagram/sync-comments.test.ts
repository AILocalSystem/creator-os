import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { encryptToken } from "@/lib/social/token-crypto";
import type { NormalizedAccount, NormalizedComment, NormalizedContent } from "@/lib/social/provider";
import { syncInstagramComments } from "./sync-comments";

class FakeProvider {
  constructor(private comments: NormalizedComment[]) {}
  async getAccount(): Promise<NormalizedAccount> {
    throw new Error("not used by this test");
  }
  async getContent(): Promise<NormalizedContent[]> {
    return [];
  }
  async getComments(): Promise<NormalizedComment[]> {
    return this.comments;
  }
}

async function createAccountWithContent() {
  const tag = randomUUID().slice(0, 8);
  const account = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `test-ig-${tag}`,
      username: `test_${tag}`,
      accessTokenRef: encryptToken("fake-token"),
      status: "connected",
    },
  });
  const content = await db.content.create({
    data: { accountId: account.id, platform: "instagram", platformContentId: `media-${tag}`, contentType: "reel" },
  });
  return { account, content };
}

async function cleanup(accountId: string) {
  await db.interaction.deleteMany({ where: { accountId } });
  await db.content.deleteMany({ where: { accountId } });
  const members = await db.audienceMember.findMany({ where: { platform: "instagram", interactions: { some: { accountId } } } });
  await db.audienceMember.deleteMany({ where: { id: { in: members.map((m) => m.id) } } });
  await db.account.delete({ where: { id: accountId } });
}

test("syncs comments, creates an AudienceMember, and is idempotent on re-sync", async () => {
  const { account } = await createAccountWithContent();
  try {
    const comments: NormalizedComment[] = [
      { externalId: "c1", authorExternalId: "u1", authorUsername: "founder.raj", text: "Can you build this for my business?", publishedAt: new Date() },
    ];
    const first = await syncInstagramComments(account.id, new FakeProvider(comments) as never);
    assert.equal(first.synced, 1);

    const rows1 = await db.interaction.findMany({ where: { accountId: account.id } });
    assert.equal(rows1.length, 1);
    assert.equal(rows1[0].text, "Can you build this for my business?");

    const member = await db.audienceMember.findUnique({ where: { platform_platformUserId: { platform: "instagram", platformUserId: "u1" } } });
    assert.ok(member, "AudienceMember should be created from the comment's author id");
    assert.equal(member!.interactionCount, 1);

    // Re-sync — must not duplicate the interaction.
    await syncInstagramComments(account.id, new FakeProvider(comments) as never);
    const rows2 = await db.interaction.findMany({ where: { accountId: account.id } });
    assert.equal(rows2.length, 1, "re-syncing the same comment must not create a duplicate");
  } finally {
    await cleanup(account.id);
  }
});

test("re-sync never overwrites the original comment text", async () => {
  const { account } = await createAccountWithContent();
  try {
    await syncInstagramComments(account.id, new FakeProvider([{ externalId: "c1", text: "original text" }]) as never);
    // Simulate the same external comment coming back with different text
    // (shouldn't happen from Instagram, but the guarantee must hold regardless).
    await syncInstagramComments(account.id, new FakeProvider([{ externalId: "c1", text: "different text" }]) as never);

    const row = await db.interaction.findFirst({ where: { accountId: account.id, externalId: "c1" } });
    assert.equal(row!.text, "original text");
  } finally {
    await cleanup(account.id);
  }
});

test("never invents author info when the source comment has none", async () => {
  const { account } = await createAccountWithContent();
  try {
    await syncInstagramComments(account.id, new FakeProvider([{ externalId: "c1", text: "anonymous-ish comment" }]) as never);
    const row = await db.interaction.findFirst({ where: { accountId: account.id, externalId: "c1" } });
    assert.equal(row!.audienceMemberId, null);
    assert.equal(row!.authorExternalId, null);
  } finally {
    await cleanup(account.id);
  }
});
