import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { isOwnerAuthEnforced } from "@/lib/auth/guard";
import { verifyOwnerUsername } from "@/lib/auth/password";
import { OWNER_SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";

const PUBLIC_EXACT_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  // OAuth callback enforces its own HttpOnly/Secure/SameSite=Lax one-time
  // `ig_oauth_state` CSRF cookie and TTL verification so Meta redirects succeed.
  "/api/instagram/callback",
]);

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) return true;
  if (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt"
  ) {
    return true;
  }
  return false;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (!isOwnerAuthEnforced() || isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(OWNER_SESSION_COOKIE)?.value;
  const session = verifySessionToken(token, env.AUTH_SESSION_SECRET);
  const configuredUser = env.OWNER_USERNAME?.trim();
  const userMatches =
    !configuredUser || (session !== null && verifyOwnerUsername(session.sub, configuredUser));

  if (session && userMatches) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  const nextTarget = `${pathname}${search}`;
  if (nextTarget && nextTarget !== "/") {
    loginUrl.searchParams.set("next", nextTarget);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
