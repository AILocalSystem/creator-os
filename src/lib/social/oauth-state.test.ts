import { test } from "node:test";
import assert from "node:assert/strict";
import { generateState, verifyState } from "./oauth-state";

test("generated states are non-empty and unique", () => {
  const a = generateState();
  const b = generateState();
  assert.ok(a.length > 0);
  assert.notEqual(a, b);
});

test("matching state verifies", () => {
  const state = generateState();
  assert.equal(verifyState(state, state), true);
});

test("mismatched state fails", () => {
  assert.equal(verifyState(generateState(), generateState()), false);
});

test("missing cookie state fails (no cookie set / expired)", () => {
  assert.equal(verifyState(undefined, generateState()), false);
});

test("missing query state fails (callback tampered with)", () => {
  assert.equal(verifyState(generateState(), null), false);
});

test("different-length strings never throw and never verify", () => {
  assert.equal(verifyState("short", "a-much-longer-string-value"), false);
});
