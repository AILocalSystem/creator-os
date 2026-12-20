-- CreateTable (additive only; separates period-level total_value aggregates from daily AccountAnalyticsSnapshot rows)
CREATE TABLE "AccountAnalyticsPeriodSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "syncRunId" TEXT,
    "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rangeDays" INTEGER NOT NULL,
    "periodDateKeyStart" TEXT NOT NULL,
    "periodDateKeyEnd" TEXT NOT NULL,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "apiVersion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "followerCountTotal" INTEGER,
    "uniqueReach" INTEGER,
    "views" INTEGER,
    "accountsEngaged" INTEGER,
    "totalInteractions" INTEGER,
    "profileViews" INTEGER,
    "profileLinksTaps" INTEGER,
    "metricStatusJson" TEXT,
    "errorMessage" TEXT,
    "rawMetadata" TEXT,
    CONSTRAINT "AccountAnalyticsPeriodSnapshot_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AccountAnalyticsPeriodSnapshot_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "SyncRun" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountAnalyticsPeriodSnapshot_accountId_rangeDays_periodDateKeyStart_periodDateKeyEnd_key" ON "AccountAnalyticsPeriodSnapshot"("accountId", "rangeDays", "periodDateKeyStart", "periodDateKeyEnd");

-- CreateIndex
CREATE INDEX "AccountAnalyticsPeriodSnapshot_accountId_rangeDays_capturedAt_idx" ON "AccountAnalyticsPeriodSnapshot"("accountId", "rangeDays", "capturedAt");

-- CreateIndex
CREATE INDEX "AccountAnalyticsPeriodSnapshot_accountId_capturedAt_idx" ON "AccountAnalyticsPeriodSnapshot"("accountId", "capturedAt");
