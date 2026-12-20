-- AlterTable (additive only; preserves existing rows without redefining MasterContent)
ALTER TABLE "MasterContent" ADD COLUMN "format" TEXT NOT NULL DEFAULT 'talking_head_reel';
ALTER TABLE "MasterContent" ADD COLUMN "seriesOrCampaign" TEXT;
ALTER TABLE "MasterContent" ADD COLUMN "plannedFor" DATETIME;
ALTER TABLE "MasterContent" ADD COLUMN "plannedTimezone" TEXT;

-- CreateIndex
CREATE INDEX "MasterContent_accountId_plannedFor_idx" ON "MasterContent"("accountId", "plannedFor");
