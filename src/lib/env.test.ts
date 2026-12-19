import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isNextBuildPhase,
  isStrictProductionRuntime,
  isTestEnvironment,
  parseEnv,
} from "./env";

function makeValidProdEnv(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    NODE_ENV: "production",
    DATABASE_URL: "file:/data/creator-os.db",
    AI_PROVIDER: "google",
    GEMINI_API_KEY: "valid-gemini-key-placeholder-for-unit-test",
    INSTAGRAM_APP_ID: "1234567890",
    INSTAGRAM_APP_SECRET: "ig-app-secret-placeholder-value",
    APP_BASE_URL: "https://creator.example.com",
    TOKEN_ENCRYPTION_KEY: "a".repeat(32),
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

test("parseEnv strictProduction accepts valid HTTPS + strong key + persistent SQLite config", () => {
  const parsed = parseEnv(makeValidProdEnv(), { strictProduction: true, argv: [] });
  assert.equal(parsed.APP_BASE_URL, "https://creator.example.com");
  assert.equal(parsed.DATABASE_URL, "file:/data/creator-os.db");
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
          TOKEN_ENCRYPTION_KEY: "replace-with-a-random-32-byte-hex-secret",
        }),
        { strictProduction: true, argv: [] }
      ),
    /placeholder/
  );

  assert.throws(
    () =>
      parseEnv(makeValidProdEnv({ INSTAGRAM_APP_SECRET: "" }), {
        strictProduction: true,
        argv: [],
      }),
    /INSTAGRAM_APP_SECRET/
  );

  assert.throws(
    () =>
      parseEnv(makeValidProdEnv({ GEMINI_API_KEY: "" }), {
        strictProduction: true,
        argv: [],
      }),
    /GEMINI_API_KEY/
  );
});

test("parseEnv strictProduction enforces HTTPS non-localhost APP_BASE_URL and persistent SQLite DATABASE_URL", () => {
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
    "file::memory:",
    "file:./test.db",
    "file:./test.db?connection_limit=1",
    "postgresql://user:pass@host/db",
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

test("test mode isolates dev.db back to test.db", () => {
  const parsed = parseEnv(
    { NODE_ENV: "test", DATABASE_URL: "file:./dev.db" },
    { strictProduction: false, argv: [] }
  );
  assert.equal(parsed.DATABASE_URL, "file:./test.db");
});
