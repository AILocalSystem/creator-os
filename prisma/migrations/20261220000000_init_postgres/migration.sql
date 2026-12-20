-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "platformAccountId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "displayName" TEXT,
    "profileImage" TEXT,
    "accountType" TEXT,
    "accessTokenRef" TEXT,
    "refreshTokenRef" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "scopes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'connected',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MasterContent" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "topic" TEXT,
    "contentPillar" TEXT,
    "hook" TEXT,
    "coreIdea" TEXT,
    "cta" TEXT,
    "script" TEXT,
    "status" TEXT NOT NULL DEFAULT 'idea',
    "format" TEXT NOT NULL DEFAULT 'talking_head_reel',
    "seriesOrCampaign" TEXT,
    "plannedFor" TIMESTAMP(3),
    "plannedTimezone" TEXT,
    "sourceKind" TEXT NOT NULL DEFAULT 'manual',
    "sourceContextJson" TEXT,
    "briefJson" TEXT,
    "scriptPackageJson" TEXT,
    "publishingAssetsJson" TEXT,
    "generationMetaJson" TEXT,
    "reviewStatus" TEXT NOT NULL DEFAULT 'not_started',
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MasterContent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Content" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "platformContentId" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "title" TEXT,
    "caption" TEXT,
    "description" TEXT,
    "url" TEXT,
    "thumbnailUrl" TEXT,
    "publishedAt" TIMESTAMP(3),
    "duration" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'published',
    "masterContentId" TEXT,
    "mediaProductType" TEXT,
    "isStandalone" BOOLEAN NOT NULL DEFAULT false,
    "lastInsightsSyncAt" TIMESTAMP(3),
    "metadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Content_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Interaction" (
    "id" TEXT NOT NULL,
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
    "publishedAt" TIMESTAMP(3),
    "likeCount" INTEGER NOT NULL DEFAULT 0,
    "replyCount" INTEGER NOT NULL DEFAULT 0,
    "rawMetadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "audienceMemberId" TEXT,
    "conversationId" TEXT,

    CONSTRAINT "Interaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "audienceMemberId" TEXT,
    "externalThreadId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "lastMessageAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommentAnalysis" (
    "interactionId" TEXT NOT NULL,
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
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "requiresReply" BOOLEAN NOT NULL DEFAULT false,
    "requiresHumanReview" BOOLEAN NOT NULL DEFAULT false,
    "extractedQuestion" TEXT,
    "extractedRequest" TEXT,
    "entities" TEXT,
    "reasoningSummary" TEXT,
    "modelProvider" TEXT,
    "modelName" TEXT,
    "inputHash" TEXT NOT NULL,
    "analyzedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommentAnalysis_pkey" PRIMARY KEY ("interactionId")
);

-- CreateTable
CREATE TABLE "ContentOpportunity" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "description" TEXT,
    "demandScore" INTEGER NOT NULL DEFAULT 0,
    "recencyScore" INTEGER NOT NULL DEFAULT 0,
    "crossPlatformScore" INTEGER NOT NULL DEFAULT 0,
    "engagementScore" INTEGER NOT NULL DEFAULT 0,
    "contentGapScore" INTEGER NOT NULL DEFAULT 0,
    "businessRelevanceScore" INTEGER NOT NULL DEFAULT 0,
    "alreadyCoveredPenalty" INTEGER NOT NULL DEFAULT 0,
    "totalScore" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentOpportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TopicCluster" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "clusteringMethod" TEXT,
    "modelVersion" TEXT,
    "contentOpportunityId" TEXT,

    CONSTRAINT "TopicCluster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClusterMember" (
    "id" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "interactionId" TEXT NOT NULL,
    "similarity" DOUBLE PRECISION,
    "embeddingRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClusterMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AudienceMember" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "platformUserId" TEXT NOT NULL,
    "username" TEXT,
    "displayName" TEXT,
    "profileUrl" TEXT,
    "firstInteractionAt" TIMESTAMP(3),
    "lastInteractionAt" TIMESTAMP(3),
    "interactionCount" INTEGER NOT NULL DEFAULT 0,
    "leadStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AudienceMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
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
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommunityMember" (
    "id" TEXT NOT NULL,
    "audienceMemberId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "signals" TEXT NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommunityMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "entityType" TEXT,
    "entityId" TEXT,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentPillar" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentPillar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalyticsSnapshot" (
    "id" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "syncRunId" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshotDateKey" TEXT NOT NULL DEFAULT '',
    "apiVersion" TEXT,
    "sourceType" TEXT NOT NULL DEFAULT 'instagram_insights',
    "status" TEXT NOT NULL DEFAULT 'ok',
    "views" INTEGER,
    "reach" INTEGER,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "saves" INTEGER,
    "totalInteractions" INTEGER,
    "avgWatchTimeMs" INTEGER,
    "totalWatchTimeMs" INTEGER,
    "profileVisits" INTEGER,
    "followsGained" INTEGER,
    "engagementRate" DOUBLE PRECISION,
    "metricStatusJson" TEXT,
    "errorMessage" TEXT,
    "rawMetadata" TEXT,

    CONSTRAINT "AnalyticsSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountAnalyticsSnapshot" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "syncRunId" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "periodDateKey" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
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

    CONSTRAINT "AccountAnalyticsSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountAnalyticsPeriodSnapshot" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "syncRunId" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rangeDays" INTEGER NOT NULL,
    "periodDateKeyStart" TEXT NOT NULL,
    "periodDateKeyEnd" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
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

    CONSTRAINT "AccountAnalyticsPeriodSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentClassification" (
    "id" TEXT NOT NULL,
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
    "aiConfidence" DOUBLE PRECISION,
    "aiSuggestionJson" TEXT,
    "manuallyVerified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentClassification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentRecommendation" (
    "id" TEXT NOT NULL,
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
    "savedAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentRecommendation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Automation" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'manual',
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Automation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationRun" (
    "id" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "interactionId" TEXT,
    "result" TEXT NOT NULL,
    "detail" TEXT,
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AutomationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncRun" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "syncType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "objectsFetched" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "SyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemLog" (
    "id" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthThrottle" (
    "key" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthThrottle_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_platform_platformAccountId_key" ON "Account"("platform", "platformAccountId");

-- CreateIndex
CREATE INDEX "MasterContent_accountId_status_idx" ON "MasterContent"("accountId", "status");

-- CreateIndex
CREATE INDEX "MasterContent_accountId_updatedAt_idx" ON "MasterContent"("accountId", "updatedAt");

-- CreateIndex
CREATE INDEX "MasterContent_accountId_plannedFor_idx" ON "MasterContent"("accountId", "plannedFor");

-- CreateIndex
CREATE INDEX "Content_masterContentId_idx" ON "Content"("masterContentId");

-- CreateIndex
CREATE UNIQUE INDEX "Content_platform_accountId_platformContentId_key" ON "Content"("platform", "accountId", "platformContentId");

-- CreateIndex
CREATE INDEX "Interaction_contentId_idx" ON "Interaction"("contentId");

-- CreateIndex
CREATE INDEX "Interaction_parentInteractionId_idx" ON "Interaction"("parentInteractionId");

-- CreateIndex
CREATE INDEX "Interaction_conversationId_idx" ON "Interaction"("conversationId");

-- CreateIndex
CREATE UNIQUE INDEX "Interaction_platform_accountId_externalId_key" ON "Interaction"("platform", "accountId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_platform_accountId_externalThreadId_key" ON "Conversation"("platform", "accountId", "externalThreadId");

-- CreateIndex
CREATE INDEX "CommentAnalysis_primaryCategory_idx" ON "CommentAnalysis"("primaryCategory");

-- CreateIndex
CREATE INDEX "CommentAnalysis_topic_idx" ON "CommentAnalysis"("topic");

-- CreateIndex
CREATE INDEX "CommentAnalysis_inputHash_idx" ON "CommentAnalysis"("inputHash");

-- CreateIndex
CREATE UNIQUE INDEX "ContentOpportunity_topic_key" ON "ContentOpportunity"("topic");

-- CreateIndex
CREATE UNIQUE INDEX "TopicCluster_contentOpportunityId_key" ON "TopicCluster"("contentOpportunityId");

-- CreateIndex
CREATE UNIQUE INDEX "ClusterMember_clusterId_interactionId_key" ON "ClusterMember"("clusterId", "interactionId");

-- CreateIndex
CREATE UNIQUE INDEX "AudienceMember_platform_platformUserId_key" ON "AudienceMember"("platform", "platformUserId");

-- CreateIndex
CREATE INDEX "Lead_stage_idx" ON "Lead"("stage");

-- CreateIndex
CREATE INDEX "Lead_contentId_idx" ON "Lead"("contentId");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_interactionId_key" ON "Lead"("interactionId");

-- CreateIndex
CREATE UNIQUE INDEX "CommunityMember_audienceMemberId_key" ON "CommunityMember"("audienceMemberId");

-- CreateIndex
CREATE INDEX "Notification_read_createdAt_idx" ON "Notification"("read", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_type_entityType_entityId_key" ON "Notification"("type", "entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentPillar_name_key" ON "ContentPillar"("name");

-- CreateIndex
CREATE INDEX "AnalyticsSnapshot_contentId_capturedAt_idx" ON "AnalyticsSnapshot"("contentId", "capturedAt");

-- CreateIndex
CREATE INDEX "AnalyticsSnapshot_contentId_snapshotDateKey_idx" ON "AnalyticsSnapshot"("contentId", "snapshotDateKey");

-- CreateIndex
CREATE INDEX "AccountAnalyticsSnapshot_accountId_capturedAt_idx" ON "AccountAnalyticsSnapshot"("accountId", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AccountAnalyticsSnapshot_accountId_periodDateKey_key" ON "AccountAnalyticsSnapshot"("accountId", "periodDateKey");

-- CreateIndex
CREATE INDEX "AccountAnalyticsPeriodSnapshot_accountId_rangeDays_captured_idx" ON "AccountAnalyticsPeriodSnapshot"("accountId", "rangeDays", "capturedAt");

-- CreateIndex
CREATE INDEX "AccountAnalyticsPeriodSnapshot_accountId_capturedAt_idx" ON "AccountAnalyticsPeriodSnapshot"("accountId", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AccountAnalyticsPeriodSnapshot_accountId_rangeDays_periodDa_key" ON "AccountAnalyticsPeriodSnapshot"("accountId", "rangeDays", "periodDateKeyStart", "periodDateKeyEnd");

-- CreateIndex
CREATE UNIQUE INDEX "ContentClassification_contentId_key" ON "ContentClassification"("contentId");

-- CreateIndex
CREATE INDEX "ContentClassification_accountId_updatedAt_idx" ON "ContentClassification"("accountId", "updatedAt");

-- CreateIndex
CREATE INDEX "ContentClassification_accountId_pillar_idx" ON "ContentClassification"("accountId", "pillar");

-- CreateIndex
CREATE INDEX "ContentRecommendation_accountId_status_createdAt_idx" ON "ContentRecommendation"("accountId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ContentRecommendation_accountId_signatureKey_idx" ON "ContentRecommendation"("accountId", "signatureKey");

-- CreateIndex
CREATE INDEX "ContentRecommendation_accountId_batchId_idx" ON "ContentRecommendation"("accountId", "batchId");

-- CreateIndex
CREATE INDEX "SystemLog_category_createdAt_idx" ON "SystemLog"("category", "createdAt");

-- AddForeignKey
ALTER TABLE "MasterContent" ADD CONSTRAINT "MasterContent_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Content" ADD CONSTRAINT "Content_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Content" ADD CONSTRAINT "Content_masterContentId_fkey" FOREIGN KEY ("masterContentId") REFERENCES "MasterContent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Interaction" ADD CONSTRAINT "Interaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Interaction" ADD CONSTRAINT "Interaction_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Interaction" ADD CONSTRAINT "Interaction_parentInteractionId_fkey" FOREIGN KEY ("parentInteractionId") REFERENCES "Interaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Interaction" ADD CONSTRAINT "Interaction_audienceMemberId_fkey" FOREIGN KEY ("audienceMemberId") REFERENCES "AudienceMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Interaction" ADD CONSTRAINT "Interaction_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_audienceMemberId_fkey" FOREIGN KEY ("audienceMemberId") REFERENCES "AudienceMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommentAnalysis" ADD CONSTRAINT "CommentAnalysis_interactionId_fkey" FOREIGN KEY ("interactionId") REFERENCES "Interaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicCluster" ADD CONSTRAINT "TopicCluster_contentOpportunityId_fkey" FOREIGN KEY ("contentOpportunityId") REFERENCES "ContentOpportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClusterMember" ADD CONSTRAINT "ClusterMember_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "TopicCluster"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClusterMember" ADD CONSTRAINT "ClusterMember_interactionId_fkey" FOREIGN KEY ("interactionId") REFERENCES "Interaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_audienceMemberId_fkey" FOREIGN KEY ("audienceMemberId") REFERENCES "AudienceMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_interactionId_fkey" FOREIGN KEY ("interactionId") REFERENCES "Interaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommunityMember" ADD CONSTRAINT "CommunityMember_audienceMemberId_fkey" FOREIGN KEY ("audienceMemberId") REFERENCES "AudienceMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsSnapshot" ADD CONSTRAINT "AnalyticsSnapshot_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsSnapshot" ADD CONSTRAINT "AnalyticsSnapshot_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "SyncRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountAnalyticsSnapshot" ADD CONSTRAINT "AccountAnalyticsSnapshot_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountAnalyticsSnapshot" ADD CONSTRAINT "AccountAnalyticsSnapshot_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "SyncRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountAnalyticsPeriodSnapshot" ADD CONSTRAINT "AccountAnalyticsPeriodSnapshot_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountAnalyticsPeriodSnapshot" ADD CONSTRAINT "AccountAnalyticsPeriodSnapshot_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "SyncRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentClassification" ADD CONSTRAINT "ContentClassification_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentClassification" ADD CONSTRAINT "ContentClassification_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRecommendation" ADD CONSTRAINT "ContentRecommendation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRecommendation" ADD CONSTRAINT "ContentRecommendation_savedMasterContentId_fkey" FOREIGN KEY ("savedMasterContentId") REFERENCES "MasterContent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "Automation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncRun" ADD CONSTRAINT "SyncRun_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

