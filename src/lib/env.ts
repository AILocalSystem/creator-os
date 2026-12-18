import path from "node:path";
import { z } from "zod";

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

const TEST_DB_URL = "file:./test.db";

export function isTestEnvironment(): boolean {
  return (
    process.env.NODE_ENV === "test" ||
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.env.CREATOR_OS_TEST_DB === "1" ||
    process.argv.includes("--test")
  );
}

function resolveSqliteFilePath(databaseUrl: string): string {
  const relativePath = databaseUrl.slice("file:".length);
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), "prisma", relativePath);
}

function isDevSqliteUrl(databaseUrl: string): boolean {
  if (!databaseUrl.startsWith("file:")) return false;
  return path.basename(resolveSqliteFilePath(databaseUrl)).toLowerCase() === "dev.db";
}

const rawEnv = isTestEnvironment()
  ? {
      ...process.env,
      DATABASE_URL:
        !process.env.DATABASE_URL || isDevSqliteUrl(process.env.DATABASE_URL)
          ? TEST_DB_URL
          : process.env.DATABASE_URL,
      TOKEN_ENCRYPTION_KEY:
        process.env.TOKEN_ENCRYPTION_KEY || "test-encryption-key-not-for-production",
    }
  : process.env;

export const env = envSchema.parse(rawEnv);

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

