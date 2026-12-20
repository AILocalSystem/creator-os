import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { resolveDatabaseUrl } from "@/lib/env";

function isNeonDatabaseUrl(url: string): boolean {
  try {
    return new URL(url).hostname.toLowerCase().endsWith(".neon.tech");
  } catch {
    return false;
  }
}

function createPrismaClient(): PrismaClient {
  const databaseUrl = resolveDatabaseUrl();
  // Use Neon's official serverless driver adapter for *.neon.tech hosts to avoid
  // stale pooled TCP sockets (`P1017`) across Vercel serverless cold starts and
  // Neon scale-to-zero wake-ups. Standard PostgreSQL hosts (e.g. CI postgres:18)
  // use the regular Prisma TCP driver.
  if (isNeonDatabaseUrl(databaseUrl)) {
    const adapter = new PrismaNeon({ connectionString: databaseUrl });
    return new PrismaClient({ adapter });
  }
  return new PrismaClient({ datasourceUrl: databaseUrl });
}

// Standard Next.js singleton to reuse Prisma Client across hot reloads and
// warm serverless invocations without exhausting PostgreSQL connections.
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const db = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
