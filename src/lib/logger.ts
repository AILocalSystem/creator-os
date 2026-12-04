import { db } from "@/lib/db";

// ponytail: writes to console + a SystemLog row. No log rotation/shipping —
// fine for a personal tool with one DB; add a sink (e.g. Sentry) when this
// needs to survive beyond the local admin/debug page (spec §37).

type Level = "info" | "warn" | "error";
type Category = "api" | "sync" | "ai" | "auth" | "rate_limit";

async function write(level: Level, category: Category, message: string, metadata?: Record<string, unknown>) {
  const line = `[${level.toUpperCase()}] [${category}] ${message}`;
  if (level === "error") console.error(line, metadata ?? "");
  else if (level === "warn") console.warn(line, metadata ?? "");
  else console.log(line, metadata ?? "");

  try {
    await db.systemLog.create({
      data: {
        level,
        category,
        message,
        metadata: metadata ? JSON.stringify(metadata) : null,
      },
    });
  } catch {
    // DB logging is best-effort; never let logging itself crash the app.
  }
}

export const logger = {
  info: (category: Category, message: string, metadata?: Record<string, unknown>) => write("info", category, message, metadata),
  warn: (category: Category, message: string, metadata?: Record<string, unknown>) => write("warn", category, message, metadata),
  error: (category: Category, message: string, metadata?: Record<string, unknown>) => write("error", category, message, metadata),
};
