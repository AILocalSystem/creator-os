import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const OWNER_SESSION_COOKIE = "creator_os_session";
export const OWNER_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const OWNER_SESSION_TTL_MS = OWNER_SESSION_TTL_SECONDS * 1000;

export interface OwnerSessionPayload {
  sub: string;
  iat: number;
  exp: number;
  nonce: string;
}

export interface SessionCookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  maxAge: number;
  path: string;
}

function signPayload(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

export function getSessionCookieOptions(
  options: { secure?: boolean; maxAge?: number } = {}
): SessionCookieOptions {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: options.secure ?? isProd,
    sameSite: "lax",
    maxAge: options.maxAge ?? OWNER_SESSION_TTL_SECONDS,
    path: "/",
  };
}

/**
 * Creates a signed HMAC-SHA256 session cookie token (`<payloadB64>.<sigB64>`).
 */
export function createSessionToken(
  username: string,
  secret: string,
  nowMs: number = Date.now(),
  ttlMs: number = OWNER_SESSION_TTL_MS
): string {
  const payload: OwnerSessionPayload = {
    sub: username.trim().toLowerCase(),
    iat: Math.trunc(nowMs),
    exp: Math.trunc(nowMs + ttlMs),
    nonce: randomBytes(16).toString("hex"),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(encoded, secret);
  return `${encoded}.${sig}`;
}

/**
 * Verifies a signed session token using constant-time signature comparison and
 * checks expiration. Returns the payload if valid, otherwise `null`.
 */
export function verifySessionToken(
  token: string | undefined,
  secret: string | undefined,
  nowMs: number = Date.now()
): OwnerSessionPayload | null {
  if (!token || !secret) return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;
  if (token.indexOf(".", dotIdx + 1) !== -1) return null;

  const encoded = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = signPayload(encoded, secret);

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<OwnerSessionPayload>;
    if (
      typeof parsed.sub !== "string" ||
      !parsed.sub ||
      typeof parsed.iat !== "number" ||
      typeof parsed.exp !== "number" ||
      typeof parsed.nonce !== "string"
    ) {
      return null;
    }
    if (nowMs < parsed.iat - 60_000 || nowMs >= parsed.exp) {
      return null;
    }
    return parsed as OwnerSessionPayload;
  } catch {
    return null;
  }
}
