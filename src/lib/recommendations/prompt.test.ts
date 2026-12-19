import { test } from "node:test";
import assert from "node:assert/strict";
import { recommendationSystemPrompt } from "./prompt";

// These lock in the tightened Gemini synthesis CONTRACT (prompt text) that
// this quality pass introduced — not runtime claim-detection, which the
// task explicitly ruled out as a brittle keyword/regex approach. Actual
// claim-avoidance can only be verified against a live model (see the live
// generation report); these tests guard against the instructions themselves
// being accidentally weakened or removed later.

test("prompt forbids inventing unsupported factual claims (hard evidence rule)", () => {
  const prompt = recommendationSystemPrompt();
  for (const forbidden of [
    "time estimates",
    "results or outcomes",
    "pricing",
    "guarantees",
    "resources/offers/templates/blueprints",
    "availability claims",
    "specific tools or platforms",
    "customer/business results",
    "already know",
    "promises about what the creator will",
  ]) {
    assert.ok(prompt.includes(forbidden), `prompt must explicitly forbid inventing: ${forbidden}`);
  }
});

test("prompt requires a hook's factual claims to be traceable to evidenceBasis", () => {
  const prompt = recommendationSystemPrompt();
  assert.ok(prompt.toLowerCase().includes("suggestedhook"));
  assert.ok(prompt.includes("evidenceBasis"));
});

test("prompt forbids merging demands merely because they are related (demand combination rule)", () => {
  const prompt = recommendationSystemPrompt();
  assert.ok(prompt.toLowerCase().includes("do not combine"));
  assert.ok(prompt.toLowerCase().includes("same underlying audience problem"));
});

test("prompt requires evidenceBasis to be separated from creative suggestion fields", () => {
  const prompt = recommendationSystemPrompt();
  assert.ok(prompt.includes("evidenceBasis"));
  assert.ok(prompt.toLowerCase().includes("not an observed audience fact") || prompt.toLowerCase().includes("not an observed audience"));
});

test("prompt requires distinctness across returned recommendations", () => {
  const prompt = recommendationSystemPrompt();
  assert.ok(prompt.toLowerCase().includes("meaningfully different"));
});

test("prompt prefers narrow, practical titles over broad umbrella titles absent strong evidence", () => {
  const prompt = recommendationSystemPrompt();
  assert.ok(prompt.includes("WhatsApp AI Agent for a travel business"));
});

test("prompt instructs against padding to reach 3 recommendations", () => {
  const prompt = recommendationSystemPrompt();
  assert.ok(prompt.toLowerCase().includes("do not invent weak"));
});

test("prompt forbids treating performance correlation as causation or inventing unpublished stats", () => {
  const prompt = recommendationSystemPrompt();
  assert.ok(prompt.includes("[PAST_PUBLISHED_PERFORMANCE]"));
  assert.ok(prompt.toLowerCase().includes("correlation as causation"));
  assert.ok(prompt.toLowerCase().includes("never invent unpublished performance stats"));
});
