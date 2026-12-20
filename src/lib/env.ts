import { z } from "zod";

const KNOWN_PLACEHOLDER_SECRETS = new Set([
  "replace-with-a-random-32-byte-hex-secret",
  "test-encryption-key-not-for-production",
  "ci-test-encryption-key-not-for-production-use",
  "test-auth-session-secret-not-for-production",
  "ci-test-auth-session-secret-not-for-production-use",
  "changeme",
  "secret",
]);

const MIN_PRODUCTION_SECRET_LENGTH = 32;

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().optional(),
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
  // Stage 9B single-owner authentication configuration.
  OWNER_USERNAME: z.string().optional(),
  OWNER_PASSWORD_HASH: z.string().optional(),
  AUTH_SESSION_SECRET: z.string().optional(),
});

export type CreatorOsEnv = z.infer<typeof envSchema>;

const TEST_POSTGRES_FALLBACK_URL =
  "postgresql://postgres:postgres@localhost:5432/creator_os_test";

export function isPostgresUrl(databaseUrl: string): boolean {
  const lower = databaseUrl.trim().toLowerCase();
  return lower.startsWith("postgresql://") || lower.startsWith("postgres://");
}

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

function validateSecret(
  value: string | undefined,
  name: string,
  errors: string[]
): void {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    errors.push(`${name} is required in production.`);
  } else if (KNOWN_PLACEHOLDER_SECRETS.has(trimmed.toLowerCase())) {
    errors.push(`${name} cannot use a placeholder or test value in production.`);
  } else if (trimmed.length < MIN_PRODUCTION_SECRET_LENGTH) {
    errors.push(
      `${name} must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production.`
    );
  }
}

/**
 * Validates production-only security, PostgreSQL persistence, owner auth,
 * and HTTPS requirements without ever echoing secret values in thrown errors.
 */
export function validateProductionEnv(parsed: CreatorOsEnv): string[] {
  const errors: string[] = [];

  if (!isPostgresUrl(parsed.DATABASE_URL)) {
    errors.push(
      "DATABASE_URL must be a valid postgresql:// or postgres:// URL in production."
    );
  }

  if (parsed.DIRECT_URL?.trim() && !isPostgresUrl(parsed.DIRECT_URL)) {
    errors.push(
      "DIRECT_URL must be a valid postgresql:// or postgres:// URL when provided."
    );
  }

  validateSecret(parsed.TOKEN_ENCRYPTION_KEY, "TOKEN_ENCRYPTION_KEY", errors);
  validateSecret(parsed.AUTH_SESSION_SECRET, "AUTH_SESSION_SECRET", errors);

  if (!parsed.OWNER_USERNAME?.trim()) {
    errors.push("OWNER_USERNAME is required in production.");
  }
  const passwordHash = parsed.OWNER_PASSWORD_HASH?.trim() ?? "";
  const hashParts = passwordHash.split("$");
  const validScryptFormat =
    hashParts.length === 6 &&
    hashParts[0] === "scrypt" &&
    Number.isInteger(Number(hashParts[1])) &&
    Number(hashParts[1]) >= 1024 &&
    Number.isInteger(Number(hashParts[2])) &&
    Number(hashParts[2]) >= 1 &&
    Number.isInteger(Number(hashParts[3])) &&
    Number(hashParts[3]) >= 1 &&
    Boolean(hashParts[4]) &&
    Boolean(hashParts[5]);
  if (!passwordHash) {
    errors.push("OWNER_PASSWORD_HASH is required in production.");
  } else if (!validScryptFormat) {
    errors.push(
      "OWNER_PASSWORD_HASH must be a valid scrypt hash generated with scripts/hash-owner-password.ts."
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
  const inBuild = isNextBuildPhase(rawEnv);
  const normalizedRaw = inTest
    ? {
        ...rawEnv,
        DATABASE_URL:
          rawEnv.TEST_DATABASE_URL ||
          (rawEnv.DATABASE_URL && isPostgresUrl(rawEnv.DATABASE_URL)
            ? rawEnv.DATABASE_URL
            : TEST_POSTGRES_FALLBACK_URL),
        DIRECT_URL:
          rawEnv.TEST_DIRECT_URL ||
          rawEnv.DIRECT_URL ||
          rawEnv.TEST_DATABASE_URL ||
          TEST_POSTGRES_FALLBACK_URL,
        TOKEN_ENCRYPTION_KEY:
          rawEnv.TOKEN_ENCRYPTION_KEY || "test-encryption-key-not-for-production",
        AUTH_SESSION_SECRET:
          rawEnv.AUTH_SESSION_SECRET || "test-auth-session-secret-not-for-production",
      }
    : inBuild && (!rawEnv.DATABASE_URL || !isPostgresUrl(rawEnv.DATABASE_URL))
      ? {
          ...rawEnv,
          DATABASE_URL: TEST_POSTGRES_FALLBACK_URL,
          DIRECT_URL: rawEnv.DIRECT_URL || TEST_POSTGRES_FALLBACK_URL,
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

export function resolveDatabaseUrl(): string {
  return env.DATABASE_URL;
}
