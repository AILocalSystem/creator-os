/*
  Warnings:

  - Added the required column `accountId` to the `MasterContent` table without a default value. This is not possible if the table is not empty.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_MasterContent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "topic" TEXT,
    "contentPillar" TEXT,
    "hook" TEXT,
    "coreIdea" TEXT,
    "cta" TEXT,
    "script" TEXT,
    "status" TEXT NOT NULL DEFAULT 'idea',
    "sourceKind" TEXT NOT NULL DEFAULT 'manual',
    "sourceContextJson" TEXT,
    "briefJson" TEXT,
    "scriptPackageJson" TEXT,
    "publishingAssetsJson" TEXT,
    "generationMetaJson" TEXT,
    "reviewStatus" TEXT NOT NULL DEFAULT 'not_started',
    "reviewedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MasterContent_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_MasterContent" ("contentPillar", "coreIdea", "createdAt", "cta", "hook", "id", "script", "status", "title", "topic", "updatedAt") SELECT "contentPillar", "coreIdea", "createdAt", "cta", "hook", "id", "script", "status", "title", "topic", "updatedAt" FROM "MasterContent";
DROP TABLE "MasterContent";
ALTER TABLE "new_MasterContent" RENAME TO "MasterContent";
CREATE INDEX "MasterContent_accountId_status_idx" ON "MasterContent"("accountId", "status");
CREATE INDEX "MasterContent_accountId_updatedAt_idx" ON "MasterContent"("accountId", "updatedAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
