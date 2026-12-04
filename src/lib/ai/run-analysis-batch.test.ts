import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { db } from "@/lib/db";
import { resolveDatabaseUrl } from "@/lib/env";
import { createFixture } from "@/test-utils/fixture";
import { ScriptedProvider } from "@/test-utils/scripted-provider";
import { QuotaExceededError, type AIProvider, type AnalyzeCommentInput } from "@/lib/ai/provider";
import { buildEvaluationReport } from "@/lib/ai/evaluation-report";
import { getAccountAnalysisCounts, runAnalysisBatch } from "./run-analysis-batch";
import {
  executeAnalysisChunk,
  startInAppAnalysisRun,
} from "./in-app-analysis";

const TOPIC_OUTPUT = {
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

const LEAD_OUTPUT = {
  primaryCategory: "SERVICE_REQUEST",
  topic: "Client Automation",
  sentiment: "positive",
  contentSignal: false,
  businessSignal: true,
  communitySignal: false,
  leadIntent: "SERVICE",
  leadStage: "high_intent",
  requiresReply: true,
  requiresHumanReview: false,
  confidence: 0.95,
  extractedRequest: "Build WhatsApp AI agent for clinic",
};

class QuotaAfterNProvider implements AIProvider {
  public calls: AnalyzeCommentInput[] = [];
  constructor(private readonly responses: Array<unknown | Error>) {}

  async analyzeComment(input: AnalyzeCommentInput): Promise<unknown> {
    this.calls.push(input);
    const next = this.responses.shift();
    if (!next) {
      throw new QuotaExceededError("Gemini 429 quota exceeded");
    }
    if (next instanceof Error) {
      throw next;
    }
    return next;
  }
}

test("test database protection: tests run against isolated test.db, never dev.db", () => {
  const resolved = resolveDatabaseUrl();
  assert.notEqual(
    path.basename(resolved.replace(/^file:/, "")).toLowerCase(),
    "dev.db"
  );
});

test("incremental batch analysis excludes creator-authored comments, skips already-analyzed, and isolates accounts", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();

  const creatorComment = await fixtureA.createInteraction("Sent you the link!", {
    authorUsername: fixtureA.account.username,
    authorExternalId: "different-from-id",
  });
  const alreadyAnalyzed = await fixtureA.createInteraction("Already done comment", {
    authorUsername: "audience_1",
  });
  await db.commentAnalysis.create({
    data: {
      interactionId: alreadyAnalyzed.id,
      primaryCategory: "POSITIVE_FEEDBACK",
      topic: "Feedback",
      sentiment: "positive",
      confidence: 0.9,
      inputHash: "pre-existing-hash",
    },
  });
  const freshA1 = await fixtureA.createInteraction("Can you build this for my clinic?", {
    authorUsername: "clinic_founder",
  });
  const freshA2 = await fixtureA.createInteraction("Please make a WhatsApp tutorial");
  const freshB = await fixtureB.createInteraction("Account B comment must stay untouched", {
    authorUsername: "other_user",
  });

  try {
    const counts = await getAccountAnalysisCounts(fixtureA.account.id);
    assert.ok(counts);
    assert.equal(counts!.creatorExcludedUnanalyzedCount, 1);
    assert.equal(counts!.analyzedCount, 1);
    assert.equal(counts!.unanalyzedEligibleCount, 2);

    const provider = new ScriptedProvider([LEAD_OUTPUT, TOPIC_OUTPUT]);
    const start = await startInAppAnalysisRun({ accountId: fixtureA.account.id, batchSize: 5 }, { provider });
    assert.equal(start.ok, true);
    if (!start.ok) return;

    const chunk = await executeAnalysisChunk(
      {
        accountId: fixtureA.account.id,
        syncRunId: start.syncRunId,
        chunkLimit: 5,
        isFinalChunk: true,
        totalAnalyzedSoFar: 0,
        totalFailedSoFar: 0,
      },
      { provider }
    );

    assert.equal(chunk.ok, true);
    if (!chunk.ok) return;

    assert.equal(chunk.analyzed, 2);
    assert.equal(chunk.remainingUnanalyzed, 0);
    assert.equal(chunk.leadsCreated, 1);
    assert.equal(provider.calls.length, 2);

    // Creator comment, already-analyzed comment, and Account B comment remain untouched
    assert.equal(await db.commentAnalysis.findUnique({ where: { interactionId: creatorComment.id } }), null);
    assert.equal(await db.commentAnalysis.findUnique({ where: { interactionId: freshB.id } }), null);
    assert.ok(await db.commentAnalysis.findUnique({ where: { interactionId: freshA1.id } }));
    assert.ok(await db.commentAnalysis.findUnique({ where: { interactionId: freshA2.id } }));

    // SyncRun audit record recorded cleanly
    const syncRun = await db.syncRun.findUnique({ where: { id: start.syncRunId } });
    assert.ok(syncRun);
    assert.equal(syncRun!.syncType, "analysis");
    assert.equal(syncRun!.status, "success");
    assert.equal(syncRun!.objectsFetched, 2);
    assert.ok(syncRun!.finishedAt);
  } finally {
    await db.syncRun.deleteMany({ where: { accountId: { in: [fixtureA.account.id, fixtureB.account.id] } } });
    await db.lead.deleteMany({ where: { interactionId: { in: [freshA1.id, freshA2.id] } } });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("partial completion, Gemini quota exhaustion, SyncRun partial audit, and resume behavior", async () => {
  const fixture = await createFixture();
  const c1 = await fixture.createInteraction("First new comment", { authorUsername: "user1" });
  const c2 = await fixture.createInteraction("Second new comment", { authorUsername: "user2" });
  const c3 = await fixture.createInteraction("Third new comment", { authorUsername: "user3" });

  try {
    // First run succeeds on 1st comment, then hits 429 QuotaExceededError on 2nd
    const quotaProvider = new QuotaAfterNProvider([TOPIC_OUTPUT]);
    const start1 = await startInAppAnalysisRun({ accountId: fixture.account.id, batchSize: 5 }, { provider: quotaProvider });
    assert.equal(start1.ok, true);
    if (!start1.ok) return;

    const run1 = await executeAnalysisChunk(
      {
        accountId: fixture.account.id,
        syncRunId: start1.syncRunId,
        chunkLimit: 5,
        isFinalChunk: true,
        totalAnalyzedSoFar: 0,
        totalFailedSoFar: 0,
      },
      { provider: quotaProvider }
    );

    assert.equal(run1.ok, true);
    if (!run1.ok) return;

    assert.equal(run1.analyzed, 1);
    assert.equal(run1.quotaExhausted, true);
    assert.equal(run1.remainingUnanalyzed, 2);

    const partialRunRecord = await db.syncRun.findUnique({ where: { id: start1.syncRunId } });
    assert.ok(partialRunRecord);
    assert.equal(partialRunRecord!.status, "partial");
    assert.equal(partialRunRecord!.objectsFetched, 1);
    assert.match(partialRunRecord!.errorMessage ?? "", /quota/i);

    // Resume later: only the 2 remaining unanalyzed comments are processed
    const resumeProvider = new ScriptedProvider([TOPIC_OUTPUT, LEAD_OUTPUT]);
    const start2 = await startInAppAnalysisRun({ accountId: fixture.account.id, batchSize: 5 }, { provider: resumeProvider });
    assert.equal(start2.ok, true);
    if (!start2.ok) return;
    assert.equal(start2.summary.unanalyzedEligibleCount, 2);

    const run2 = await executeAnalysisChunk(
      {
        accountId: fixture.account.id,
        syncRunId: start2.syncRunId,
        chunkLimit: 5,
        isFinalChunk: true,
        totalAnalyzedSoFar: 0,
        totalFailedSoFar: 0,
      },
      { provider: resumeProvider }
    );

    assert.equal(run2.ok, true);
    if (!run2.ok) return;
    assert.equal(run2.analyzed, 2);
    assert.equal(run2.quotaExhausted, false);
    assert.equal(run2.remainingUnanalyzed, 0);
    assert.equal(resumeProvider.calls.length, 2);

    const allAnalyses = await db.commentAnalysis.findMany({
      where: { interactionId: { in: [c1.id, c2.id, c3.id] } },
    });
    assert.equal(allAnalyses.length, 3);
  } finally {
    await db.syncRun.deleteMany({ where: { accountId: fixture.account.id } });
    await db.lead.deleteMany({ where: { interactionId: { in: [c1.id, c2.id, c3.id] } } });
    await fixture.cleanup();
  }
});

test("error sanitization strips API keys and tokens from failed item errors, and rejects demo accounts", async () => {
  const fixture = await createFixture();
  const badComment = await fixture.createInteraction("Triggers secret-bearing error", {
    authorUsername: "viewer_err",
  });
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${fixture.tag}`,
      username: `mock_user_${fixture.tag}`,
      status: "connected",
    },
  });

  try {
    const demoReject = await startInAppAnalysisRun({ accountId: demoAccount.id, batchSize: 5 });
    assert.equal(demoReject.ok, false);

    const leakProvider = new QuotaAfterNProvider([
      new Error("Request failed https://generativelanguage.googleapis.com?key=AIzaSySecret1234567890&access_token=tok_abc"),
      new Error("Retry failed with sk-ant-secretkey1234567890"),
    ]);

    const start = await startInAppAnalysisRun({ accountId: fixture.account.id, batchSize: 5 }, { provider: leakProvider });
    assert.equal(start.ok, true);
    if (!start.ok) return;

    const chunk = await executeAnalysisChunk(
      {
        accountId: fixture.account.id,
        syncRunId: start.syncRunId,
        chunkLimit: 5,
        isFinalChunk: true,
        totalAnalyzedSoFar: 0,
        totalFailedSoFar: 0,
      },
      { provider: leakProvider }
    );

    assert.equal(chunk.ok, true);
    if (!chunk.ok) return;
    assert.equal(chunk.failed, 1);
    assert.equal(chunk.failedItems.length, 1);
    assert.equal(chunk.failedItems[0].error.includes("AIzaSySecret1234567890"), false);
    assert.equal(chunk.failedItems[0].error.includes("sk-ant-secretkey1234567890"), false);
    assert.equal(chunk.failedItems[0].error.includes("tok_abc"), false);
  } finally {
    await db.systemLog.deleteMany({
      where: { category: "ai", metadata: { contains: badComment.id } },
    });
    await db.syncRun.deleteMany({ where: { accountId: fixture.account.id } });
    await db.account.delete({ where: { id: demoAccount.id } });
    await fixture.cleanup();
  }
});

test("CLI-compatible runAnalysisBatch skips unchanged comments and produces EvaluationReport records", async () => {
  const fixture = await createFixture();
  const c1 = await fixture.createInteraction("Same text twice", { authorUsername: "audience_cli" });
  const creator = await fixture.createInteraction("Creator reply", {
    authorUsername: fixture.account.username,
  });

  try {
    const provider1 = new ScriptedProvider([TOPIC_OUTPUT]);
    const first = await runAnalysisBatch({
      provider: provider1,
      accountId: fixture.account.id,
      onlyUnanalyzed: false,
      excludeCreatorAuthoredInQuery: false,
      order: "asc",
      finalizeAggregations: true,
    });

    assert.equal(first.analyzed, 1);
    assert.equal(first.skippedCreatorAuthored, 1);
    assert.equal(first.skippedUnchanged, 0);

    const report1 = buildEvaluationReport(first.records);
    assert.equal(report1.overall.successful, 1);

    // Second CLI run re-checks all interactions and skips unchanged via inputHash
    const provider2 = new ScriptedProvider([]);
    const second = await runAnalysisBatch({
      provider: provider2,
      accountId: fixture.account.id,
      onlyUnanalyzed: false,
      excludeCreatorAuthoredInQuery: false,
      order: "asc",
      finalizeAggregations: true,
    });

    assert.equal(second.analyzed, 0);
    assert.equal(second.skippedUnchanged, 1);
    assert.equal(second.skippedCreatorAuthored, 1);
    assert.equal(provider2.calls.length, 0);

    const report2 = buildEvaluationReport(second.records);
    assert.equal(report2.overall.skippedUnchanged, 1);
    assert.ok(c1.id && creator.id);
  } finally {
    await fixture.cleanup();
  }
});
