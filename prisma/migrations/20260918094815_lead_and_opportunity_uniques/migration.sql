-- CreateIndex
CREATE UNIQUE INDEX "ContentOpportunity_topic_key" ON "ContentOpportunity"("topic");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_interactionId_key" ON "Lead"("interactionId");

-- CreateIndex
CREATE UNIQUE INDEX "TopicCluster_contentOpportunityId_key" ON "TopicCluster"("contentOpportunityId");
