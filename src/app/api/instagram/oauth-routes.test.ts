import { test } from "node:test";
import assert from "node:assert/strict";
import {
  handleInstagramCallback,
  handleInstagramConnect,
  type OAuthCookieOptions,
  type OAuthCookieStore,
} from "@/lib/social/instagram-oauth";
import { InstagramProvider } from "@/lib/social/instagram-provider";
import { OAUTH_STATE_COOKIE, OAUTH_STATE_TTL_SECONDS } from "@/lib/social/oauth-state";

const CANONICAL_HTTPS_ORIGIN = "https://example.ngrok-free.dev";

interface StoredCookie {
  value: string;
  options: OAuthCookieOptions;
}

class MemoryCookieJar implements OAuthCookieStore {
  readonly cookies = new Map<string, StoredCookie>();
  setCalls: Array<{ name: string; value: string; options: OAuthCookieOptions }> = [];
  deleteCalls: string[] = [];

  get(name: string): { value: string } | undefined {
    const entry = this.cookies.get(name);
    return entry ? { value: entry.value } : undefined;
  }

  set(name: string, value: string, options: OAuthCookieOptions): void {
    this.setCalls.push({ name, value, options });
    this.cookies.set(name, { value, options });
  }

  delete(name: string): void {
    this.deleteCalls.push(name);
    this.cookies.delete(name);
  }
}

interface LogEntry {
  level: "info" | "warn" | "error";
  category: string;
  message: string;
  metadata?: Record<string, unknown>;
}

function createSpyLogger() {
  const entries: LogEntry[] = [];
  return {
    entries,
    logger: {
      info: async (category: string, message: string, metadata?: Record<string, unknown>) => {
        entries.push({ level: "info", category, message, metadata });
      },
      warn: async (category: string, message: string, metadata?: Record<string, unknown>) => {
        entries.push({ level: "warn", category, message, metadata });
      },
      error: async (category: string, message: string, metadata?: Record<string, unknown>) => {
        entries.push({ level: "error", category, message, metadata });
      },
    },
  };
}

function createFakeCallbackProvider(overrides: {
  onExchangeCode?: (code: string, redirectUri: string) => void;
  accessToken?: string;
  longLivedToken?: string;
} = {}) {
  const shortLived = overrides.accessToken ?? "ig-short-lived-secret-token-xyz";
  const longLived = overrides.longLivedToken ?? "ig-long-lived-secret-token-abc";

  return {
    exchangeCodeForToken: async (code: string, redirectUri: string) => {
      overrides.onExchangeCode?.(code, redirectUri);
      return {
        accessToken: shortLived,
        userId: "17841400000000001",
        permissions: "instagram_business_basic,instagram_business_manage_comments",
      };
    },
    exchangeForLongLivedToken: async () => ({
      accessToken: longLived,
      expiresInSeconds: 5184000,
    }),
    getAccount: async () => ({
      platformAccountId: "17841400000000001",
      username: "oauth.test.creator",
      displayName: "OAuth Test Creator",
      accountType: "CREATOR",
    }),
  };
}

test("connect redirects localhost initiation to canonical APP_BASE_URL BEFORE setting any cookie", async () => {
  const jar = new MemoryCookieJar();
  const req = new Request("http://localhost:3000/api/instagram/connect", {
    headers: {
      host: "localhost:3000",
      "x-forwarded-host": "evil-attacker.example.com",
    },
  });

  const res = await handleInstagramConnect(req, {
    appEnv: {
      APP_BASE_URL: CANONICAL_HTTPS_ORIGIN,
      INSTAGRAM_APP_ID: "app-id-123",
      INSTAGRAM_APP_SECRET: "app-secret-xyz",
    },
    cookieStore: jar,
  });

  assert.equal(res.status, 307);
  assert.equal(
    res.headers.get("location"),
    `${CANONICAL_HTTPS_ORIGIN}/api/instagram/connect`,
  );
  assert.equal(jar.setCalls.length, 0);
  assert.equal(jar.cookies.size, 0);
});

test("connect canonicalizes downgraded HTTP behind proxy and ignores X-Forwarded-Host", async () => {
  const jar = new MemoryCookieJar();
  const req = new Request("http://localhost:3000/api/instagram/connect", {
    headers: {
      host: "example.ngrok-free.dev",
      "x-forwarded-proto": "http",
      "x-forwarded-host": "phishing.example.com",
    },
  });

  const res = await handleInstagramConnect(req, {
    appEnv: {
      APP_BASE_URL: CANONICAL_HTTPS_ORIGIN,
      INSTAGRAM_APP_ID: "app-id-123",
      INSTAGRAM_APP_SECRET: "app-secret-xyz",
    },
    cookieStore: jar,
  });

  assert.equal(res.status, 307);
  assert.equal(
    res.headers.get("location"),
    `${CANONICAL_HTTPS_ORIGIN}/api/instagram/connect`,
  );
  assert.equal(jar.setCalls.length, 0);
});

test("connect on canonical ngrok host avoids redirect loop, sets 30-min cookie, and redirects to Instagram", async () => {
  const jar = new MemoryCookieJar();
  const nowMs = 1_700_000_000_000;

  // Simulate ngrok forwarding: internal URL is http://localhost:3000, while
  // ngrok preserves Host and sets X-Forwarded-Proto: https.
  const req = new Request("http://localhost:3000/api/instagram/connect", {
    headers: {
      host: "EXAMPLE.NGROK-FREE.DEV",
      "x-forwarded-proto": "https",
    },
  });

  const res = await handleInstagramConnect(req, {
    appEnv: {
      APP_BASE_URL: CANONICAL_HTTPS_ORIGIN,
      INSTAGRAM_APP_ID: "app-id-123",
      INSTAGRAM_APP_SECRET: "app-secret-xyz",
    },
    cookieStore: jar,
    provider: new InstagramProvider(),
    now: () => nowMs,
  });

  assert.equal(res.status, 307);
  const location = res.headers.get("location");
  assert.ok(location);
  const authUrl = new URL(location);
  assert.equal(authUrl.origin, "https://www.instagram.com");
  assert.equal(authUrl.pathname, "/oauth/authorize");
  assert.equal(
    authUrl.searchParams.get("redirect_uri"),
    `${CANONICAL_HTTPS_ORIGIN}/api/instagram/callback`,
  );

  // Verify 30-minute cookie attributes on HTTPS canonical origin
  assert.equal(jar.setCalls.length, 1);
  const cookieCall = jar.setCalls[0];
  assert.equal(cookieCall.name, OAUTH_STATE_COOKIE);
  assert.equal(cookieCall.value, authUrl.searchParams.get("state"));
  assert.deepEqual(cookieCall.options, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: OAUTH_STATE_TTL_SECONDS,
    path: "/",
  });
});

test("connect sets secure: false when canonical APP_BASE_URL is HTTP localhost", async () => {
  const jar = new MemoryCookieJar();
  const req = new Request("http://localhost:3000/api/instagram/connect", {
    headers: { host: "localhost:3000" },
  });

  const res = await handleInstagramConnect(req, {
    appEnv: {
      APP_BASE_URL: "http://localhost:3000",
      INSTAGRAM_APP_ID: "app-id-123",
      INSTAGRAM_APP_SECRET: "app-secret-xyz",
    },
    cookieStore: jar,
    provider: new InstagramProvider(),
  });

  assert.equal(res.status, 307);
  assert.equal(jar.setCalls[0].options.secure, false);
  assert.equal(jar.setCalls[0].options.maxAge, 1800);
});

test("connect redirects to canonical /accounts?error=not_configured without setting cookie when credentials missing", async () => {
  const jar = new MemoryCookieJar();
  const req = new Request("http://localhost:3000/api/instagram/connect");

  const res = await handleInstagramConnect(req, {
    appEnv: {
      APP_BASE_URL: CANONICAL_HTTPS_ORIGIN,
      INSTAGRAM_APP_ID: undefined,
      INSTAGRAM_APP_SECRET: undefined,
    },
    cookieStore: jar,
  });

  assert.equal(res.status, 307);
  assert.equal(
    res.headers.get("location"),
    `${CANONICAL_HTTPS_ORIGIN}/accounts?error=not_configured`,
  );
  assert.equal(jar.setCalls.length, 0);
});

test("valid OAuth connect -> callback succeeds (including 662s MFA delay), uses consistent redirect_uri, and enforces one-time consumption", async () => {
  const jar = new MemoryCookieJar();
  let currentTime = 1_700_000_000_000;

  const connectReq = new Request(`${CANONICAL_HTTPS_ORIGIN}/api/instagram/connect`, {
    headers: { host: "example.ngrok-free.dev", "x-forwarded-proto": "https" },
  });
  const connectRes = await handleInstagramConnect(connectReq, {
    appEnv: {
      APP_BASE_URL: CANONICAL_HTTPS_ORIGIN,
      INSTAGRAM_APP_ID: "app-id-123",
      INSTAGRAM_APP_SECRET: "app-secret-xyz",
    },
    cookieStore: jar,
    provider: new InstagramProvider(),
    now: () => currentTime,
  });

  const authorizeUrl = new URL(connectRes.headers.get("location")!);
  const connectRedirectUri = authorizeUrl.searchParams.get("redirect_uri")!;
  const state = authorizeUrl.searchParams.get("state")!;

  // Advance clock by 662 seconds (interactive login + MFA) — still within 1800s TTL
  currentTime += 662_000;

  let callbackRedirectUri: string | undefined;
  let savedUsername: string | undefined;
  const spy = createSpyLogger();

  const callbackUrl = new URL(`${CANONICAL_HTTPS_ORIGIN}/api/instagram/callback`);
  callbackUrl.searchParams.set("code", "auth-code-secret-999");
  callbackUrl.searchParams.set("state", state);

  const callbackRes = await handleInstagramCallback(new Request(callbackUrl.toString()), {
    appEnv: {
      APP_BASE_URL: CANONICAL_HTTPS_ORIGIN,
      INSTAGRAM_SCOPES: "instagram_business_basic,instagram_business_manage_comments",
    },
    cookieStore: jar,
    provider: createFakeCallbackProvider({
      onExchangeCode: (_code, redirectUri) => {
        callbackRedirectUri = redirectUri;
      },
    }),
    logger: spy.logger,
    saveAccount: async (account) => {
      savedUsername = account.username;
    },
    now: () => currentTime,
  });

  assert.equal(callbackRes.status, 307);
  assert.equal(callbackRes.headers.get("location"), `${CANONICAL_HTTPS_ORIGIN}/accounts`);
  assert.equal(callbackRedirectUri, connectRedirectUri);
  assert.equal(savedUsername, "oauth.test.creator");
  assert.equal(jar.cookies.has(OAUTH_STATE_COOKIE), false);

  // Replay with the exact same callback URL fails because cookie was consumed
  const replayRes = await handleInstagramCallback(new Request(callbackUrl.toString()), {
    appEnv: {
      APP_BASE_URL: CANONICAL_HTTPS_ORIGIN,
      INSTAGRAM_SCOPES: "instagram_business_basic,instagram_business_manage_comments",
    },
    cookieStore: jar,
    provider: createFakeCallbackProvider(),
    logger: spy.logger,
    saveAccount: async () => {
      throw new Error("saveAccount must not run on replay");
    },
    now: () => currentTime,
  });

  assert.equal(replayRes.status, 307);
  assert.equal(
    replayRes.headers.get("location"),
    `${CANONICAL_HTTPS_ORIGIN}/accounts?error=invalid_state`,
  );
  const replayWarn = spy.entries.find((e) => e.level === "warn");
  assert.equal(replayWarn?.metadata?.reason, "missing_state_cookie");
});

test("callback logs sanitized diagnostics for missing_state_cookie, expired_state, state_mismatch, and missing_code without leaking secrets", async () => {
  const secretState = "a".repeat(48) + ".1700000000000";
  const wrongState = "b".repeat(48) + ".1700000000000";
  const secretCode = "super-secret-oauth-code-777";
  const secretAppSecret = "super-secret-app-secret-888";

  const scenarios: Array<{
    name: string;
    cookieValue: string | undefined;
    queryState: string | null;
    queryCode: string | null;
    nowMs: number;
    expectedReason: string;
  }> = [
    {
      name: "missing_state_cookie",
      cookieValue: undefined,
      queryState: secretState,
      queryCode: secretCode,
      nowMs: 1_700_000_010_000,
      expectedReason: "missing_state_cookie",
    },
    {
      name: "state_mismatch (different value)",
      cookieValue: secretState,
      queryState: wrongState,
      queryCode: secretCode,
      nowMs: 1_700_000_010_000,
      expectedReason: "state_mismatch",
    },
    {
      name: "state_mismatch (missing query state)",
      cookieValue: secretState,
      queryState: null,
      queryCode: secretCode,
      nowMs: 1_700_000_010_000,
      expectedReason: "state_mismatch",
    },
    {
      name: "expired_state (> 1800s)",
      cookieValue: secretState,
      queryState: secretState,
      queryCode: secretCode,
      nowMs: 1_700_000_000_000 + OAUTH_STATE_TTL_SECONDS * 1000 + 1,
      expectedReason: "expired_state",
    },
    {
      name: "missing_code (valid state, no code)",
      cookieValue: secretState,
      queryState: secretState,
      queryCode: null,
      nowMs: 1_700_000_010_000,
      expectedReason: "missing_code",
    },
  ];

  for (const scenario of scenarios) {
    const jar = new MemoryCookieJar();
    if (scenario.cookieValue) {
      jar.set(OAUTH_STATE_COOKIE, scenario.cookieValue, {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: OAUTH_STATE_TTL_SECONDS,
        path: "/",
      });
    }

    const spy = createSpyLogger();
    const callbackUrl = new URL(`${CANONICAL_HTTPS_ORIGIN}/api/instagram/callback`);
    if (scenario.queryCode !== null) {
      callbackUrl.searchParams.set("code", scenario.queryCode);
    }
    if (scenario.queryState !== null) {
      callbackUrl.searchParams.set("state", scenario.queryState);
    }

    const res = await handleInstagramCallback(new Request(callbackUrl.toString()), {
      appEnv: {
        APP_BASE_URL: CANONICAL_HTTPS_ORIGIN,
        INSTAGRAM_SCOPES: "instagram_business_basic,instagram_business_manage_comments",
      },
      cookieStore: jar,
      provider: createFakeCallbackProvider(),
      logger: spy.logger,
      saveAccount: async () => {
        throw new Error(`saveAccount must not run for ${scenario.name}`);
      },
      now: () => scenario.nowMs,
    });

    assert.equal(res.status, 307, scenario.name);
    assert.equal(
      res.headers.get("location"),
      `${CANONICAL_HTTPS_ORIGIN}/accounts?error=invalid_state`,
      scenario.name,
    );
    // Cookie is always consumed immediately even when validation fails
    assert.equal(jar.cookies.has(OAUTH_STATE_COOKIE), false, scenario.name);

    assert.equal(spy.entries.length, 1, scenario.name);
    const log = spy.entries[0];
    assert.equal(log.level, "warn", scenario.name);
    assert.equal(log.category, "auth", scenario.name);
    assert.equal(log.metadata?.reason, scenario.expectedReason, scenario.name);

    const serialized = JSON.stringify(log);
    assert.equal(serialized.includes(secretState), false, `${scenario.name}: leaked cookie state`);
    assert.equal(serialized.includes(wrongState), false, `${scenario.name}: leaked query state`);
    assert.equal(serialized.includes(secretCode), false, `${scenario.name}: leaked code`);
    assert.equal(serialized.includes(secretAppSecret), false, `${scenario.name}: leaked app secret`);
    assert.equal(serialized.includes("ig-short-lived"), false, `${scenario.name}: leaked token`);
    assert.equal(serialized.includes("ig-long-lived"), false, `${scenario.name}: leaked token`);
  }
});
