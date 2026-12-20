-- CreateTable (Phase 7A: additive editorial metadata classification for standalone/historical Instagram Content; does not alter existing Content, MasterContent, or snapshots)
CREATE TABLE "ContentClassification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contentId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "pillar" TEXT,
    "editorialFormat" TEXT,
    "language" TEXT,
    "tone" TEXT,
    "hookText" TEXT,
    "hookTextOrigin" TEXT,
    "hookPattern" TEXT,
    "ctaText" TEXT,
    "ctaType" TEXT,
    "classificationSource" TEXT NOT NULL DEFAULT 'manual',
    "aiConfidence" REAL,
    "aiSuggestionJson" TEXT,
    "manuallyVerified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContentClassification_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ContentClassification_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ContentClassification_contentId_key" ON "ContentClassification"("contentId");

-- CreateIndex
CREATE INDEX "ContentClassification_accountId_updatedAt_idx" ON "ContentClassification"("accountId", "updatedAt");

-- CreateIndex
CREATE INDEX "ContentClassification_accountId_pillar_idx" ON "ContentClassification"("accountId", "pillar");
