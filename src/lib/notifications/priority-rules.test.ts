import { test } from "node:test";
import assert from "node:assert/strict";
import { decideNotification, decideOpportunityNotification } from "./priority-rules";
import type { CommentAnalysisOutput } from "@/lib/ai/schema";

function fixtureOutput(overrides: Partial<CommentAnalysisOutput>): CommentAnalysisOutput {
  return {
    primaryCategory: "OTHER",
    secondaryCategories: [],
    topic: "test topic",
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

test("service request below high-intent threshold → service_lead", () => {
  const decision = decideNotification({
    output: fixtureOutput({ businessSignal: true, leadIntent: "SERVICE", leadStage: "discovery" }),
    leadScore: 40,
  });
  assert.equal(decision?.type, "service_lead");
});

test("service request at/above high-intent threshold → high_intent_lead", () => {
  const decision = decideNotification({
    output: fixtureOutput({ businessSignal: true, leadIntent: "SERVICE", leadStage: "high_intent" }),
    leadScore: 85,
  });
  assert.equal(decision?.type, "high_intent_lead");
});

test("teaching inquiry", () => {
  const decision = decideNotification({ output: fixtureOutput({ businessSignal: true, leadIntent: "TEACHING" }) });
  assert.equal(decision?.type, "teaching_inquiry");
});

test("webinar inquiry", () => {
  const decision = decideNotification({ output: fixtureOutput({ businessSignal: true, leadIntent: "WEBINAR" }) });
  assert.equal(decision?.type, "webinar_inquiry");
});

test("collaboration request", () => {
  const decision = decideNotification({ output: fixtureOutput({ businessSignal: true, leadIntent: "COLLABORATION" }) });
  assert.equal(decision?.type, "collaboration");
});

test("resource request alone does not page the creator", () => {
  const decision = decideNotification({ output: fixtureOutput({ businessSignal: true, leadIntent: "RESOURCE" }) });
  assert.equal(decision, null);
});

test("spam produces no notification", () => {
  const decision = decideNotification({ output: fixtureOutput({ primaryCategory: "SPAM" }) });
  assert.equal(decision, null);
});

test("ordinary positive feedback produces no notification", () => {
  const decision = decideNotification({ output: fixtureOutput({ primaryCategory: "POSITIVE_FEEDBACK", sentiment: "positive" }) });
  assert.equal(decision, null);
});

test("strong content opportunity crosses the threshold", () => {
  assert.equal(decideOpportunityNotification({ totalScore: 85, topic: "WhatsApp AI Agents" })?.type, "strong_content_opportunity");
  assert.equal(decideOpportunityNotification({ totalScore: 40, topic: "WhatsApp AI Agents" }), null);
});
