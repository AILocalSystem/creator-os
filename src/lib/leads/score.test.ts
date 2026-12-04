import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreLead } from "./score";

test("no leadIntent → score 0, no factors", () => {
  const result = scoreLead({
    leadIntent: null,
    leadStage: null,
    primaryCategory: "SPAM",
    confidence: 0.9,
    extractedRequest: null,
    isRepeatInteractor: false,
  });
  assert.equal(result.score, 0);
  assert.deepEqual(result.factors, []);
});

test("high-intent service request scores high with explanatory factors", () => {
  const result = scoreLead({
    leadIntent: "SERVICE",
    leadStage: "high_intent",
    primaryCategory: "SERVICE_REQUEST",
    confidence: 0.95,
    extractedRequest: "Build an AI agent for my clinic",
    isRepeatInteractor: true,
  });
  assert.ok(result.score >= 70, `expected high score, got ${result.score}`);
  assert.ok(result.factors.length >= 3);
  assert.ok(result.factors.some((f) => f.toLowerCase().includes("service")));
});

test("low-signal resource request scores low", () => {
  const result = scoreLead({
    leadIntent: "RESOURCE",
    leadStage: "discovery",
    primaryCategory: "RESOURCE_REQUEST",
    confidence: 0.9,
    extractedRequest: null,
    isRepeatInteractor: false,
  });
  assert.ok(result.score < 30, `expected low score, got ${result.score}`);
});

test("low confidence dampens the score", () => {
  const base = {
    leadIntent: "SERVICE" as const,
    leadStage: "pricing" as const,
    primaryCategory: "SERVICE_REQUEST",
    extractedRequest: "pricing",
    isRepeatInteractor: false,
  };
  const highConfidence = scoreLead({ ...base, confidence: 0.95 });
  const lowConfidence = scoreLead({ ...base, confidence: 0.5 });
  assert.ok(lowConfidence.score < highConfidence.score);
});

test("score is always clamped to 0-100", () => {
  const result = scoreLead({
    leadIntent: "OTHER",
    leadStage: "lost",
    primaryCategory: "OTHER",
    confidence: 1,
    extractedRequest: null,
    isRepeatInteractor: false,
  });
  assert.ok(result.score >= 0 && result.score <= 100);
});
