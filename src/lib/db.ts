import { PrismaClient } from "@prisma/client";
import { resolveDatabaseUrl } from "@/lib/env";

// ponytail: standard Next.js dev-mode singleton to survive hot-reload without
// exhausting SQLite connections.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ?? new PrismaClient({ datasourceUrl: resolveDatabaseUrl() });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
