import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { getActionCenterData } from "@/lib/action-center/get-action-center-data";
import {
  hasActiveRealAccount,
  isDemoAccount,
  isRealAccount,
  resolveDataMode,
  type AccountModeRecord,
} from "./account-mode";

test("isDemoAccount identifies mock accounts by platformAccountId prefix, not hardcoded usernames", () => {
  const demoWithArbitraryName: AccountModeRecord = {
    id: "acc-demo",
    platform: "instagram",
    platformAccountId: "mock-instagram-account",
    username: "completely_different_name",
    status: "connected",
  };
  const realMatchingOldMockName: AccountModeRecord = {
    id: "acc-real",
    platform: "instagram",
    platformAccountId: "20000000000000001",
    username: "the.ai.creator",
    status: "connected",
    accessTokenRef: "enc:abc",
    scopes: "instagram_business_basic",
  };

  assert.equal(isDemoAccount(demoWithArbitraryName), true);
  assert.equal(isRealAccount(demoWithArbitraryName), false);
  assert.equal(isDemoAccount(realMatchingOldMockName), false);
  assert.equal(isRealAccount(realMatchingOldMockName), true);
});

test("resolveDataMode defaults to real when any non-disconnected real account exists", () => {
  const demo: AccountModeRecord = {
    id: "demo-1",
    platform: "instagram",
    platformAccountId: "mock-instagram-account",
    username: "demo.creator",
    status: "connected",
  };
  const expiredReal: AccountModeRecord = {
    id: "real-1",
    platform: "instagram",
    platformAccountId: "20000000000000001",
    username: "real.creator",
    status: "expired",
    accessTokenRef: "enc:token",
  };

  assert.equal(hasActiveRealAccount([demo, expiredReal]), true);

  const scope = resolveDataMode([demo, expiredReal]);
  assert.equal(scope.mode, "real");
  assert.equal(scope.defaultMode, "real");
  assert.deepEqual(scope.scopedAccountIds, ["real-1"]);

  // Explicit Demo Mode switch isolates only demo accounts.
  const demoScope = resolveDataMode([demo, expiredReal], "demo");
  assert.equal(demoScope.mode, "demo");
  assert.deepEqual(demoScope.scopedAccountIds, ["demo-1"]);
});

test("resolveDataMode falls back to demo when no active real account exists", () => {
  const demo: AccountModeRecord = {
    id: "demo-1",
    platform: "instagram",
    platformAccountId: "mock-instagram-account",
    username: "demo.creator",
    status: "connected",
  };
  const disconnectedReal: AccountModeRecord = {
    id: "real-1",
    platform: "instagram",
    platformAccountId: "20000000000000001",
    username: "real.creator",
    status: "disconnected",
  };

  const scopeOnlyDemo = resolveDataMode([demo]);
  assert.equal(scopeOnlyDemo.mode, "demo");
  assert.deepEqual(scopeOnlyDemo.scopedAccountIds, ["demo-1"]);

  const scopeDisconnectedReal = resolveDataMode([demo, disconnectedReal]);
  assert.equal(scopeDisconnectedReal.mode, "demo");
  assert.deepEqual(scopeDisconnectedReal.scopedAccountIds, ["demo-1"]);
});

test("getActionCenterData with accountIds excludes seeded demo leads and attention items", async () => {
  const realFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `demo_${tag}`,
      status: "connected",
    },
  });
  const demoContent = await db.content.create({
    data: {
      accountId: demoAccount.id,
      platform: "instagram",
      platformContentId: `mock-post-${tag}`,
      contentType: "reel",
      caption: "Demo reel",
    },
  });
  const demoInteraction = await db.interaction.create({
    data: {
      accountId: demoAccount.id,
      contentId: demoContent.id,
      platform: "instagram",
      externalId: `mock-comment-${tag}`,
      text: "Demo-only buying intent comment",
      interactionType: "comment",
      authorUsername: `demo_buyer_${tag}`,
      publishedAt: new Date(),
    },
  });
  const demoLead = await db.lead.create({
    data: {
      interactionId: demoInteraction.id,
      contentId: demoContent.id,
      platform: "instagram",
      intent: "SERVICE",
      stage: "high_intent",
      score: 95,
      scoreFactors: JSON.stringify(["Demo factor"]),
    },
  });

  const realInteraction = await realFixture.createInteraction("Real-account service request");
  const realLead = await db.lead.create({
    data: {
      interactionId: realInteraction.id,
      contentId: realFixture.content.id,
      platform: "instagram",
      intent: "SERVICE",
      stage: "high_intent",
      score: 88,
      scoreFactors: JSON.stringify(["Real factor"]),
    },
  });

  try {
    const realData = await getActionCenterData({ accountIds: [realFixture.account.id] });
    assert.ok(realData.business.some((b) => b.id === realLead.id));
    assert.equal(
      realData.business.some((b) => b.id === demoLead.id),
      false,
      "demo lead must never appear in real-scoped Action Center data"
    );

    const demoData = await getActionCenterData({ accountIds: [demoAccount.id] });
    assert.ok(demoData.business.some((b) => b.id === demoLead.id));
    assert.equal(demoData.business.some((b) => b.id === realLead.id), false);
  } finally {
    await db.lead.deleteMany({ where: { id: { in: [demoLead.id, realLead.id] } } });
    await db.interaction.delete({ where: { id: demoInteraction.id } });
    await db.content.delete({ where: { id: demoContent.id } });
    await db.account.delete({ where: { id: demoAccount.id } });
    await realFixture.cleanup();
  }
});
