/**
 * Pre-flight validation script for production startups and deployment checks.
 * Validates required secrets, HTTPS APP_BASE_URL, and persistent SQLite path
 * without logging any secret values.
 */
import { parseEnv } from "@/lib/env";

function main(): void {
  const parsed = parseEnv(
    { ...process.env, NODE_ENV: "production" },
    { strictProduction: true, argv: [] }
  );
  const origin = new URL(parsed.APP_BASE_URL).origin;
  console.log(
    `[env:check:prod] OK (provider=${parsed.AI_PROVIDER}, origin=${origin}, persistentDb=sqlite)`
  );
}

main();
