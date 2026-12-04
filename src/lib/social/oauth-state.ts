import { randomBytes, timingSafeEqual } from "node:crypto";

export const OAUTH_STATE_COOKIE = "ig_oauth_state";

export function generateState(): string {
  return randomBytes(24).toString("hex");
}

// Constant-time comparison — a plain === would leak timing info about how
// many leading characters matched, which matters for a CSRF token.
export function verifyState(expected: string | undefined, actual: string | null): boolean {
  if (!expected || !actual) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
