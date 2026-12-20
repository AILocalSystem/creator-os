import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { OWNER_SESSION_COOKIE, getSessionCookieOptions } from "@/lib/auth/session";

export async function POST(): Promise<NextResponse> {
  const isHttps = (() => {
    try {
      return new URL(env.APP_BASE_URL).protocol === "https:";
    } catch {
      return process.env.NODE_ENV === "production";
    }
  })();

  const response = NextResponse.json({ ok: true });
  response.cookies.set(
    OWNER_SESSION_COOKIE,
    "",
    getSessionCookieOptions({ secure: isHttps, maxAge: 0 })
  );
  return response;
}
