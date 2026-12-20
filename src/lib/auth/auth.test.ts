import { test } from "node:test";
import assert from "node:assert/strict";
import { hashOwnerPassword, verifyOwnerPassword, verifyOwnerUsername } from "./password";
import {
  createSessionToken,
  getSessionCookieOptions,
  verifySessionToken,
} from "./session";
import { isOwnerAuthEnforced, sanitizeNextPath } from "./guard";
import {
  buildThrottleKey,
  checkLoginThrottle,
  clearLoginThrottle,
  recordFailedLoginAttempt,
} from "./throttle";

test("scrypt password hashing verifies correct passwords and rejects wrong/malformed hashes", () => {
  const hash = hashOwnerPassword("super-secret-owner-pass-2026");
  assert.ok(hash.startsWith("scrypt$"));
  assert.equal(verifyOwnerPassword("super-secret-owner-pass-2026", hash), true);
  assert.equal(verifyOwnerPassword("wrong-password", hash), false);
  assert.equal(verifyOwnerPassword("super-secret-owner-pass-2026", "not-a-hash"), false);
  assert.equal(verifyOwnerUsername("  Owner ", "owner"), true);
  assert.equal(verifyOwnerUsername("intruder", "owner"), false);
});

test("signed session tokens enforce HMAC integrity, expiration, and secure cookie flags", () => {
  const secret = "s".repeat(48);
  const now = 1_700_000_000_000;
  const token = createSessionToken("Owner", secret, now, 60_000);

  const valid = verifySessionToken(token, secret, now + 30_000);
  assert.equal(valid?.sub, "owner");

  // Tampered signature must fail
  assert.equal(verifySessionToken(`${token}x`, secret, now + 1_000), null);
  // Wrong secret must fail
  assert.equal(verifySessionToken(token, "w".repeat(48), now + 1_000), null);
  // Expired token must fail
  assert.equal(verifySessionToken(token, secret, now + 60_001), null);

  const opts = getSessionCookieOptions({ secure: true });
  assert.equal(opts.httpOnly, true);
  assert.equal(opts.secure, true);
  assert.equal(opts.sameSite, "lax");
  assert.equal(opts.path, "/");
});

test("sanitizeNextPath blocks open redirects and auth enforcement triggers when configured", () => {
  assert.equal(sanitizeNextPath("/studio/calendar"), "/studio/calendar");
  assert.equal(sanitizeNextPath("//evil.example.com"), "/today");
  assert.equal(sanitizeNextPath("https://evil.example.com"), "/today");
  assert.equal(sanitizeNextPath("/\\evil"), "/today");
  assert.equal(sanitizeNextPath(undefined), "/today");

  assert.equal(isOwnerAuthEnforced({ NODE_ENV: "development" }), false);
  assert.equal(
    isOwnerAuthEnforced({
      NODE_ENV: "development",
      OWNER_USERNAME: "owner",
      OWNER_PASSWORD_HASH: "scrypt$16384$8$1$salt$hash",
      AUTH_SESSION_SECRET: "x".repeat(32),
    }),
    true
  );
  assert.equal(isOwnerAuthEnforced({ NODE_ENV: "production" }), true);
});

test("persistent login throttling locks out after 5 failed attempts and clears on success", async () => {
  const key = buildThrottleKey(`test-ip-${Date.now()}-${Math.random()}`);
  const now = Date.now();

  try {
    let result = await checkLoginThrottle(key, now);
    assert.equal(result.allowed, true);

    for (let i = 0; i < 4; i++) {
      result = await recordFailedLoginAttempt(key, now + i * 1000);
      assert.equal(result.allowed, true);
    }

    // 5th failure triggers lockout
    result = await recordFailedLoginAttempt(key, now + 5000);
    assert.equal(result.allowed, false);
    assert.ok(result.retryAfterSeconds > 0);

    const blocked = await checkLoginThrottle(key, now + 6000);
    assert.equal(blocked.allowed, false);

    // After lockout window elapses, allowed again
    const afterExpiry = await checkLoginThrottle(key, now + 16 * 60 * 1000);
    assert.equal(afterExpiry.allowed, true);

    await clearLoginThrottle(key);
    const cleared = await checkLoginThrottle(key, now + 6000);
    assert.equal(cleared.allowed, true);
  } finally {
    await clearLoginThrottle(key);
  }
});
