import { test } from "node:test";
import assert from "node:assert/strict";
import { computeUrgency } from "./urgency";

test("high_intent stage raises urgency above a fresh, low-signal comment", () => {
  const urgent = computeUrgency({ leadStage: "high_intent", primaryCategory: "SERVICE_REQUEST", requiresHumanReview: false, ageHours: 1 });
  const routine = computeUrgency({ leadStage: null, primaryCategory: "POSITIVE_FEEDBACK", requiresHumanReview: false, ageHours: 1 });
  assert.ok(urgent > routine);
});

test("a low-value complaint can out-rank a calm high-value inquiry on urgency alone", () => {
  const complaint = computeUrgency({ leadStage: null, primaryCategory: "NEGATIVE_FEEDBACK", requiresHumanReview: true, ageHours: 1 });
  const calmInquiry = computeUrgency({ leadStage: "discovery", primaryCategory: "SERVICE_REQUEST", requiresHumanReview: false, ageHours: 1 });
  assert.ok(complaint > calmInquiry, "urgency is about response speed, not commercial value");
});

test("older unaddressed items get a modest boost", () => {
  const fresh = computeUrgency({ leadStage: null, primaryCategory: "OTHER", requiresHumanReview: false, ageHours: 1 });
  const stale = computeUrgency({ leadStage: null, primaryCategory: "OTHER", requiresHumanReview: false, ageHours: 100 });
  assert.ok(stale > fresh);
});

test("always clamped to 0-100", () => {
  const result = computeUrgency({ leadStage: "high_intent", primaryCategory: "NEGATIVE_FEEDBACK", requiresHumanReview: true, ageHours: 500 });
  assert.ok(result >= 0 && result <= 100);
});
