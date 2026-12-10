import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { InstagramProvider } from "@/lib/social/instagram-provider";
import {
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_TTL_SECONDS,
  generateState,
  verifyOAuthState,
} from "@/lib/social/oauth-state";
import {
  PlatformAuthError,
  PlatformRateLimitError,
  type PlatformErrorDetails,
} from "@/lib/social/provider";
import { encryptToken } from "@/lib/social/token-crypto";

type Stage =
  | "token_exchange"
  | "long_lived_exchange"
  | "account_lookup"
  | "database_persistence";

export interface OAuthCookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax" | "strict" | "none";
  maxAge: number;
  path: string;
}

export interface OAuthCookieStore {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, options: OAuthCookieOptions): void;
  delete(name: string): void;
}

export interface InstagramConnectDeps {
  appEnv?: {
    APP_BASE_URL: string;
    INSTAGRAM_APP_ID?: string;
    INSTAGRAM_APP_SECRET?: string;
  };
  cookieStore?: OAuthCookieStore;
  provider?: Pick<InstagramProvider, "getAuthorizationUrl">;
  now?: () => number;
}

export interface InstagramCallbackDeps {
  appEnv?: {
    APP_BASE_URL: string;
    INSTAGRAM_SCOPES: string;
  };
  cookieStore?: OAuthCookieStore;
  provider?: Pick<
    InstagramProvider,
    "exchangeCodeForToken" | "exchangeForLongLivedToken" | "getAccount"
  >;
  logger?: Pick<typeof logger, "info" | "warn" | "error">;
  saveAccount?: (account: {
    platformAccountId: string;
    username: string;
    displayName: string | null | undefined;
    accountType: string | null | undefined;
    accessTokenRef: string;
    tokenExpiresAt: Date;
    scopes: string;
  }) => Promise<void>;
  now?: () => number;
}

/** Parses APP_BASE_URL as the single trusted origin for OAuth redirects. */
export function getCanonicalBaseUrl(base: string | URL = env.APP_BASE_URL): URL {
  return base instanceof URL ? new URL(base.toString()) : new URL(base);
}

/** Builds the canonical Instagram connect route URL from APP_BASE_URL. */
export function getInstagramConnectUri(base: string | URL = env.APP_BASE_URL): string {
  return new URL("/api/instagram/connect", getCanonicalBaseUrl(base)).toString();
}

/** Builds the canonical Instagram callback URI shared by authorize and token exchange. */
export function getInstagramCallbackUri(base: string | URL = env.APP_BASE_URL): string {
  return new URL("/api/instagram/callback", getCanonicalBaseUrl(base)).toString();
}

/** Returns cookie attributes matching the canonical OAuth origin protocol and 30-min TTL. */
export function getOAuthStateCookieOptions(canonicalBase: URL): OAuthCookieOptions {
  return {
    httpOnly: true,
    secure: canonicalBase.protocol === "https:",
    sameSite: "lax",
    maxAge: OAUTH_STATE_TTL_SECONDS,
    path: "/",
  };
}

/**
 * Checks whether the incoming request arrived on the canonical host (and was not
 * explicitly downgraded to HTTP when APP_BASE_URL requires HTTPS).
 */
export function isCanonicalOAuthRequest(request: Request, canonicalBase: URL): boolean {
  const headerHost = request.headers.get("host")?.trim().toLowerCase();
  const fallbackHost = new URL(request.url).host.trim().toLowerCase();
  const incomingHost = headerHost || fallbackHost;
  if (incomingHost !== canonicalBase.host.toLowerCase()) {
    return false;
  }

  // Only reject when a proxy explicitly reports HTTP; behind ngrok, internal
  // request.url is http:// while X-Forwarded-Proto is https.
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (canonicalBase.protocol === "https:" && forwardedProto === "http") {
    return false;
  }

  return true;
}

// Defense-in-depth: exchangeForLongLivedToken/getAccount/getContent/getComments
// carry client_secret/access_token as URL query params, so a network-level
// fetch failure (not an HTTP error response) can surface that URL inside
// err.message. Meta's own error responses never echo secrets back, but this
// redacts the pattern anyway before anything reaches a log (spec: never log
// access tokens, client secret, authorization code, cookies, API keys).
function sanitizeForLog(message: string): string {
  return message.replace(/(client_secret|access_token|code)=[^&\s"']+/gi, "$1=[REDACTED]");
}

/**
 * Initiates the Instagram OAuth flow after enforcing canonical APP_BASE_URL origin
 * so the state cookie is always bound to the same origin Meta calls back to.
 */
export async function handleInstagramConnect(
  request: Request,
  deps: InstagramConnectDeps = {},
): Promise<NextResponse> {
  const appEnv = deps.appEnv ?? env;
  const canonicalBase = getCanonicalBaseUrl(appEnv.APP_BASE_URL);

  if (!appEnv.INSTAGRAM_APP_ID || !appEnv.INSTAGRAM_APP_SECRET) {
    return NextResponse.redirect(`${canonicalBase.origin}/accounts?error=not_configured`);
  }

  // Canonicalize origin before generating state or setting any cookie.
  if (!isCanonicalOAuthRequest(request, canonicalBase)) {
    return NextResponse.redirect(getInstagramConnectUri(canonicalBase));
  }

  const state = generateState((deps.now ?? Date.now)());
  const cookieStore = deps.cookieStore ?? (await cookies());
  cookieStore.set(OAUTH_STATE_COOKIE, state, getOAuthStateCookieOptions(canonicalBase));

  const provider = deps.provider ?? new InstagramProvider();
  const redirectUri = getInstagramCallbackUri(canonicalBase);
  return NextResponse.redirect(provider.getAuthorizationUrl(redirectUri, state));
}

/**
 * Completes the Instagram OAuth callback: consumes the one-time state cookie,
 * verifies CSRF state & TTL, exchanges the authorization code, and persists the account.
 */
export async function handleInstagramCallback(
  request: Request,
  deps: InstagramCallbackDeps = {},
): Promise<NextResponse> {
  const appEnv = deps.appEnv ?? env;
  const appLogger = deps.logger ?? logger;
  const now = deps.now ?? Date.now;
  const canonicalBase = getCanonicalBaseUrl(appEnv.APP_BASE_URL);

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const errorParam = url.searchParams.get("error");

  const cookieStore = deps.cookieStore ?? (await cookies());
  const expectedState = cookieStore.get(OAUTH_STATE_COOKIE)?.value;
  // One-time consumption: delete immediately upon reading so replay always fails.
  cookieStore.delete(OAUTH_STATE_COOKIE);

  if (errorParam) {
    return NextResponse.redirect(
      `${canonicalBase.origin}/accounts?error=${encodeURIComponent(errorParam)}`,
    );
  }

  const stateResult = verifyOAuthState(expectedState, state, now());
  if (!stateResult.valid) {
    await appLogger.warn("auth", "Instagram OAuth callback rejected", {
      reason: stateResult.reason,
      hasStateCookie: Boolean(expectedState),
      hasStateParam: Boolean(state),
      hasCode: Boolean(code),
    });
    return NextResponse.redirect(`${canonicalBase.origin}/accounts?error=invalid_state`);
  }

  if (!code) {
    await appLogger.warn("auth", "Instagram OAuth callback rejected", {
      reason: "missing_code",
      hasStateCookie: true,
      hasStateParam: true,
      hasCode: false,
    });
    return NextResponse.redirect(`${canonicalBase.origin}/accounts?error=invalid_state`);
  }

  const provider = deps.provider ?? new InstagramProvider();
  const redirectUri = getInstagramCallbackUri(canonicalBase);

  let stage: Stage = "token_exchange";
  try {
    const { accessToken: shortLived, permissions: grantedScopes } =
      await provider.exchangeCodeForToken(code, redirectUri);

    // Meta-confirmed ACTUAL grant, not env.INSTAGRAM_SCOPES (what we asked
    // for) — a user can deselect individual permissions in the consent
    // dialog. No separate "requested" column: env.INSTAGRAM_SCOPES already
    // holds that value as config, so nothing is lost by not duplicating it
    // into the DB row (no schema change needed). Falls back to the
    // requested value only in the unexpected case Meta's response omits
    // `permissions` entirely — never silently invents a grant.
    const scopesToStore = grantedScopes ?? appEnv.INSTAGRAM_SCOPES;
    await appLogger.info("auth", "Instagram permissions granted", {
      grantedScopes: scopesToStore,
      sourcedFromMeta: !!grantedScopes,
    });

    stage = "long_lived_exchange";
    const { accessToken: longLived, expiresInSeconds } =
      await provider.exchangeForLongLivedToken(shortLived);

    stage = "account_lookup";
    const account = await provider.getAccount(longLived);

    stage = "database_persistence";
    const sharedData = {
      username: account.username,
      displayName: account.displayName,
      accountType: account.accountType,
      accessTokenRef: encryptToken(longLived), // encrypted at rest — never the raw token
      tokenExpiresAt: new Date(now() + expiresInSeconds * 1000),
      scopes: scopesToStore, // Meta-confirmed grant — see comment above, not env.INSTAGRAM_SCOPES
      status: "connected",
    };

    if (deps.saveAccount) {
      await deps.saveAccount({
        platformAccountId: account.platformAccountId,
        ...sharedData,
      });
    } else {
      await db.account.upsert({
        where: {
          platform_platformAccountId: {
            platform: "instagram",
            platformAccountId: account.platformAccountId,
          },
        },
        create: {
          platform: "instagram",
          platformAccountId: account.platformAccountId,
          ...sharedData,
        },
        update: sharedData,
      });
    }

    // Never log token values — only identifying, non-secret fields.
    await appLogger.info("auth", "Instagram account connected", {
      platformAccountId: account.platformAccountId,
      username: account.username,
    });
    return NextResponse.redirect(`${canonicalBase.origin}/accounts`);
  } catch (err) {
    const kind =
      err instanceof PlatformAuthError
        ? "auth_failed"
        : err instanceof PlatformRateLimitError
          ? "rate_limited"
          : "api_error";

    if (process.env.NODE_ENV !== "production") {
      const details: PlatformErrorDetails | undefined = (
        err as { details?: PlatformErrorDetails }
      )?.details;
      await appLogger.error("auth", "Instagram connection failed — diagnostic", {
        stage,
        kind,
        httpStatus: details?.httpStatus,
        metaErrorType: details?.metaErrorType,
        metaErrorCode: details?.metaErrorCode,
        metaErrorMessage: details?.metaErrorMessage
          ? sanitizeForLog(details.metaErrorMessage)
          : undefined,
        errorName: err instanceof Error ? err.name : typeof err,
        errorMessage: sanitizeForLog(err instanceof Error ? err.message : String(err)),
      });
    } else {
      // Production: category only, no stage/status/message detail.
      await appLogger.error("auth", "Instagram connection failed", { kind });
    }

    // The redirect query param is always just the sanitized category —
    // never stage/status/message detail, and never a token/code/secret.
    return NextResponse.redirect(`${canonicalBase.origin}/accounts?error=${kind}`);
  }
}
