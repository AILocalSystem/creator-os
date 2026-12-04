import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { db } from "@/lib/db";
import { resolveDatabaseUrl } from "@/lib/env";
import { saveRecommendationAsDraft } from "./actions";

function assertIsolatedTestDb() {
  const resolvedDb = resolveDatabaseUrl();
  if (path.basename(resolvedDb.replace(/^file:/, "")).toLowerCase() === "dev.db") {
    throw new Error(`Refusing to run test against dev.db (${resolvedDb}). Run tests via npm test.`);
  }
}

test("saveRecommendationAsDraft persists a MasterContent row with status idea", async () => {
  assertIsolatedTestDb();

  const result = await saveRecommendationAsDraft({
    topic: "  n8n webhook retries without duplicates  ",
    suggestedHook: "Stop losing leads when a webhook times out.",
    suggestedAngle: "Walk through idempotency keys and dead-letter queues.",
    underlyingProblem: "Beginners retry failed webhooks blindly and create duplicate CRM entries.",
    whyAudienceWantsIt: "Multiple commenters asked how to handle API timeouts safely.",
    evidenceBasis: "4 comments across 2 reels asked about duplicate webhook runs.",
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;

  try {
    const saved = await db.masterContent.findUnique({ where: { id: result.id } });
    assert.ok(saved, "MasterContent draft should exist in test DB");
    assert.equal(saved!.title, "n8n webhook retries without duplicates");
    assert.equal(saved!.topic, "n8n webhook retries without duplicates");
    assert.equal(saved!.hook, "Stop losing leads when a webhook times out.");
    assert.equal(saved!.status, "idea");
    assert.ok(saved!.coreIdea?.includes("Angle: Walk through idempotency keys and dead-letter queues."));
    assert.ok(saved!.coreIdea?.includes("Evidence basis: 4 comments across 2 reels asked about duplicate webhook runs."));
  } finally {
    await db.masterContent.delete({ where: { id: result.id } }).catch(() => {});
  }
});

test("saveRecommendationAsDraft rejects empty topic without throwing", async () => {
  assertIsolatedTestDb();

  const result = await saveRecommendationAsDraft({
    topic: "   ",
    suggestedHook: "Unused hook",
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.error.length > 0);
  }
});
