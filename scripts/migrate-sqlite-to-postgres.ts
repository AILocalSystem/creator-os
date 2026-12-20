/**
 * Repeatable, idempotent SQLite-to-PostgreSQL data migration utility.
 *
 * Reads an isolated SQLite copy in READ-ONLY mode using Node.js 24's built-in
 * `node:sqlite` module and imports rows into PostgreSQL via Prisma in strict
 * foreign-key topological order (with a two-pass update for self-referencing
 * `Interaction.parentInteractionId`).
 *
 * Usage:
 *   DATABASE_URL="postgresql://..." DIRECT_URL="postgresql://..." \
 *     npx tsx scripts/migrate-sqlite-to-postgres.ts --sqlite /path/to/dev-copy.db
 *
 * Optional flags:
 *   --dry-run        Validate source counts and relationships without writing to Postgres.
 *   --verify-tokens  Confirm encrypted Account.accessTokenRef values decrypt with
 *                    TOKEN_ENCRYPTION_KEY (never prints token contents).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";
import { isPostgresUrl } from "../src/lib/env";
import { decryptToken } from "../src/lib/social/token-crypto";

interface SqliteStatement {
  get: (...params: unknown[]) => unknown;
  all: (...params: unknown[]) => unknown[];
}

interface SqliteDatabase {
  prepare: (sql: string) => SqliteStatement;
  close: () => void;
}

const requireNode = createRequire(import.meta.url);
const { DatabaseSync } = requireNode("node:sqlite") as {
  DatabaseSync: new (filePath: string, options?: { readOnly?: boolean }) => SqliteDatabase;
};

interface TableSpec {
  sqliteTable: string;
  prismaModel: keyof PrismaClient;
  dateColumns?: readonly string[];
  booleanColumns?: readonly string[];
}

// Strict FK topological order.
const TABLE_SPECS: readonly TableSpec[] = [
  { sqliteTable: "Account", prismaModel: "account", dateColumns: ["tokenExpiresAt", "createdAt", "updatedAt"] },
  { sqliteTable: "MasterContent", prismaModel: "masterContent", dateColumns: ["plannedFor", "reviewedAt", "createdAt", "updatedAt"] },
  { sqliteTable: "Content", prismaModel: "content", dateColumns: ["publishedAt", "lastInsightsSyncAt", "createdAt", "updatedAt"], booleanColumns: ["isStandalone"] },
  { sqliteTable: "AudienceMember", prismaModel: "audienceMember", dateColumns: ["firstInteractionAt", "lastInteractionAt", "createdAt", "updatedAt"] },
  { sqliteTable: "Conversation", prismaModel: "conversation", dateColumns: ["lastMessageAt", "createdAt", "updatedAt"] },
  { sqliteTable: "SyncRun", prismaModel: "syncRun", dateColumns: ["startedAt", "finishedAt"] },
  // Interaction is inserted with parentInteractionId=null first, then updated in pass 2.
  { sqliteTable: "Interaction", prismaModel: "interaction", dateColumns: ["publishedAt", "createdAt", "updatedAt"] },
  { sqliteTable: "CommentAnalysis", prismaModel: "commentAnalysis", dateColumns: ["analyzedAt"], booleanColumns: ["contentSignal", "businessSignal", "communitySignal", "requiresReply", "requiresHumanReview"] },
  { sqliteTable: "ContentOpportunity", prismaModel: "contentOpportunity", dateColumns: ["createdAt", "updatedAt"] },
  { sqliteTable: "TopicCluster", prismaModel: "topicCluster", dateColumns: ["createdAt", "updatedAt"] },
  { sqliteTable: "ClusterMember", prismaModel: "clusterMember", dateColumns: ["createdAt"] },
  { sqliteTable: "Lead", prismaModel: "lead", dateColumns: ["createdAt", "updatedAt"] },
  { sqliteTable: "CommunityMember", prismaModel: "communityMember", dateColumns: ["computedAt"] },
  { sqliteTable: "Notification", prismaModel: "notification", dateColumns: ["createdAt"], booleanColumns: ["read"] },
  { sqliteTable: "ContentPillar", prismaModel: "contentPillar", dateColumns: ["createdAt"] },
  { sqliteTable: "AnalyticsSnapshot", prismaModel: "analyticsSnapshot", dateColumns: ["capturedAt"] },
  { sqliteTable: "AccountAnalyticsSnapshot", prismaModel: "accountAnalyticsSnapshot", dateColumns: ["capturedAt", "periodStart", "periodEnd"] },
  { sqliteTable: "AccountAnalyticsPeriodSnapshot", prismaModel: "accountAnalyticsPeriodSnapshot", dateColumns: ["capturedAt", "periodStart", "periodEnd"] },
  { sqliteTable: "ContentClassification", prismaModel: "contentClassification", dateColumns: ["createdAt", "updatedAt"], booleanColumns: ["manuallyVerified"] },
  { sqliteTable: "ContentRecommendation", prismaModel: "contentRecommendation", dateColumns: ["savedAt", "dismissedAt", "reviewedAt", "createdAt", "updatedAt"] },
  { sqliteTable: "Automation", prismaModel: "automation", dateColumns: ["createdAt", "updatedAt"] },
  { sqliteTable: "AutomationRun", prismaModel: "automationRun", dateColumns: ["runAt"] },
  { sqliteTable: "SystemLog", prismaModel: "systemLog", dateColumns: ["createdAt"] },
];

const CHUNK_SIZE = 200;

function parseArgs(argv: string[]) {
  const sqliteIdx = argv.indexOf("--sqlite");
  const sqlitePath = sqliteIdx >= 0 ? argv[sqliteIdx + 1] : undefined;
  return {
    sqlitePath,
    dryRun: argv.includes("--dry-run"),
    verifyTokens: argv.includes("--verify-tokens"),
  };
}

function toIsoDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return new Date(value);
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid SQLite timestamp encountered: ${value}`);
    }
    return parsed;
  }
  throw new Error(`Unexpected SQLite date value type: ${typeof value}`);
}

function normalizeRow(
  raw: Record<string, unknown>,
  spec: TableSpec
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...raw };
  for (const col of spec.dateColumns ?? []) {
    if (col in out) out[col] = toIsoDate(out[col]);
  }
  for (const col of spec.booleanColumns ?? []) {
    if (col in out && out[col] !== null && out[col] !== undefined) {
      out[col] = Boolean(Number(out[col]));
    }
  }
  if (spec.sqliteTable === "Interaction") {
    out.parentInteractionId = null;
  }
  return out;
}

function tableExists(sqlite: SqliteDatabase, tableName: string): boolean {
  const row = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

async function main() {
  const { sqlitePath, dryRun, verifyTokens } = parseArgs(process.argv.slice(2));
  if (!sqlitePath) {
    throw new Error("Missing required flag: --sqlite <path-to-isolated-sqlite-copy.db>");
  }

  const resolvedSqlite = path.resolve(sqlitePath);
  if (!fs.existsSync(resolvedSqlite)) {
    throw new Error(`SQLite file not found: ${resolvedSqlite}`);
  }

  const databaseUrl = process.env.DATABASE_URL ?? "";
  if (!dryRun && !isPostgresUrl(databaseUrl)) {
    throw new Error(
      "DATABASE_URL must be a postgresql:// or postgres:// URL for SQLite-to-PostgreSQL import."
    );
  }

  // Strictly read-only: never modifies the source SQLite file.
  const sqlite = new DatabaseSync(resolvedSqlite, { readOnly: true });
  const prisma = dryRun ? null : new PrismaClient({ datasourceUrl: databaseUrl });

  try {
    const parentLinks: Array<{ id: string; parentInteractionId: string }> = [];
    const summary: Array<{ table: string; source: number; target: number | string }> = [];

    for (const spec of TABLE_SPECS) {
      if (!tableExists(sqlite, spec.sqliteTable)) {
        summary.push({ table: spec.sqliteTable, source: 0, target: dryRun ? "dry-run" : 0 });
        continue;
      }

      const rawRows = sqlite
        .prepare(`SELECT * FROM "${spec.sqliteTable}"`)
        .all() as Array<Record<string, unknown>>;

      if (spec.sqliteTable === "Interaction") {
        for (const r of rawRows) {
          if (typeof r.id === "string" && typeof r.parentInteractionId === "string") {
            parentLinks.push({ id: r.id, parentInteractionId: r.parentInteractionId });
          }
        }
      }

      if (dryRun || !prisma) {
        summary.push({ table: spec.sqliteTable, source: rawRows.length, target: "dry-run" });
        continue;
      }

      const normalized = rawRows.map((row) => normalizeRow(row, spec));
      const delegate = prisma[spec.prismaModel] as unknown as {
        createMany: (args: { data: unknown[]; skipDuplicates: boolean }) => Promise<unknown>;
        count: () => Promise<number>;
      };

      for (let i = 0; i < normalized.length; i += CHUNK_SIZE) {
        const chunk = normalized.slice(i, i + CHUNK_SIZE);
        await delegate.createMany({ data: chunk, skipDuplicates: true });
      }

      const targetCount = await delegate.count();
      summary.push({ table: spec.sqliteTable, source: rawRows.length, target: targetCount });
    }

    // Pass 2: restore self-referencing Interaction.parentInteractionId links.
    if (!dryRun && prisma && parentLinks.length > 0) {
      for (const link of parentLinks) {
        await prisma.interaction.updateMany({
          where: { id: link.id },
          data: { parentInteractionId: link.parentInteractionId },
        });
      }
    }

    console.table(summary);

    // Optional encrypted token verification (never logs plaintext or ciphertext).
    if (verifyTokens) {
      if (dryRun || !prisma) {
        console.log("Token decryption check skipped during --dry-run.");
      } else {
        const accounts = await prisma.account.findMany({
          where: { accessTokenRef: { not: null } },
          select: { id: true, accessTokenRef: true, status: true },
        });
        let verified = 0;
        for (const acct of accounts) {
          if (!acct.accessTokenRef) continue;
          const plaintext = decryptToken(acct.accessTokenRef);
          if (!plaintext) {
            throw new Error(`Decrypted empty token for Account ${acct.id}`);
          }
          verified++;
        }
        console.log(`Encrypted token compatibility verified for ${verified} account(s).`);
      }
    }

    if (!dryRun) {
      const mismatches = summary.filter((row) => typeof row.target === "number" && row.target < row.source);
      if (mismatches.length > 0) {
        throw new Error(
          `Row-count parity failed for: ${mismatches.map((m) => `${m.table} (${m.target}/${m.source})`).join(", ")}`
        );
      }
      console.log(`Migration verified: ${parentLinks.length} interaction parent link(s) restored.`);
    }
  } finally {
    sqlite.close();
    if (prisma) {
      await prisma.$disconnect();
    }
  }
}

main().catch((err) => {
  console.error("Migration failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
