-- AlterTable
ALTER TABLE "ClusterMember" ADD COLUMN "embeddingRef" TEXT;

-- AlterTable
ALTER TABLE "TopicCluster" ADD COLUMN "clusteringMethod" TEXT;
ALTER TABLE "TopicCluster" ADD COLUMN "modelVersion" TEXT;

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "platform" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "audienceMemberId" TEXT,
    "externalThreadId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "lastMessageAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Conversation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Conversation_audienceMemberId_fkey" FOREIGN KEY ("audienceMemberId") REFERENCES "AudienceMember" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CommunityMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "audienceMemberId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "signals" TEXT NOT NULL,
    "computedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CommunityMember_audienceMemberId_fkey" FOREIGN KEY ("audienceMemberId") REFERENCES "AudienceMember" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "entityType" TEXT,
    "entityId" TEXT,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ContentPillar" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CommentAnalysis" (
    "interactionId" TEXT NOT NULL PRIMARY KEY,
    "primaryCategory" TEXT NOT NULL,
    "secondaryCategories" TEXT,
    "topic" TEXT,
    "subtopic" TEXT,
    "sentiment" TEXT,
    "intent" TEXT,
    "contentSignal" BOOLEAN NOT NULL DEFAULT false,
    "businessSignal" BOOLEAN NOT NULL DEFAULT false,
    "communitySignal" BOOLEAN NOT NULL DEFAULT false,
    "leadIntent" TEXT,
    "leadStage" TEXT,
    "contentOpportunityScore" INTEGER NOT NULL DEFAULT 0,
    "businessOpportunityScore" INTEGER NOT NULL DEFAULT 0,
    "engagementOpportunityScore" INTEGER NOT NULL DEFAULT 0,
    "urgencyScore" INTEGER NOT NULL DEFAULT 0,
    "confidence" REAL NOT NULL DEFAULT 0,
    "requiresReply" BOOLEAN NOT NULL DEFAULT false,
    "requiresHumanReview" BOOLEAN NOT NULL DEFAULT false,
    "extractedQuestion" TEXT,
    "extractedRequest" TEXT,
    "entities" TEXT,
    "reasoningSummary" TEXT,
    "modelProvider" TEXT,
    "modelName" TEXT,
    "inputHash" TEXT NOT NULL,
    "analyzedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CommentAnalysis_interactionId_fkey" FOREIGN KEY ("interactionId") REFERENCES "Interaction" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_CommentAnalysis" ("analyzedAt", "businessOpportunityScore", "confidence", "contentOpportunityScore", "engagementOpportunityScore", "entities", "extractedQuestion", "extractedRequest", "inputHash", "intent", "interactionId", "modelName", "modelProvider", "primaryCategory", "reasoningSummary", "requiresHumanReview", "requiresReply", "secondaryCategories", "sentiment", "subtopic", "topic", "urgencyScore") SELECT "analyzedAt", "businessOpportunityScore", "confidence", "contentOpportunityScore", "engagementOpportunityScore", "entities", "extractedQuestion", "extractedRequest", "inputHash", "intent", "interactionId", "modelName", "modelProvider", "primaryCategory", "reasoningSummary", "requiresHumanReview", "requiresReply", "secondaryCategories", "sentiment", "subtopic", "topic", "urgencyScore" FROM "CommentAnalysis";
DROP TABLE "CommentAnalysis";
ALTER TABLE "new_CommentAnalysis" RENAME TO "CommentAnalysis";
CREATE INDEX "CommentAnalysis_primaryCategory_idx" ON "CommentAnalysis"("primaryCategory");
CREATE INDEX "CommentAnalysis_topic_idx" ON "CommentAnalysis"("topic");
CREATE INDEX "CommentAnalysis_inputHash_idx" ON "CommentAnalysis"("inputHash");
CREATE TABLE "new_Interaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "platform" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "contentId" TEXT,
    "externalId" TEXT NOT NULL,
    "parentInteractionId" TEXT,
    "authorExternalId" TEXT,
    "authorName" TEXT,
    "authorUsername" TEXT,
    "text" TEXT NOT NULL,
    "interactionType" TEXT NOT NULL,
    "publishedAt" DATETIME,
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "replyCount" INTEGER NOT NULL DEFAULT 0,
    "rawMetadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "audienceMemberId" TEXT,
    "conversationId" TEXT,
    CONSTRAINT "Interaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Interaction_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Interaction_parentInteractionId_fkey" FOREIGN KEY ("parentInteractionId") REFERENCES "Interaction" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Interaction_audienceMemberId_fkey" FOREIGN KEY ("audienceMemberId") REFERENCES "AudienceMember" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Interaction_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Interaction" ("accountId", "audienceMemberId", "authorExternalId", "authorName", "authorUsername", "contentId", "createdAt", "externalId", "id", "interactionType", "likeCount", "parentInteractionId", "platform", "publishedAt", "rawMetadata", "replyCount", "text", "updatedAt") SELECT "accountId", "audienceMemberId", "authorExternalId", "authorName", "authorUsername", "contentId", "createdAt", "externalId", "id", "interactionType", "likeCount", "parentInteractionId", "platform", "publishedAt", "rawMetadata", "replyCount", "text", "updatedAt" FROM "Interaction";
DROP TABLE "Interaction";
ALTER TABLE "new_Interaction" RENAME TO "Interaction";
CREATE INDEX "Interaction_contentId_idx" ON "Interaction"("contentId");
CREATE INDEX "Interaction_parentInteractionId_idx" ON "Interaction"("parentInteractionId");
CREATE INDEX "Interaction_conversationId_idx" ON "Interaction"("conversationId");
CREATE UNIQUE INDEX "Interaction_platform_accountId_externalId_key" ON "Interaction"("platform", "accountId", "externalId");
CREATE TABLE "new_Lead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "audienceMemberId" TEXT,
    "interactionId" TEXT,
    "contentId" TEXT,
    "conversationId" TEXT,
    "platform" TEXT NOT NULL,
    "intent" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'discovery',
    "status" TEXT NOT NULL DEFAULT 'new',
    "score" INTEGER NOT NULL DEFAULT 0,
    "scoreFactors" TEXT,
    "suggestedResponse" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Lead_audienceMemberId_fkey" FOREIGN KEY ("audienceMemberId") REFERENCES "AudienceMember" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Lead_interactionId_fkey" FOREIGN KEY ("interactionId") REFERENCES "Interaction" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Lead_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Lead_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Lead" ("audienceMemberId", "createdAt", "id", "intent", "interactionId", "notes", "platform", "status", "suggestedResponse", "updatedAt") SELECT "audienceMemberId", "createdAt", "id", "intent", "interactionId", "notes", "platform", "status", "suggestedResponse", "updatedAt" FROM "Lead";
DROP TABLE "Lead";
ALTER TABLE "new_Lead" RENAME TO "Lead";
CREATE INDEX "Lead_stage_idx" ON "Lead"("stage");
CREATE INDEX "Lead_contentId_idx" ON "Lead"("contentId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_platform_accountId_externalThreadId_key" ON "Conversation"("platform", "accountId", "externalThreadId");

-- CreateIndex
CREATE UNIQUE INDEX "CommunityMember_audienceMemberId_key" ON "CommunityMember"("audienceMemberId");

-- CreateIndex
CREATE INDEX "Notification_read_createdAt_idx" ON "Notification"("read", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContentPillar_name_key" ON "ContentPillar"("name");
