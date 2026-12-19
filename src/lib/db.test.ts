import { test } from "node:test";
import assert from "node:assert/strict";
import {
  configureSqlitePragmas,
  db,
  ensureProductionSqliteConfigured,
} from "./db";

test("configureSqlitePragmas applies WAL mode and busy_timeout cleanly on SQLite, while production guard skips test runs", async () => {
  const guarded = await ensureProductionSqliteConfigured();
  assert.equal(guarded, null);

  try {
    const result = await configureSqlitePragmas(db, {
      walMode: true,
      busyTimeoutMs: 5000,
    });
    assert.equal(result.walApplied, true);
    assert.equal(result.journalMode?.toLowerCase(), "wal");
    assert.equal(result.busyTimeoutMs, 5000);
  } finally {
    await db.$queryRawUnsafe("PRAGMA journal_mode = DELETE;");
  }
});
