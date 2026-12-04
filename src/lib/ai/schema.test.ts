import { test } from "node:test";
import assert from "node:assert/strict";
import { CommentAnalysisOutputSchema } from "./schema";

// Representative fixtures for each spec §20 mock-data scenario — proves the
// schema accepts the shape the AI must produce for every required detection
// category (#1-6 of the Phase 4 test list), plus rejects malformed output so
// nothing bad reaches the database.

test("accepts a service-lead shaped output", () => {
  const result = CommentAnalysisOutputSchema.safeParse({
    primaryCategory: "SERVICE_REQUEST",
    topic: "AI automation for real estate",
    sentiment: "positive",
    contentSignal: false,
    businessSignal: true,
    communitySignal: false,
    leadIntent: "SERVICE",
    leadStage: "pricing",
    requiresReply: true,
    requiresHumanReview: false,
    confidence: 0.9,
    extractedRequest: "Build an AI agent for my real estate business",
  });
  assert.equal(result.success, true);
});

test("accepts a teaching-inquiry shaped output", () => {
  const result = CommentAnalysisOutputSchema.safeParse({
    primaryCategory: "SERVICE_REQUEST",
    topic: "AI automation training",
    sentiment: "positive",
    contentSignal: false,
    businessSignal: true,
    communitySignal: false,
    leadIntent: "TEACHING",
    leadStage: "discovery",
    requiresReply: true,
    requiresHumanReview: false,
    confidence: 0.85,
  });
  assert.equal(result.success, true);
});

test("accepts a spam shaped output with no business/content/community signal", () => {
  const result = CommentAnalysisOutputSchema.safeParse({
    primaryCategory: "SPAM",
    topic: "unrelated",
    sentiment: "neutral",
    contentSignal: false,
    businessSignal: false,
    communitySignal: false,
    requiresReply: false,
    requiresHumanReview: false,
    confidence: 0.98,
  });
  assert.equal(result.success, true);
});

test("a comment can carry content AND business signal at once (not mutually exclusive)", () => {
  const result = CommentAnalysisOutputSchema.safeParse({
    primaryCategory: "SERVICE_REQUEST",
    secondaryCategories: ["TUTORIAL_REQUEST"],
    topic: "AI automation for real estate",
    sentiment: "positive",
    contentSignal: true,
    businessSignal: true,
    communitySignal: false,
    leadIntent: "SERVICE",
    leadStage: "discovery",
    requiresReply: true,
    requiresHumanReview: false,
    confidence: 0.9,
  });
  assert.equal(result.success, true);
  assert.equal(result.data?.contentSignal, true);
  assert.equal(result.data?.businessSignal, true);
});

test("rejects an unknown primaryCategory", () => {
  const result = CommentAnalysisOutputSchema.safeParse({
    primaryCategory: "NOT_A_REAL_CATEGORY",
    topic: "x",
    sentiment: "neutral",
    contentSignal: false,
    businessSignal: false,
    communitySignal: false,
    requiresReply: false,
    requiresHumanReview: false,
    confidence: 0.5,
  });
  assert.equal(result.success, false);
});

test("rejects confidence outside 0-1", () => {
  const result = CommentAnalysisOutputSchema.safeParse({
    primaryCategory: "OTHER",
    topic: "x",
    sentiment: "neutral",
    contentSignal: false,
    businessSignal: false,
    communitySignal: false,
    requiresReply: false,
    requiresHumanReview: false,
    confidence: 1.5,
  });
  assert.equal(result.success, false);
});

test("rejects a missing required field", () => {
  const result = CommentAnalysisOutputSchema.safeParse({
    topic: "x",
    sentiment: "neutral",
    contentSignal: false,
    businessSignal: false,
    communitySignal: false,
    requiresReply: false,
    requiresHumanReview: false,
    confidence: 0.5,
  });
  assert.equal(result.success, false);
});
