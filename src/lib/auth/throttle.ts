import { createHash } from "node:crypto";
import { db } from "@/lib/db";

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 5;

export interface ThrottleCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/** Hashes client IP so raw IP addresses are never persisted in the database. */
export function buildThrottleKey(clientIdentifier: string, scope = "owner-login"): string {
  const normalized = clientIdentifier.trim().toLowerCase() || "unknown";
  return createHash("sha256").update(`${scope}:${normalized}`).digest("hex");
}

/** Extracts the best-effort client IP from reverse-proxy headers. */
export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function checkLoginThrottle(
  key: string,
  nowMs: number = Date.now()
): Promise<ThrottleCheckResult> {
  const record = await db.authThrottle.findUnique({ where: { key } });
  if (!record?.lockedUntil) {
    return { allowed: true, retryAfterSeconds: 0 };
  }
  const remainingMs = record.lockedUntil.getTime() - nowMs;
  if (remainingMs <= 0) {
    return { allowed: true, retryAfterSeconds: 0 };
  }
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
  };
}

export async function recordFailedLoginAttempt(
  key: string,
  nowMs: number = Date.now()
): Promise<ThrottleCheckResult> {
  const now = new Date(nowMs);
  const existing = await db.authThrottle.findUnique({ where: { key } });

  const windowExpired = !existing || nowMs - existing.windowStart.getTime() > WINDOW_MS;
  const attempts = windowExpired ? 1 : existing.attempts + 1;
  const windowStart = windowExpired ? now : existing.windowStart;
  const lockedUntil =
    attempts >= MAX_FAILED_ATTEMPTS ? new Date(nowMs + LOCKOUT_MS) : null;

  await db.authThrottle.upsert({
    where: { key },
    create: { key, attempts, windowStart, lockedUntil },
    update: { attempts, windowStart, lockedUntil },
  });

  if (lockedUntil) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function clearLoginThrottle(key: string): Promise<void> {
  await db.authThrottle.deleteMany({ where: { key } });
}
