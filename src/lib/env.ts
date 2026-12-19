import path from "node:path";
import { z } from "zod";

const KNOWN_PLACEHOLDER_SECRETS = new Set([
  "replace-with-a-random-32-byte-hex-secret",
  "test-encryption-key-not-for-production",
  "ci-test-encryption-key-not-for-production-use",
  "changeme",
  "secret",
]);

const MIN_PRODUCTION_TOKEN_KEY_LENGTH = 32;

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  // google (Gemini) is the active provider — see get-provider.ts. anthropic
  // stays supported (explicit/configurable) but isn't required for normal
  // operation.
  AI_PROVIDER: z.enum(["openai", "anthropic", "google"]).default("google"),
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  // gemini-2.5-flash-lite was the originally-requested model but is no
  // longer available to new API keys as of this Gemini account (confirmed
  // via the API's own 404 message, which names this as the replacement).
  // Still the smallest/cheapest flash-lite tier, just the current generation.
  GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  INSTAGRAM_APP_ID: z.string().optional(),
  INSTAGRAM_APP_SECRET: z.string().optional(),
  // Verified current (Dec 2026): Instagram API with Instagram Login, scopes
  // for reading content, comments, and insights (no publish, no messaging).
  // graph.instagram.com's latest stable version.
  INSTAGRAM_API_VERSION: z.string().min(1).default("v26.0"),
  INSTAGRAM_SCOPES: z
    .string()
    .min(1)
    .default(
      "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_insights"
    ),
  INSTAGRAM_INITIAL_CONTENT_LIMIT: z.coerce.number().int().positive().default(10),
  INSTAGRAM_INITIAL_COMMENTS_LIMIT: z.coerce.number().int().positive().default(50),
  APP_BASE_URL: z.string().min(1).default("http://localhost:3000"),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
});

export type CreatorOsEnv = z.infer<typeof envSchema>;

const TEST_DB_URL = "file:./test.db";

export function isTestEnvironment(
  rawEnv: Record<string, string | undefined> = process.env,
  argv: readonly string[] = process.argv
): boolean {
  return (
    rawEnv.NODE_ENV === "test" ||
    Boolean(rawEnv.NODE_TEST_CONTEXT) ||
    rawEnv.CREATOR_OS_TEST_DB === "1" ||
    argv.includes("--test")
  );
}

export function isNextBuildPhase(
  rawEnv: Record<string, string | undefined> = process.env
): boolean {
  return rawEnv.NEXT_PHASE === "phase-production-build";
}

export function isStrictProductionRuntime(
  rawEnv: Record<string, string | undefined> = process.env,
  argv: readonly string[] = process.argv
): boolean {
  return (
    rawEnv.NODE_ENV === "production" &&
    !isTestEnvironment(rawEnv, argv) &&
    !isNextBuildPhase(rawEnv)
  );
}

function resolveSqliteFilePath(databaseUrl: string): string {
  const withoutScheme = databaseUrl.slice("file:".length);
  const pathPart = withoutScheme.split(/[?#]/)[0] ?? "";
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), "prisma", pathPart);
}

function isDevSqliteUrl(databaseUrl: string): boolean {
  if (!databaseUrl.startsWith("file:")) return false;
  return path.basename(resolveSqliteFilePath(databaseUrl)).toLowerCase() === "dev.db";
}

function isTestSqliteUrl(databaseUrl: string): boolean {
  if (!databaseUrl.startsWith("file:")) return false;
  return path.basename(resolveSqliteFilePath(databaseUrl)).toLowerCase() === "test.db";
}

/**
 * Validates production-only security, persistence, and HTTPS requirements
 * without ever echoing secret values in thrown errors.
 */
export function validateProductionEnv(parsed: CreatorOsEnv): string[] {
  const errors: string[] = [];

  if (!parsed.DATABASE_URL.startsWith("file:")) {
    errors.push(
      "DATABASE_URL must be a persistent SQLite file: URL in production (Option A1)."
    );
  } else {
    const dbTarget = parsed.DATABASE_URL.slice("file:".length).trim();
    if (!dbTarget || dbTarget === ":memory:" || dbTarget.includes("mode=memory")) {
      errors.push("DATABASE_URL cannot use an in-memory SQLite database in production.");
    } else if (isTestSqliteUrl(parsed.DATABASE_URL)) {
      errors.push("DATABASE_URL cannot point to test.db in production.");
    }
  }

  const tokenKey = parsed.TOKEN_ENCRYPTION_KEY?.trim() ?? "";
  if (!tokenKey) {
    errors.push("TOKEN_ENCRYPTION_KEY is required in production.");
  } else if (KNOWN_PLACEHOLDER_SECRETS.has(tokenKey.toLowerCase())) {
    errors.push("TOKEN_ENCRYPTION_KEY cannot use a placeholder or test value in production.");
  } else if (tokenKey.length < MIN_PRODUCTION_TOKEN_KEY_LENGTH) {
    errors.push(
      `TOKEN_ENCRYPTION_KEY must be at least ${MIN_PRODUCTION_TOKEN_KEY_LENGTH} characters in production.`
    );
  }

  if (!parsed.INSTAGRAM_APP_ID?.trim()) {
    errors.push("INSTAGRAM_APP_ID is required in production.");
  }
  if (!parsed.INSTAGRAM_APP_SECRET?.trim()) {
    errors.push("INSTAGRAM_APP_SECRET is required in production.");
  }

  if (parsed.AI_PROVIDER === "google" && !parsed.GEMINI_API_KEY?.trim()) {
    errors.push("GEMINI_API_KEY is required in production when AI_PROVIDER=google.");
  } else if (parsed.AI_PROVIDER === "anthropic" && !parsed.ANTHROPIC_API_KEY?.trim()) {
    errors.push("ANTHROPIC_API_KEY is required in production when AI_PROVIDER=anthropic.");
  } else if (parsed.AI_PROVIDER === "openai" && !parsed.OPENAI_API_KEY?.trim()) {
    errors.push("OPENAI_API_KEY is required in production when AI_PROVIDER=openai.");
  }

  try {
    const appUrl = new URL(parsed.APP_BASE_URL.trim());
    if (appUrl.protocol !== "https:") {
      errors.push("APP_BASE_URL must use https:// in production.");
    }
    const host = appUrl.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1") {
      errors.push("APP_BASE_URL cannot point to localhost or a loopback address in production.");
    }
    if (appUrl.search || appUrl.hash) {
      errors.push("APP_BASE_URL must be a clean origin without query parameters or fragments.");
    }
  } catch {
    errors.push("APP_BASE_URL must be a valid https:// URL in production.");
  }

  return errors;
}

export function parseEnv(
  rawEnv: Record<string, string | undefined>,
  options: { strictProduction?: boolean; argv?: readonly string[] } = {}
): CreatorOsEnv {
  const argv = options.argv ?? process.argv;
  const inTest = isTestEnvironment(rawEnv, argv);
  const normalizedRaw = inTest
    ? {
        ...rawEnv,
        DATABASE_URL:
          !rawEnv.DATABASE_URL || isDevSqliteUrl(rawEnv.DATABASE_URL)
            ? TEST_DB_URL
            : rawEnv.DATABASE_URL,
        TOKEN_ENCRYPTION_KEY:
          rawEnv.TOKEN_ENCRYPTION_KEY || "test-encryption-key-not-for-production",
      }
    : rawEnv;

  const parsed = envSchema.parse(normalizedRaw);
  const strictProduction =
    options.strictProduction ?? isStrictProductionRuntime(rawEnv, argv);

  if (strictProduction) {
    const prodErrors = validateProductionEnv(parsed);
    if (prodErrors.length > 0) {
      throw new Error(
        `Invalid production environment configuration:\n- ${prodErrors.join("\n- ")}`
      );
    }
  }

  return parsed;
}

export const env = parseEnv(process.env);

// Prisma Client resolves relative "file:" SQLite URLs against the generated
// client's own folder (node_modules/.prisma/client) by default — a known
// Prisma gotcha. The Prisma CLI (migrate/generate), on the other hand,
// resolves the same relative URL against schema.prisma's own directory
// (prisma/). To keep both pointed at the exact same physical file, this
// mirrors the CLI's convention rather than using cwd directly.
export function resolveDatabaseUrl(): string {
  let databaseUrl = env.DATABASE_URL;
  if (isTestEnvironment() && isDevSqliteUrl(databaseUrl)) {
    databaseUrl = TEST_DB_URL;
  }
  if (!databaseUrl.startsWith("file:")) return databaseUrl;
  return "file:" + resolveSqliteFilePath(databaseUrl);
}

