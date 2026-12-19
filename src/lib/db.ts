import { PrismaClient } from "@prisma/client";
import { isStrictProductionRuntime, resolveDatabaseUrl } from "@/lib/env";

const DEFAULT_SQLITE_BUSY_TIMEOUT_MS = 5000;

export interface SqlitePragmaConfigResult {
  journalMode: string | null;
  busyTimeoutMs: number | null;
  synchronous: string | null;
  walApplied: boolean;
}

/**
 * Applies Option A1 SQLite pragmas (`WAL`, `synchronous=NORMAL`, `busy_timeout`,
 * `foreign_keys=ON`). Only runs automatically in strict production runtime
 * unless invoked explicitly by tests.
 */
export async function configureSqlitePragmas(
  client: PrismaClient,
  options: { walMode?: boolean; busyTimeoutMs?: number } = {}
): Promise<SqlitePragmaConfigResult> {
  const walMode = options.walMode ?? true;
  const busyTimeoutMs = options.busyTimeoutMs ?? DEFAULT_SQLITE_BUSY_TIMEOUT_MS;

  await client.$queryRawUnsafe(`PRAGMA busy_timeout = ${Math.max(1000, Math.trunc(busyTimeoutMs))};`);
  await client.$executeRawUnsafe("PRAGMA foreign_keys = ON;");

  let journalMode: string | null = null;
  let synchronous: string | null = null;
  let walApplied = false;

  if (walMode) {
    const modeRows = await client.$queryRawUnsafe<Array<{ journal_mode?: string }>>(
      "PRAGMA journal_mode = WAL;"
    );
    journalMode = modeRows[0]?.journal_mode ?? null;
    walApplied = journalMode?.toLowerCase() === "wal";
    await client.$executeRawUnsafe("PRAGMA synchronous = NORMAL;");
    const syncRows = await client.$queryRawUnsafe<Array<{ synchronous?: number | bigint }>>(
      "PRAGMA synchronous;"
    );
    synchronous =
      syncRows[0]?.synchronous !== undefined ? String(syncRows[0].synchronous) : null;
  }

  const timeoutRows = await client.$queryRawUnsafe<Array<{ timeout?: number | bigint }>>(
    "PRAGMA busy_timeout;"
  );
  const actualTimeout =
    timeoutRows[0]?.timeout !== undefined ? Number(timeoutRows[0].timeout) : null;

  return {
    journalMode,
    busyTimeoutMs: actualTimeout,
    synchronous,
    walApplied,
  };
}

// ponytail: standard Next.js dev-mode singleton to survive hot-reload without
// exhausting SQLite connections.
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  sqliteConfigured?: Promise<SqlitePragmaConfigResult | null>;
};

export const db =
  globalForPrisma.prisma ?? new PrismaClient({ datasourceUrl: resolveDatabaseUrl() });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}

/**
 * Ensures SQLite WAL mode and busy_timeout are configured once per server
 * process, strictly guarded to production runtime (never test/build/dev).
 */
export function ensureProductionSqliteConfigured(): Promise<SqlitePragmaConfigResult | null> {
  if (!isStrictProductionRuntime() || !resolveDatabaseUrl().startsWith("file:")) {
    return Promise.resolve(null);
  }
  if (!globalForPrisma.sqliteConfigured) {
    globalForPrisma.sqliteConfigured = configureSqlitePragmas(db, {
      walMode: true,
      busyTimeoutMs: DEFAULT_SQLITE_BUSY_TIMEOUT_MS,
    });
  }
  return globalForPrisma.sqliteConfigured;
}
