import { cookies } from "next/headers";
import { env, isStrictProductionRuntime, isTestEnvironment } from "@/lib/env";
import { verifyOwnerUsername } from "@/lib/auth/password";
import {
  OWNER_SESSION_COOKIE,
  verifySessionToken,
  type OwnerSessionPayload,
} from "@/lib/auth/session";

export class UnauthorizedError extends Error {
  constructor(message = "Authentication required.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/**
 * Auth is always enforced in strict production runtime, and whenever owner
 * credentials are configured in development or tests. Unconfigured local dev
 * stays usable only when NODE_ENV !== "production".
 */
export function isOwnerAuthEnforced(
  rawEnv: Record<string, string | undefined> = process.env
): boolean {
  if (isStrictProductionRuntime(rawEnv)) return true;
  if (isTestEnvironment(rawEnv)) {
    return Boolean(
      rawEnv.OWNER_USERNAME?.trim() && rawEnv.OWNER_PASSWORD_HASH?.trim()
    );
  }
  // Fail closed outside tests whenever any owner auth variable is configured.
  return Boolean(
    rawEnv.OWNER_USERNAME?.trim() ||
      rawEnv.OWNER_PASSWORD_HASH?.trim() ||
      rawEnv.AUTH_SESSION_SECRET?.trim()
  );
}

/**
 * Returns the authenticated owner session from the incoming request cookie
 * (or `null` when missing/invalid/expired or username no longer matches).
 */
export async function getOwnerSession(): Promise<OwnerSessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(OWNER_SESSION_COOKIE)?.value;
  const session = verifySessionToken(token, env.AUTH_SESSION_SECRET);
  if (!session) return null;
  const configuredUser = env.OWNER_USERNAME?.trim();
  if (configuredUser && !verifyOwnerUsername(session.sub, configuredUser)) {
    return null;
  }
  return session;
}

/**
 * Enforces owner authorization inside Server Actions, Route Handlers, and
 * protected Server Components. Throws `UnauthorizedError` when auth is
 * enforced and no valid session cookie is present.
 */
export async function requireOwnerSession(): Promise<OwnerSessionPayload | null> {
  if (!isOwnerAuthEnforced()) return null;
  const session = await getOwnerSession();
  if (!session) {
    throw new UnauthorizedError();
  }
  return session;
}

/**
 * Sanitizes redirect targets so login redirects can only target same-origin
 * relative paths (prevents open-redirect attacks).
 */
export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return "/today";
  }
  return raw;
}
