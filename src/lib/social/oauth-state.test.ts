import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OAUTH_STATE_TTL_SECONDS,
  generateState,
  verifyOAuthState,
  verifyState,
} from "./oauth-state";

test("OAUTH_STATE_TTL_SECONDS is 1800 seconds (30 minutes)", () => {
  assert.equal(OAUTH_STATE_TTL_SECONDS, 1800);
});

test("generated states are non-empty, unique, and embed nonce + timestamp", () => {
  const now = 1_700_000_000_000;
  const a = generateState(now);
  const b = generateState(now);
  assert.ok(a.length > 0);
  assert.notEqual(a, b);
  assert.match(a, /^[0-9a-f]{48}\.1700000000000$/);
  assert.match(b, /^[0-9a-f]{48}\.1700000000000$/);
});

test("matching state within TTL verifies as valid", () => {
  const issuedAt = 1_700_000_000_000;
  const state = generateState(issuedAt);
  // 662s interactive login + MFA flow must succeed within 1800s TTL
  const afterMfa = issuedAt + 662_000;
  assert.equal(verifyState(state, state, afterMfa), true);
  assert.deepEqual(verifyOAuthState(state, state, afterMfa), { valid: true });

  // Exact 1800s boundary is still valid
  assert.deepEqual(
    verifyOAuthState(state, state, issuedAt + OAUTH_STATE_TTL_SECONDS * 1000),
    { valid: true },
  );
});

test("expired state (> 1800s) fails with expired_state", () => {
  const issuedAt = 1_700_000_000_000;
  const state = generateState(issuedAt);
  const expiredAt = issuedAt + OAUTH_STATE_TTL_SECONDS * 1000 + 1;
  assert.equal(verifyState(state, state, expiredAt), false);
  assert.deepEqual(verifyOAuthState(state, state, expiredAt), {
    valid: false,
    reason: "expired_state",
  });
});

test("future-issued state fails with expired_state", () => {
  const issuedAt = 1_700_000_000_000;
  const state = generateState(issuedAt);
  assert.deepEqual(verifyOAuthState(state, state, issuedAt - 1), {
    valid: false,
    reason: "expired_state",
  });
});

test("mismatched state fails with state_mismatch even if cookie state is expired", () => {
  const issuedAt = 1_700_000_000_000;
  const expected = generateState(issuedAt);
  const actual = generateState(issuedAt);
  const expiredAt = issuedAt + OAUTH_STATE_TTL_SECONDS * 1000 + 60_000;

  assert.equal(verifyState(expected, actual, expiredAt), false);
  assert.deepEqual(verifyOAuthState(expected, actual, expiredAt), {
    valid: false,
    reason: "state_mismatch",
  });
});

test("missing cookie state fails with missing_state_cookie", () => {
  const state = generateState();
  assert.equal(verifyState(undefined, state), false);
  assert.deepEqual(verifyOAuthState(undefined, state), {
    valid: false,
    reason: "missing_state_cookie",
  });
});

test("missing query state fails with state_mismatch", () => {
  const state = generateState();
  assert.equal(verifyState(state, null), false);
  assert.deepEqual(verifyOAuthState(state, null), {
    valid: false,
    reason: "state_mismatch",
  });
});

test("different-length or malformed strings never throw and fail with state_mismatch", () => {
  assert.equal(verifyState("short", "a-much-longer-string-value"), false);
  assert.deepEqual(verifyOAuthState("short", "a-much-longer-string-value"), {
    valid: false,
    reason: "state_mismatch",
  });
  assert.deepEqual(verifyOAuthState("no-dot-token", "no-dot-token"), {
    valid: false,
    reason: "state_mismatch",
  });
  assert.deepEqual(verifyOAuthState("nothex!.1700000000000", "nothex!.1700000000000"), {
    valid: false,
    reason: "state_mismatch",
  });
});
