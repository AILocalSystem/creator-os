import { test } from "node:test";
import assert from "node:assert/strict";
import { hashOwnerPassword } from "./auth/password";
import {
  isNextBuildPhase,
  isPostgresUrl,
  isStrictProductionRuntime,
  isTestEnvironment,
  parseEnv,
} from "./env";

const VALID_TEST_PASSWORD_HASH = hashOwnerPassword("correct-horse-battery-staple");

function makeValidProdEnv(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://user:pass@ep-example.neon.tech/creator_os?sslmode=require",
    DIRECT_URL: "postgresql://user:pass@ep-example-direct.neon.tech/creator_os?sslmode=require",
    AI_PROVIDER: "google",
    GEMINI_API_KEY: "valid-gemini-key-placeholder-for-unit-test",
    INSTAGRAM_APP_ID: "1234567890",
    INSTAGRAM_APP_SECRET: "ig-app-secret-placeholder-value",
    APP_BASE_URL: "https://creator.example.com",
    TOKEN_ENCRYPTION_KEY: "a".repeat(32),
    OWNER_USERNAME: "owner",
    OWNER_PASSWORD_HASH: VALID_TEST_PASSWORD_HASH,
    AUTH_SESSION_SECRET: "b".repeat(32),
    ...overrides,
  };
}

test("isStrictProductionRuntime stays false during tests and next build phase", () => {
  assert.equal(isTestEnvironment({ NODE_ENV: "test" }, []), true);
  assert.equal(isNextBuildPhase({ NEXT_PHASE: "phase-production-build" }), true);
  assert.equal(
    isStrictProductionRuntime(
      { NODE_ENV: "production", NEXT_PHASE: "phase-production-build" },
      []
    ),
    false
  );
  assert.equal(
    isStrictProductionRuntime({ NODE_ENV: "production" }, ["node", "--test"]),
    false
  );
  assert.equal(isStrictProductionRuntime({ NODE_ENV: "production" }, ["node"]), true);
});

test("parseEnv strictProduction accepts valid HTTPS + strong secrets + PostgreSQL + owner auth", () => {
  const parsed = parseEnv(makeValidProdEnv(), { strictProduction: true, argv: [] });
  assert.equal(parsed.APP_BASE_URL, "https://creator.example.com");
  assert.equal(isPostgresUrl(parsed.DATABASE_URL), true);
  assert.equal(parsed.OWNER_USERNAME, "owner");
});

test("parseEnv strictProduction rejects missing/weak/placeholder secrets without echoing values", () => {
  const secretAttempt = "too-short-secret-value-123";
  assert.throws(
    () =>
      parseEnv(makeValidProdEnv({ TOKEN_ENCRYPTION_KEY: secretAttempt }), {
        strictProduction: true,
        argv: [],
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.ok(err.message.includes("TOKEN_ENCRYPTION_KEY"));
      assert.equal(err.message.includes(secretAttempt), false);
      return true;
    }
  );

  assert.throws(
    () =>
      parseEnv(
        makeValidProdEnv({
          AUTH_SESSION_SECRET: "replace-with-a-random-32-byte-hex-secret",
        }),
        { strictProduction: true, argv: [] }
      ),
    /AUTH_SESSION_SECRET/
  );

  assert.throws(
    () =>
      parseEnv(makeValidProdEnv({ OWNER_PASSWORD_HASH: "plaintext-password" }), {
        strictProduction: true,
        argv: [],
      }),
    /OWNER_PASSWORD_HASH/
  );

  assert.throws(
    () =>
      parseEnv(makeValidProdEnv({ OWNER_USERNAME: "" }), {
        strictProduction: true,
        argv: [],
      }),
    /OWNER_USERNAME/
  );
});

test("parseEnv strictProduction enforces HTTPS non-localhost APP_BASE_URL and PostgreSQL DATABASE_URL", () => {
  for (const badUrl of [
    "http://creator.example.com",
    "https://localhost:3000",
    "https://127.0.0.1:3000",
    "https://[::1]:3000",
    "https://creator.example.com/?foo=bar",
  ]) {
    assert.throws(
      () =>
        parseEnv(makeValidProdEnv({ APP_BASE_URL: badUrl }), {
          strictProduction: true,
          argv: [],
        }),
      /APP_BASE_URL/
    );
  }

  for (const badDb of [
    "file:./dev.db",
    "file:./test.db",
    "file::memory:",
    "mysql://user:pass@host/db",
  ]) {
    assert.throws(
      () =>
        parseEnv(makeValidProdEnv({ DATABASE_URL: badDb }), {
          strictProduction: true,
          argv: [],
        }),
      /DATABASE_URL/
    );
  }
});

test("test mode falls back away from SQLite file:./dev.db to PostgreSQL test URL", () => {
  const parsed = parseEnv(
    { NODE_ENV: "test", DATABASE_URL: "file:./dev.db" },
    { strictProduction: false, argv: [] }
  );
  assert.equal(isPostgresUrl(parsed.DATABASE_URL), true);
});
