import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { encryptToken } from "@/lib/social/token-crypto";
import type { NormalizedContent, NormalizedAccount, NormalizedComment } from "@/lib/social/provider";
import { syncInstagramContent } from "./sync-content";

// Implements only what syncInstagramContent needs — no real Meta API call.
class FakeProvider {
  constructor(private content: NormalizedContent[]) {}
  async getAccount(): Promise<NormalizedAccount> {
    throw new Error("not used by this test");
  }
  async getContent(): Promise<NormalizedContent[]> {
    return this.content;
  }
  async getComments(): Promise<NormalizedComment[]> {
    return [];
  }
}

async function createAccount() {
  const tag = randomUUID().slice(0, 8);
  return db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `test-ig-${tag}`,
      username: `test_${tag}`,
      accessTokenRef: encryptToken("fake-token"),
      status: "connected",
    },
  });
}

test("syncs new content and is idempotent on re-sync (no duplicates)", async () => {
  const account = await createAccount();
  try {
    const items: NormalizedContent[] = [
      { platformContentId: "media-1", contentType: "reel", caption: "First post" },
      { platformContentId: "media-2", contentType: "post", caption: "Second post" },
    ];
    const first = await syncInstagramContent(account.id, new FakeProvider(items) as never);
    assert.equal(first.synced, 2);

    const rows1 = await db.content.findMany({ where: { accountId: account.id } });
    assert.equal(rows1.length, 2);

    // Re-sync with the same external IDs — must update in place, not duplicate.
    const second = await syncInstagramContent(account.id, new FakeProvider(items) as never);
    assert.equal(second.synced, 2);
    const rows2 = await db.content.findMany({ where: { accountId: account.id } });
    assert.equal(rows2.length, 2, "re-syncing the same content must not create duplicates");
  } finally {
    await db.content.deleteMany({ where: { accountId: account.id } });
    await db.account.delete({ where: { id: account.id } });
  }
});

test("re-sync updates caption and mediaProductType without creating a second row or clearing masterContentId", async () => {
  const account = await createAccount();
  try {
    const master = await db.masterContent.create({
      data: { accountId: account.id, title: "Linked Studio Draft", status: "published" },
    });
    await syncInstagramContent(
      account.id,
      new FakeProvider([{ platformContentId: "media-1", contentType: "reel", mediaProductType: "REELS", caption: "v1" }]) as never
    );
    await db.content.update({
      where: {
        platform_accountId_platformContentId: {
          platform: "instagram",
          accountId: account.id,
          platformContentId: "media-1",
        },
      },
      data: { masterContentId: master.id },
    });

    await syncInstagramContent(
      account.id,
      new FakeProvider([{ platformContentId: "media-1", contentType: "reel", mediaProductType: "REELS", caption: "v2" }]) as never
    );

    const rows = await db.content.findMany({ where: { accountId: account.id } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].caption, "v2");
    assert.equal(rows[0].mediaProductType, "REELS");
    assert.equal(rows[0].masterContentId, master.id);
  } finally {
    await db.content.deleteMany({ where: { accountId: account.id } });
    await db.masterContent.deleteMany({ where: { accountId: account.id } });
    await db.account.delete({ where: { id: account.id } });
  }
});

test("throws a clear error when the account has no stored token", async () => {
  const tag = randomUUID().slice(0, 8);
  const account = await db.account.create({
    data: { platform: "instagram", platformAccountId: `test-ig-${tag}`, username: `test_${tag}`, status: "disconnected" },
  });
  try {
    await assert.rejects(() => syncInstagramContent(account.id, new FakeProvider([]) as never), /no stored access token/);
  } finally {
    await db.account.delete({ where: { id: account.id } });
  }
});
