import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { upsertLeadFromAnalysis } from "./upsert-lead";
import type { CommentAnalysisOutput } from "@/lib/ai/schema";

function output(overrides: Partial<CommentAnalysisOutput>): CommentAnalysisOutput {
  return {
    primaryCategory: "OTHER",
    secondaryCategories: [],
    topic: "test",
    subtopic: null,
    sentiment: "neutral",
    intent: null,
    contentSignal: false,
    businessSignal: false,
    communitySignal: false,
    leadIntent: null,
    leadStage: null,
    requiresReply: false,
    requiresHumanReview: false,
    confidence: 0.9,
    extractedQuestion: null,
    extractedRequest: null,
    entities: [],
    reasoningSummary: null,
    ...overrides,
  };
}

test("spam / non-business comments never create a lead (spam exclusion)", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Check my profile for crypto signals");
    const lead = await upsertLeadFromAnalysis(interaction.id, output({ primaryCategory: "SPAM", businessSignal: false }));
    assert.equal(lead, null);
  } finally {
    await fixture.cleanup();
  }
});

test("service intent creates a lead attributed to the source content", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Can you build this for my real estate business?");
    const lead = await upsertLeadFromAnalysis(
      interaction.id,
      output({ businessSignal: true, leadIntent: "SERVICE", leadStage: "high_intent", primaryCategory: "SERVICE_REQUEST" })
    );
    assert.ok(lead);
    assert.equal(lead!.contentId, fixture.content.id);
    assert.equal(lead!.intent, "SERVICE");
    assert.ok(lead!.score > 0);
    assert.ok(JSON.parse(lead!.scoreFactors ?? "[]").length > 0);
  } finally {
    await fixture.cleanup();
  }
});

for (const intent of ["TEACHING", "WEBINAR", "RESOURCE", "COLLABORATION"] as const) {
  test(`${intent} intent is routed onto the lead correctly`, async () => {
    const fixture = await createFixture();
    try {
      const interaction = await fixture.createInteraction(`comment expressing ${intent} intent`);
      const lead = await upsertLeadFromAnalysis(interaction.id, output({ businessSignal: true, leadIntent: intent }));
      assert.equal(lead?.intent, intent);
    } finally {
      await fixture.cleanup();
    }
  });
}

test("re-analysis of the same interaction updates the lead instead of duplicating it", async () => {
  const fixture = await createFixture();
  try {
    const interaction = await fixture.createInteraction("Can you build this for my company?");
    await upsertLeadFromAnalysis(interaction.id, output({ businessSignal: true, leadIntent: "SERVICE", leadStage: "discovery" }));
    await upsertLeadFromAnalysis(interaction.id, output({ businessSignal: true, leadIntent: "SERVICE", leadStage: "high_intent" }));

    const leads = await db.lead.findMany({ where: { interactionId: interaction.id } });
    assert.equal(leads.length, 1);
    assert.equal(leads[0].stage, "high_intent");
  } finally {
    await fixture.cleanup();
  }
});
