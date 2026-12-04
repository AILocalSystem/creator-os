/**
 * Isolated test runner for Creator OS.
 *
 * Loads `.env` (if present) for non-DB test config, forces `DATABASE_URL` to
 * `file:./test.db`, resets and migrates `prisma/test.db`, and executes `tsx --test`
 * sequentially so `prisma/dev.db` is never touched.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const envPath = path.join(rootDir, ".env");
const prismaDir = path.join(rootDir, "prisma");
const testDbArtifacts = [
  "test.db",
  "test.db-journal",
  "test.db-wal",
  "test.db-shm",
];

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

function resetTestDatabase(): void {
  for (const filename of testDbArtifacts) {
    const target = path.join(prismaDir, filename);
    if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true });
    }
  }
}

function main(): void {
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envPath);
  }

  // Always isolate tests away from prisma/dev.db regardless of .env contents.
  const testEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "test",
    CREATOR_OS_TEST_DB: "1",
    DATABASE_URL: "file:./test.db",
    TOKEN_ENCRYPTION_KEY:
      process.env.TOKEN_ENCRYPTION_KEY || "test-encryption-key-not-for-production",
  };

  resetTestDatabase();

  const prismaCli = path.join(rootDir, "node_modules", "prisma", "build", "index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    cwd: rootDir,
    env: testEnv,
    stdio: "inherit",
  });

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
