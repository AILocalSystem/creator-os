-- CreateTable (Phase 7D: additive persisted content recommendations with 3-signal evidence and lifecycle metadata; does not alter existing tables or data)
CREATE TABLE "ContentRecommendation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "topic" TEXT NOT NULL,
    "mainTopic" TEXT,
    "suggestedAngle" TEXT NOT NULL,
    "suggestedHook" TEXT NOT NULL,
    "suggestedVideoStyle" TEXT,
    "whyRelevant" TEXT NOT NULL,
    "evidenceBasis" TEXT NOT NULL,
    "whyAudienceWantsIt" TEXT NOT NULL,
    "underlyingProblem" TEXT NOT NULL,
    "demandStrength" INTEGER NOT NULL DEFAULT 0,
    "businessRelevance" INTEGER NOT NULL DEFAULT 0,
    "sourceDemandKeysJson" TEXT NOT NULL,
    "demandEvidenceJson" TEXT NOT NULL,
    "performanceEvidenceJson" TEXT,
    "businessEvidenceJson" TEXT,
    "experimentJson" TEXT,
    "confidenceLevel" TEXT NOT NULL DEFAULT 'limited',
    "limitationsNote" TEXT,
    "signatureKey" TEXT NOT NULL,
    "modelProvider" TEXT,
    "modelName" TEXT,
    "savedMasterContentId" TEXT,
    "savedAt" DATETIME,
    "dismissedAt" DATETIME,
    "reviewedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContentRecommendation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ContentRecommendation_savedMasterContentId_fkey" FOREIGN KEY ("savedMasterContentId") REFERENCES "MasterContent" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ContentRecommendation_accountId_status_createdAt_idx" ON "ContentRecommendation"("accountId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ContentRecommendation_accountId_signatureKey_idx" ON "ContentRecommendation"("accountId", "signatureKey");

-- CreateIndex
CREATE INDEX "ContentRecommendation_accountId_batchId_idx" ON "ContentRecommendation"("accountId", "batchId");
