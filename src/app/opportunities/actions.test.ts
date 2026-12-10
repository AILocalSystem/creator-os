import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { resolveDatabaseUrl } from "@/lib/env";
import { createFixture } from "@/test-utils/fixture";
import { saveRecommendationAsDraft } from "./actions";

function assertIsolatedTestDb() {
  const resolvedDb = resolveDatabaseUrl();
  if (path.basename(resolvedDb.replace(/^file:/, "")).toLowerCase() === "dev.db") {
    throw new Error(`Refusing to run test against dev.db (${resolvedDb}). Run tests via npm test.`);
  }
}

test("saveRecommendationAsDraft persists MasterContent with sourceContextJson, sourceKind recommendation, and backwards-compatible coreIdea", async () => {
  assertIsolatedTestDb();
  const fixture = await createFixture();

  const result = await saveRecommendationAsDraft({
    accountId: fixture.account.id,
    topic: "  n8n webhook retries without duplicates  ",
    suggestedHook: "Stop losing leads when a webhook times out.",
    suggestedAngle: "Walk through idempotency keys and dead-letter queues.",
    underlyingProblem: "Beginners retry failed webhooks blindly and create duplicate CRM entries.",
    whyAudienceWantsIt: "Multiple commenters asked how to handle API timeouts safely.",
    evidenceBasis: "4 comments across 2 reels asked about duplicate webhook runs.",
    demandStrength: 78,
    businessRelevance: 42,
    sourceDemandKeys: ["text:webhook"],
    evidence: [
      {
        demandLabel: "Webhook retries",
        supportingCommentCount: 4,
        uniqueAudienceCount: 4,
        representativeComments: [
          {
            interactionId: "i-1",
            authorUsername: "builder_ram",
            text: "How do I prevent duplicate CRM entries on webhook timeout?",
          },
        ],
      },
    ],
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;

  try {
    const saved = await db.masterContent.findUnique({ where: { id: result.id } });
    assert.ok(saved, "MasterContent draft should exist in test DB");
    assert.equal(saved!.accountId, fixture.account.id);
    assert.equal(saved!.title, "n8n webhook retries without duplicates");
    assert.equal(saved!.topic, "n8n webhook retries without duplicates");
    assert.equal(saved!.hook, "Stop losing leads when a webhook times out.");
    assert.equal(saved!.status, "idea");
    assert.equal(saved!.sourceKind, "recommendation");
    assert.equal(saved!.reviewStatus, "not_started");
    assert.ok(saved!.coreIdea?.includes("Angle: Walk through idempotency keys and dead-letter queues."));
    assert.ok(saved!.coreIdea?.includes("Evidence basis: 4 comments across 2 reels asked about duplicate webhook runs."));
    assert.ok(saved!.sourceContextJson, "sourceContextJson snapshot must be persisted");

    const parsedContext = JSON.parse(saved!.sourceContextJson!);
    assert.equal(parsedContext.demandStrength, 78);
    assert.equal(parsedContext.businessRelevance, 42);
    assert.deepEqual(parsedContext.sourceDemandKeys, ["text:webhook"]);
    assert.equal(parsedContext.evidence[0].representativeComments[0].authorUsername, "builder_ram");
  } finally {
    await db.masterContent.delete({ where: { id: result.id } }).catch(() => {});
    await fixture.cleanup();
  }
});

test("saveRecommendationAsDraft rejects empty topic or out-of-scope account without throwing", async () => {
  assertIsolatedTestDb();
  const realFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `mock-${tag}`,
      status: "connected",
    },
  });

  try {
    const emptyTopic = await saveRecommendationAsDraft({
      accountId: realFixture.account.id,
      topic: "   ",
      suggestedHook: "Unused hook",
    });

    assert.equal(emptyTopic.ok, false);
    if (!emptyTopic.ok) {
      assert.ok(emptyTopic.error.length > 0);
    }

    const wrongScope = await saveRecommendationAsDraft({
      accountId: demoAccount.id,
      topic: "Demo account should be rejected in real mode",
    });
    assert.equal(wrongScope.ok, false);
    if (!wrongScope.ok) {
      assert.ok(wrongScope.error.includes("workspace scope"));
    }
  } finally {
    await db.account.delete({ where: { id: demoAccount.id } }).catch(() => {});
    await realFixture.cleanup();
  }
});
