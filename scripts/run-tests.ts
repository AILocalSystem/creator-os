/**
 * PostgreSQL test runner for Creator OS.
 *
 * Applies PostgreSQL Prisma migrations (`prisma migrate deploy`) against
 * `TEST_DATABASE_URL` (or `DATABASE_URL` if it is a PostgreSQL URL), then runs
 * `tsx --test --test-concurrency=1` sequentially so tests never interfere.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isPostgresUrl } from "../src/lib/env";

const rootDir = process.cwd();
const envPath = path.join(rootDir, ".env");

function collectTestFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTestFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
      files.push(path.relative(rootDir, fullPath));
    }
  }
  return files.sort();
}

function main(): void {
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envPath);
  }

  const candidateUrl =
    process.env.TEST_DATABASE_URL?.trim() ||
    (process.env.DATABASE_URL && isPostgresUrl(process.env.DATABASE_URL)
      ? process.env.DATABASE_URL.trim()
      : "");

  const effectiveDbUrl =
    candidateUrl || "postgresql://postgres:postgres@localhost:5432/creator_os_test";
  const effectiveDirectUrl =
    process.env.TEST_DIRECT_URL?.trim() ||
    (process.env.DIRECT_URL && isPostgresUrl(process.env.DIRECT_URL)
      ? process.env.DIRECT_URL.trim()
      : effectiveDbUrl);

  const testEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "test",
    CREATOR_OS_TEST_DB: "1",
    DATABASE_URL: effectiveDbUrl,
    DIRECT_URL: effectiveDirectUrl,
    TOKEN_ENCRYPTION_KEY:
      process.env.TOKEN_ENCRYPTION_KEY || "test-encryption-key-not-for-production",
    AUTH_SESSION_SECRET:
      process.env.AUTH_SESSION_SECRET || "test-auth-session-secret-not-for-production",
  };

  if (candidateUrl) {
    const prismaCli = path.join(rootDir, "node_modules", "prisma", "build", "index.js");
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
      cwd: rootDir,
      env: testEnv,
      stdio: "inherit",
    });
  } else {
    console.log(
      "Note: TEST_DATABASE_URL / PostgreSQL DATABASE_URL not set; skipping `prisma migrate deploy`."
    );
  }

  const requestedTargets = process.argv.slice(2).filter((arg) => arg !== "--");
  const testTargets =
    requestedTargets.length > 0 ? requestedTargets : collectTestFiles(path.join(rootDir, "src"));

  if (testTargets.length === 0) {
    throw new Error("No *.test.ts files found under src/");
  }

  const tsxCli = path.join(rootDir, "node_modules", "tsx", "dist", "cli.mjs");
  execFileSync(process.execPath, [tsxCli, "--test", "--test-concurrency=1", ...testTargets], {
    cwd: rootDir,
    env: testEnv,
    stdio: "inherit",
  });
}

main();
