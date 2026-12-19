/**
 * Next.js server startup hook: runs strict production environment verification
 * and initializes Option A1 SQLite WAL + busy_timeout pragmas before serving requests.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const [{ env, isStrictProductionRuntime, resolveDatabaseUrl }, { ensureProductionSqliteConfigured }] =
    await Promise.all([import("@/lib/env"), import("@/lib/db")]);

  if (!isStrictProductionRuntime()) return;

  // Access env to guarantee production schema + secret validation ran at startup.
  void env.APP_BASE_URL;

  const pragmaResult = await ensureProductionSqliteConfigured();
  if (pragmaResult && !pragmaResult.walApplied) {
    throw new Error(
      `Expected SQLite WAL mode in production, received journal_mode=${pragmaResult.journalMode ?? "unknown"}.`
    );
  }
  if (!resolveDatabaseUrl().startsWith("file:")) {
    throw new Error("Expected persistent SQLite file: database URL in production.");
  }
}
