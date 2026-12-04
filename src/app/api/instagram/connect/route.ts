import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { InstagramProvider } from "@/lib/social/instagram-provider";
import { generateState, OAUTH_STATE_COOKIE } from "@/lib/social/oauth-state";

// Redirects to Instagram's authorization screen. State is stored in an
// httpOnly cookie — never in the URL after this point, never readable by
// client JS (spec §4: nothing token-related touches the browser's JS).
export async function GET() {
  if (!env.INSTAGRAM_APP_ID || !env.INSTAGRAM_APP_SECRET) {
    return NextResponse.redirect(`${env.APP_BASE_URL}/accounts?error=not_configured`);
  }

  const state = generateState();
  const cookieStore = await cookies();
  cookieStore.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: env.APP_BASE_URL.startsWith("https"),
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });

  const provider = new InstagramProvider();
  const redirectUri = `${env.APP_BASE_URL}/api/instagram/callback`;
  return NextResponse.redirect(provider.getAuthorizationUrl(redirectUri, state));
}
