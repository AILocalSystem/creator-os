import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { InstagramProvider } from "@/lib/social/instagram-provider";
import { encryptToken } from "@/lib/social/token-crypto";
import { verifyState, OAUTH_STATE_COOKIE } from "@/lib/social/oauth-state";
import { PlatformAuthError, PlatformRateLimitError, type PlatformErrorDetails } from "@/lib/social/provider";

type Stage = "token_exchange" | "long_lived_exchange" | "account_lookup" | "database_persistence";

// Defense-in-depth: exchangeForLongLivedToken/getAccount/getContent/getComments
// carry client_secret/access_token as URL query params, so a network-level
// fetch failure (not an HTTP error response) can surface that URL inside
// err.message. Meta's own error responses never echo secrets back, but this
// redacts the pattern anyway before anything reaches a log (spec: never log
// access tokens, client secret, authorization code, cookies, API keys).
function sanitizeForLog(message: string): string {
  return message.replace(/(client_secret|access_token|code)=[^&\s"']+/gi, "$1=[REDACTED]");
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const errorParam = url.searchParams.get("error");

  const cookieStore = await cookies();
  const expectedState = cookieStore.get(OAUTH_STATE_COOKIE)?.value;
  cookieStore.delete(OAUTH_STATE_COOKIE);

  if (errorParam) {
    return NextResponse.redirect(`${env.APP_BASE_URL}/accounts?error=${encodeURIComponent(errorParam)}`);
  }
  if (!code || !verifyState(expectedState, state)) {
    return NextResponse.redirect(`${env.APP_BASE_URL}/accounts?error=invalid_state`);
  }

  const provider = new InstagramProvider();
  const redirectUri = `${env.APP_BASE_URL}/api/instagram/callback`;

  let stage: Stage = "token_exchange";
  try {
    const { accessToken: shortLived, permissions: grantedScopes } = await provider.exchangeCodeForToken(code, redirectUri);

    // Meta-confirmed ACTUAL grant, not env.INSTAGRAM_SCOPES (what we asked
    // for) — a user can deselect individual permissions in the consent
    // dialog. No separate "requested" column: env.INSTAGRAM_SCOPES already
    // holds that value as config, so nothing is lost by not duplicating it
    // into the DB row (no schema change needed). Falls back to the
    // requested value only in the unexpected case Meta's response omits
    // `permissions` entirely — never silently invents a grant.
    const scopesToStore = grantedScopes ?? env.INSTAGRAM_SCOPES;
    await logger.info("auth", "Instagram permissions granted", { grantedScopes: scopesToStore, sourcedFromMeta: !!grantedScopes });

    stage = "long_lived_exchange";
    const { accessToken: longLived, expiresInSeconds } = await provider.exchangeForLongLivedToken(shortLived);

    stage = "account_lookup";
    const account = await provider.getAccount(longLived);

    stage = "database_persistence";
    const sharedData = {
      username: account.username,
      displayName: account.displayName,
      accountType: account.accountType,
      accessTokenRef: encryptToken(longLived), // encrypted at rest — never the raw token
      tokenExpiresAt: new Date(Date.now() + expiresInSeconds * 1000),
      scopes: scopesToStore, // Meta-confirmed grant — see comment above, not env.INSTAGRAM_SCOPES
      status: "connected",
    };
    await db.account.upsert({
      where: { platform_platformAccountId: { platform: "instagram", platformAccountId: account.platformAccountId } },
      create: { platform: "instagram", platformAccountId: account.platformAccountId, ...sharedData },
      update: sharedData,
    });

    // Never log token values — only identifying, non-secret fields.
    await logger.info("auth", "Instagram account connected", {
      platformAccountId: account.platformAccountId,
      username: account.username,
    });
    return NextResponse.redirect(`${env.APP_BASE_URL}/accounts`);
  } catch (err) {
    const kind = err instanceof PlatformAuthError ? "auth_failed" : err instanceof PlatformRateLimitError ? "rate_limited" : "api_error";

    if (process.env.NODE_ENV !== "production") {
      const details: PlatformErrorDetails | undefined = (err as { details?: PlatformErrorDetails })?.details;
      await logger.error("auth", "Instagram connection failed — diagnostic", {
        stage,
        kind,
        httpStatus: details?.httpStatus,
        metaErrorType: details?.metaErrorType,
        metaErrorCode: details?.metaErrorCode,
        metaErrorMessage: details?.metaErrorMessage ? sanitizeForLog(details.metaErrorMessage) : undefined,
        errorName: err instanceof Error ? err.name : typeof err,
        errorMessage: sanitizeForLog(err instanceof Error ? err.message : String(err)),
      });
    } else {
      // Production: category only, no stage/status/message detail.
      await logger.error("auth", "Instagram connection failed", { kind });
    }

    // The redirect query param is always just the sanitized category —
    // never stage/status/message detail, and never a token/code/secret.
    return NextResponse.redirect(`${env.APP_BASE_URL}/accounts?error=${kind}`);
  }
}
