import { randomBytes, timingSafeEqual } from "node:crypto";

export const OAUTH_STATE_COOKIE = "ig_oauth_state";
export const OAUTH_STATE_TTL_SECONDS = 1800;
const OAUTH_STATE_TTL_MS = OAUTH_STATE_TTL_SECONDS * 1000;

export type OAuthStateFailureReason =
  | "missing_state_cookie"
  | "expired_state"
  | "state_mismatch";

export type OAuthStateVerificationResult =
  | { valid: true }
  | { valid: false; reason: OAuthStateFailureReason };

export function generateState(nowMs: number = Date.now()): string {
  const nonce = randomBytes(24).toString("hex");
  const issuedAtMs = Math.trunc(nowMs);
  return `${nonce}.${issuedAtMs}`;
}

/**
 * Verifies the OAuth state token using constant-time comparison across the full
 * `<nonceHex>.<issuedAtMs>` payload before checking server-side expiration.
 */
export function verifyOAuthState(
  expected: string | undefined,
  actual: string | null,
  nowMs: number = Date.now(),
): OAuthStateVerificationResult {
  if (!expected) {
    return { valid: false, reason: "missing_state_cookie" };
  }
  if (!actual) {
    return { valid: false, reason: "state_mismatch" };
  }

  // Constant-time comparison — a plain === would leak timing info about how
  // many leading characters matched, which matters for a CSRF token.
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: "state_mismatch" };
  }

  const parts = expected.split(".");
  if (parts.length !== 2) {
    return { valid: false, reason: "state_mismatch" };
  }

  const [nonce, issuedAtStr] = parts;
  if (!/^[0-9a-f]+$/i.test(nonce) || !/^\d+$/.test(issuedAtStr)) {
    return { valid: false, reason: "state_mismatch" };
  }

  const issuedAtMs = Number(issuedAtStr);
  if (!Number.isSafeInteger(issuedAtMs)) {
    return { valid: false, reason: "state_mismatch" };
  }

  const ageMs = nowMs - issuedAtMs;
  if (ageMs < 0 || ageMs > OAUTH_STATE_TTL_MS) {
    return { valid: false, reason: "expired_state" };
  }

  return { valid: true };
}

export function verifyState(
  expected: string | undefined,
  actual: string | null,
  nowMs: number = Date.now(),
): boolean {
  return verifyOAuthState(expected, actual, nowMs).valid;
}
