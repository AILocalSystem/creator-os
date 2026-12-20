-- AlterTable (additive only; preserves all existing Content rows & masterContentId links)
ALTER TABLE "Content" ADD COLUMN "mediaProductType" TEXT;
ALTER TABLE "Content" ADD COLUMN "isStandalone" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Content" ADD COLUMN "lastInsightsSyncAt" DATETIME;

-- AlterTable (additive only; extends AnalyticsSnapshot with time-series, watch-time, and status tracking)
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "syncRunId" TEXT REFERENCES "SyncRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "snapshotDateKey" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "apiVersion" TEXT;
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "sourceType" TEXT NOT NULL DEFAULT 'instagram_insights';
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ok';
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "totalInteractions" INTEGER;
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "avgWatchTimeMs" INTEGER;
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "totalWatchTimeMs" INTEGER;
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "profileVisits" INTEGER;
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "followsGained" INTEGER;
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "metricStatusJson" TEXT;
ALTER TABLE "AnalyticsSnapshot" ADD COLUMN "errorMessage" TEXT;

-- CreateIndex
CREATE INDEX "AnalyticsSnapshot_contentId_snapshotDateKey_idx" ON "AnalyticsSnapshot"("contentId", "snapshotDateKey");

-- CreateTable
CREATE TABLE "AccountAnalyticsSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "syncRunId" TEXT,
    "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "periodDateKey" TEXT NOT NULL,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "apiVersion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "followerCountTotal" INTEGER,
    "views" INTEGER,
    "reach" INTEGER,
    "accountsEngaged" INTEGER,
    "totalInteractions" INTEGER,
    "profileViews" INTEGER,
    "profileLinksTaps" INTEGER,
    "follows" INTEGER,
    "unfollows" INTEGER,
    "metricStatusJson" TEXT,
    "errorMessage" TEXT,
    "rawMetadata" TEXT,
    CONSTRAINT "AccountAnalyticsSnapshot_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AccountAnalyticsSnapshot_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "SyncRun" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountAnalyticsSnapshot_accountId_periodDateKey_key" ON "AccountAnalyticsSnapshot"("accountId", "periodDateKey");

-- CreateIndex
CREATE INDEX "AccountAnalyticsSnapshot_accountId_capturedAt_idx" ON "AccountAnalyticsSnapshot"("accountId", "capturedAt");
