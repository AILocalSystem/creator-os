import { PrismaClient } from "@prisma/client";
import { resolveDatabaseUrl } from "@/lib/env";

// Standard Next.js singleton to reuse Prisma Client across hot reloads and
// warm serverless invocations without exhausting PostgreSQL connections.
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const db =
  globalForPrisma.prisma ?? new PrismaClient({ datasourceUrl: resolveDatabaseUrl() });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
