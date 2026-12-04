import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { encryptToken } from "@/lib/social/token-crypto";
import {
  PlatformApiError,
  PlatformAuthError,
  PlatformRateLimitError,
  type NormalizedAccount,
  type NormalizedComment,
  type NormalizedContent,
} from "@/lib/social/provider";
import { createFixture } from "@/test-utils/fixture";
import { executeInstagramSync } from "./actions";

class FakeInstagramProvider {
  contentCalls = 0;
  commentCalls = 0;

  constructor(
    private handlers: {
      onGetContent?: () => Promise<NormalizedContent[]> | NormalizedContent[];
      onGetComments?: (platformContentId: string) => Promise<NormalizedComment[]> | NormalizedComment[];
    } = {}
  ) {}

  async getAccount(): Promise<NormalizedAccount> {
    throw new Error("not used by sync operations tests");
  }

  async getContent(): Promise<NormalizedContent[]> {
    this.contentCalls += 1;
    if (this.handlers.onGetContent) return this.handlers.onGetContent();
    return [];
  }

  async getComments(_accessToken: string, platformContentId: string): Promise<NormalizedComment[]> {
    this.commentCalls += 1;
    if (this.handlers.onGetComments) return this.handlers.onGetComments(platformContentId);
    return [];
  }
}

async function cleanupFixtureWithSyncData(fixture: Awaited<ReturnType<typeof createFixture>>) {
  const accountId = fixture.account.id;
  const extraMembers = await db.audienceMember.findMany({
    where: {
      platform: "instagram",
      id: { not: fixture.audienceMember.id },
      interactions: { some: { accountId } },
    },
    select: { id: true },
  });
  await db.interaction.deleteMany({ where: { accountId } });
  if (extraMembers.length > 0) {
    await db.audienceMember.deleteMany({
      where: { id: { in: extraMembers.map((m) => m.id) } },
    });
  }
  await db.content.deleteMany({
    where: { accountId, id: { not: fixture.content.id } },
  });
  await db.syncRun.deleteMany({ where: { accountId } });
  await fixture.cleanup();
}

test("pre-flight expired token sets Account.status = expired, records failed SyncRun, and skips API calls", async () => {
  const fixture = await createFixture();
  try {
    const now = new Date("2026-12-04T07:45:00.000Z");
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("expired-fake-token"),
        tokenExpiresAt: new Date("2026-11-19T09:18:19.151Z"),
      },
    });

    const provider = new FakeInstagramProvider({
      onGetContent: () => [{ platformContentId: "should-not-fetch", contentType: "reel" }],
    });

    const outcome = await executeInstagramSync(fixture.account.id, {
      provider: provider as never,
      now,
    });

    assert.equal(outcome.status, "auth_failed");
    if (outcome.status === "auth_failed") {
      assert.equal(outcome.reason, "expired");
    }
    assert.equal(provider.contentCalls, 0);
    assert.equal(provider.commentCalls, 0);

    const updatedAccount = await db.account.findUniqueOrThrow({ where: { id: fixture.account.id } });
    assert.equal(updatedAccount.status, "expired");

    const runs = await db.syncRun.findMany({ where: { accountId: fixture.account.id } });
    assert.equal(runs.length, 1);
    assert.equal(runs[0].syncType, "manual");
    assert.equal(runs[0].status, "error");
    assert.ok(runs[0].finishedAt, "failed pre-flight SyncRun must record finishedAt");
    assert.match(runs[0].errorMessage ?? "", /expired/i);
  } finally {
    await cleanupFixtureWithSyncData(fixture);
  }
});

test("pre-flight missing token records failed SyncRun and skips API calls", async () => {
  const fixture = await createFixture();
  try {
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: null,
        tokenExpiresAt: null,
      },
    });

    const provider = new FakeInstagramProvider();
    const outcome = await executeInstagramSync(fixture.account.id, {
      provider: provider as never,
    });

    assert.equal(outcome.status, "auth_failed");
    if (outcome.status === "auth_failed") {
      assert.equal(outcome.reason, "missing_token");
    }
    assert.equal(provider.contentCalls, 0);
    assert.equal(provider.commentCalls, 0);

    const runs = await db.syncRun.findMany({ where: { accountId: fixture.account.id } });
    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, "error");
    assert.ok(runs[0].finishedAt);
    assert.match(runs[0].errorMessage ?? "", /access token/i);
  } finally {
    await cleanupFixtureWithSyncData(fixture);
  }
});

test("successful sync creates and finalizes a SyncRun with objectsFetched and finishedAt", async () => {
  const fixture = await createFixture();
  try {
    const now = new Date("2026-12-04T07:45:00.000Z");
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-fake-token"),
        tokenExpiresAt: new Date("2027-01-15T00:00:00.000Z"),
      },
    });

    const provider = new FakeInstagramProvider({
      onGetContent: () => [
        {
          platformContentId: `media-sync-${fixture.tag}`,
          contentType: "reel",
          caption: "Testing sync run",
        },
      ],
      onGetComments: (mediaId) =>
        mediaId === `media-sync-${fixture.tag}`
          ? [
              {
                externalId: `comment-1-${fixture.tag}`,
                authorExternalId: `author-1-${fixture.tag}`,
                authorUsername: "lead.tester",
                text: "Interested in consulting!",
                publishedAt: now,
              },
              {
                externalId: `comment-2-${fixture.tag}`,
                authorExternalId: `author-2-${fixture.tag}`,
                authorUsername: "viewer.two",
                text: "Great breakdown!",
                publishedAt: now,
              },
            ]
          : [],
    });

    const outcome = await executeInstagramSync(fixture.account.id, {
      provider: provider as never,
      now,
    });

    assert.equal(outcome.status, "success");
    if (outcome.status === "success") {
      assert.equal(outcome.contentSynced, 1);
      assert.equal(outcome.commentsSynced, 2);
      assert.equal(outcome.contentProcessed, 2); // fixture content + synced content
    }

    const runs = await db.syncRun.findMany({ where: { accountId: fixture.account.id } });
    assert.equal(runs.length, 1);
    assert.equal(runs[0].syncType, "manual");
    assert.equal(runs[0].status, "success");
    assert.equal(runs[0].objectsFetched, 3);
    assert.equal(runs[0].errorMessage, null);
    assert.ok(runs[0].finishedAt, "successful SyncRun must record finishedAt");
  } finally {
    await cleanupFixtureWithSyncData(fixture);
  }
});

test("PlatformAuthError updates Account.status = expired and records SyncRun error", async () => {
  const fixture = await createFixture();
  try {
    const now = new Date("2026-12-04T07:45:00.000Z");
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("revoked-fake-token"),
        tokenExpiresAt: new Date("2027-01-15T00:00:00.000Z"),
      },
    });

    const provider = new FakeInstagramProvider({
      onGetContent: () => {
        throw new PlatformAuthError("Instagram authorization failed or expired: Invalid OAuth access token.", {
          httpStatus: 400,
          metaErrorCode: 190,
          metaErrorType: "OAuthException",
        });
      },
    });

    const outcome = await executeInstagramSync(fixture.account.id, {
      provider: provider as never,
      now,
    });

    assert.equal(outcome.status, "auth_failed");
    if (outcome.status === "auth_failed") {
      assert.equal(outcome.reason, "api_auth_error");
    }

    const updatedAccount = await db.account.findUniqueOrThrow({ where: { id: fixture.account.id } });
    assert.equal(updatedAccount.status, "expired");

    const runs = await db.syncRun.findMany({ where: { accountId: fixture.account.id } });
    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, "error");
    assert.ok(runs[0].finishedAt);
    assert.match(runs[0].errorMessage ?? "", /Invalid OAuth access token/);
  } finally {
    await cleanupFixtureWithSyncData(fixture);
  }
});

test("PlatformRateLimitError records SyncRun error without marking account disconnected or expired", async () => {
  const fixture = await createFixture();
  try {
    const now = new Date("2026-12-04T07:45:00.000Z");
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-fake-token"),
        tokenExpiresAt: new Date("2027-01-15T00:00:00.000Z"),
      },
    });

    const provider = new FakeInstagramProvider({
      onGetContent: () => {
        throw new PlatformRateLimitError("Instagram API rate limit reached: Application request limit reached", {
          httpStatus: 429,
          metaErrorCode: 4,
        });
      },
    });

    const outcome = await executeInstagramSync(fixture.account.id, {
      provider: provider as never,
      now,
    });

    assert.equal(outcome.status, "rate_limited");

    const updatedAccount = await db.account.findUniqueOrThrow({ where: { id: fixture.account.id } });
    assert.equal(updatedAccount.status, "connected");

    const runs = await db.syncRun.findMany({ where: { accountId: fixture.account.id } });
    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, "error");
    assert.ok(runs[0].finishedAt);
    assert.match(runs[0].errorMessage ?? "", /rate limit/i);
  } finally {
    await cleanupFixtureWithSyncData(fixture);
  }
});

test("generic PlatformApiError records sanitized SyncRun error and keeps account connected", async () => {
  const fixture = await createFixture();
  try {
    const now = new Date("2026-12-04T07:45:00.000Z");
    await db.account.update({
      where: { id: fixture.account.id },
      data: {
        status: "connected",
        accessTokenRef: encryptToken("valid-fake-token"),
        tokenExpiresAt: new Date("2027-01-15T00:00:00.000Z"),
      },
    });

    const provider = new FakeInstagramProvider({
      onGetContent: () => {
        throw new PlatformApiError("Request failed at https://graph.instagram.com/v26.0/me?access_token=topsecret999");
      },
    });

    const outcome = await executeInstagramSync(fixture.account.id, {
      provider: provider as never,
      now,
    });

    assert.equal(outcome.status, "error");
    assert.equal(outcome.message.includes("topsecret999"), false);
    assert.match(outcome.message, /access_token=\[REDACTED\]/);

    const updatedAccount = await db.account.findUniqueOrThrow({ where: { id: fixture.account.id } });
    assert.equal(updatedAccount.status, "connected");

    const runs = await db.syncRun.findMany({ where: { accountId: fixture.account.id } });
    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, "error");
    assert.equal(runs[0].errorMessage?.includes("topsecret999"), false);
    assert.match(runs[0].errorMessage ?? "", /access_token=\[REDACTED\]/);
  } finally {
    await cleanupFixtureWithSyncData(fixture);
  }
});
