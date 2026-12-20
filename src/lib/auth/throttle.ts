import { createHmac } from "node:crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 5;

export interface ThrottleCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/** HMAC-hashes client IP so raw IP addresses are never persisted or reversible offline. */
export function buildThrottleKey(clientIdentifier: string, scope = "owner-login"): string {
  const normalized = clientIdentifier.trim().toLowerCase() || "unknown";
  const keySecret = env.AUTH_SESSION_SECRET?.trim() || "unconfigured-throttle-key";
  return createHmac("sha256", keySecret).update(`${scope}:${normalized}`).digest("hex");
}

/** Extracts the platform-verified client IP (prefers Vercel's edge header). */
export function extractClientIp(request: Request): string {
  const vercelIp = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp;
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((p) => p.trim()).filter(Boolean);
    // Use rightmost proxy-appended IP to avoid spoofed leading entries.
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "unknown";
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
  const lockedUntil = await db.$transaction(async (tx) => {
    const existing = await tx.authThrottle.findUnique({ where: { key } });
    const windowExpired = !existing || nowMs - existing.windowStart.getTime() > WINDOW_MS;
    const attempts = windowExpired ? 1 : existing.attempts + 1;
    const windowStart = windowExpired ? now : existing.windowStart;
    const nextLockedUntil =
      attempts >= MAX_FAILED_ATTEMPTS ? new Date(nowMs + LOCKOUT_MS) : null;

    await tx.authThrottle.upsert({
      where: { key },
      create: { key, attempts, windowStart, lockedUntil: nextLockedUntil },
      update: { attempts, windowStart, lockedUntil: nextLockedUntil },
    });

    return nextLockedUntil;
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
