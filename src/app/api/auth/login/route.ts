import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { verifyOwnerPassword, verifyOwnerUsername } from "@/lib/auth/password";
import {
  OWNER_SESSION_COOKIE,
  createSessionToken,
  getSessionCookieOptions,
} from "@/lib/auth/session";
import {
  buildThrottleKey,
  checkLoginThrottle,
  clearLoginThrottle,
  extractClientIp,
  recordFailedLoginAttempt,
} from "@/lib/auth/throttle";
import { sanitizeNextPath } from "@/lib/auth/guard";
import { logger } from "@/lib/logger";

const loginSchema = z.object({
  username: z.string().min(1).max(200),
  password: z.string().min(1).max(500),
  next: z.string().optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  const configuredUser = env.OWNER_USERNAME?.trim();
  const configuredHash = env.OWNER_PASSWORD_HASH?.trim();
  const sessionSecret = env.AUTH_SESSION_SECRET?.trim();

  if (!configuredUser || !configuredHash || !sessionSecret) {
    return NextResponse.json(
      { error: "Owner authentication is not configured on this server." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Username and password are required." },
      { status: 400 }
    );
  }

  const throttleKey = buildThrottleKey(extractClientIp(request));
  const throttle = await checkLoginThrottle(throttleKey);
  if (!throttle.allowed) {
    return NextResponse.json(
      {
        error: `Too many failed attempts. Try again in ${Math.ceil(throttle.retryAfterSeconds / 60)} minute(s).`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(throttle.retryAfterSeconds) },
      }
    );
  }

  // Always run both checks so timing does not reveal whether username matched.
  const userOk = verifyOwnerUsername(parsed.data.username, configuredUser);
  const passwordOk = verifyOwnerPassword(parsed.data.password, configuredHash);

  if (!userOk || !passwordOk) {
    const updated = await recordFailedLoginAttempt(throttleKey);
    await logger.warn("auth", "Owner login failed", {
      lockedOut: !updated.allowed,
    });
    if (!updated.allowed) {
      return NextResponse.json(
        {
          error: `Too many failed attempts. Try again in ${Math.ceil(updated.retryAfterSeconds / 60)} minute(s).`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(updated.retryAfterSeconds) },
        }
      );
    }
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  await clearLoginThrottle(throttleKey);
  const token = createSessionToken(configuredUser, sessionSecret);
  const isHttps = (() => {
    try {
      return new URL(env.APP_BASE_URL).protocol === "https:";
    } catch {
      return process.env.NODE_ENV === "production";
    }
  })();

  const response = NextResponse.json({
    ok: true,
    redirectTo: sanitizeNextPath(parsed.data.next),
  });
  response.cookies.set(
    OWNER_SESSION_COOKIE,
    token,
    getSessionCookieOptions({ secure: isHttps })
  );
  return response;
}
