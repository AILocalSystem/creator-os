import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

// OWASP-aligned Node built-in scrypt parameters (zero native build dependencies).
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

/**
 * Produces a portable scrypt hash string:
 * `scrypt$<N>$<r>$<p>$<saltBase64>$<hashBase64>`
 */
export function hashOwnerPassword(password: string): string {
  const salt = randomBytes(SALT_LENGTH);
  const derived = scryptSync(password, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return [
    "scrypt",
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString("base64"),
    derived.toString("base64"),
  ].join("$");
}

/**
 * Verifies a plaintext password against a stored `scrypt$...` hash using
 * constant-time comparison. Never throws on malformed input.
 */
export function verifyOwnerPassword(password: string, storedHash: string): boolean {
  try {
    const parts = storedHash.trim().split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;

    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (
      !Number.isInteger(N) ||
      !Number.isInteger(r) ||
      !Number.isInteger(p) ||
      N < 1024 ||
      r < 1 ||
      p < 1
    ) {
      return false;
    }

    const salt = Buffer.from(parts[4], "base64");
    const expected = Buffer.from(parts[5], "base64");
    if (salt.length < 8 || expected.length === 0) return false;

    const actual = scryptSync(password, salt, expected.length, { N, r, p });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/**
 * Constant-time username comparison using fixed-length SHA-256 digests so
 * username length is never leaked via early return.
 */
export function verifyOwnerUsername(candidate: string, expected: string): boolean {
  const normCandidate = candidate.trim().toLowerCase();
  const normExpected = expected.trim().toLowerCase();
  if (!normExpected) return false;
  const a = createHash("sha256").update(normCandidate, "utf8").digest();
  const b = createHash("sha256").update(normExpected, "utf8").digest();
  return timingSafeEqual(a, b);
}
