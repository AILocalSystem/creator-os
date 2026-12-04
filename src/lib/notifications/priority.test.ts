import { test } from "node:test";
import assert from "node:assert/strict";
import { computeNotificationPriority } from "./priority";

test("high_intent_lead outranks a strong_content_opportunity at equal score/urgency", () => {
  const lead = computeNotificationPriority({ type: "high_intent_lead", leadScore: 80, urgency: 80 });
  const content = computeNotificationPriority({ type: "strong_content_opportunity", leadScore: 80, urgency: 80 });
  assert.ok(lead > content);
});

test("lead score and urgency both move priority independently of type", () => {
  const base = computeNotificationPriority({ type: "service_lead", leadScore: 20, urgency: 20 });
  const higherScore = computeNotificationPriority({ type: "service_lead", leadScore: 90, urgency: 20 });
  const higherUrgency = computeNotificationPriority({ type: "service_lead", leadScore: 20, urgency: 90 });
  assert.ok(higherScore > base);
  assert.ok(higherUrgency > base);
});

test("priority is not simply the lead score (they are separate concepts)", () => {
  const priority = computeNotificationPriority({ type: "strong_content_opportunity", leadScore: 0, urgency: 0 });
  // strong_content_opportunity has no lead attached — priority should still
  // be a real number driven by the type weight, not equal to a lead score of 0.
  assert.ok(priority > 0);
});

test("clamped to 0-100", () => {
  assert.ok(computeNotificationPriority({ type: "high_intent_lead", leadScore: 100, urgency: 100 }) <= 100);
});
