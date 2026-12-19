import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { ScriptedRecommendationProvider } from "@/test-utils/scripted-recommendation-provider";
import { generateVideoRecommendations } from "@/lib/recommendations/generate-recommendations";
import { computePublishedPerformanceContext } from "./performance-context";

test("computePublishedPerformanceContext isolates accounts and summarizes by demand key, pillar, and format", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    const emptyCtx = await computePublishedPerformanceContext(fixtureA.account.id);
    assert.equal(emptyCtx.linkedPostsWithMetricsCount, 0);
    assert.equal(emptyCtx.byDemandKey.length, 0);

    const masterA = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "n8n WhatsApp Agent",
        contentPillar: "AI Agents",
        format: "talking_head_reel",
        status: "published",
        sourceKind: "recommendation",
        sourceContextJson: JSON.stringify({
          topic: "n8n WhatsApp Agent",
          sourceDemandKeys: ["text:template", "topic:whatsapp_agent"],
          evidence: [],
        }),
      },
    });
    await db.content.update({
      where: { id: fixtureA.content.id },
      data: {
        masterContentId: masterA.id,
        mediaProductType: "REELS",
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixtureA.content.id,
        snapshotDateKey: "2026-12-09",
        views: 4200,
        reach: 3000,
        likes: 120,
        comments: 15,
        shares: 25,
        saves: 90,
        totalInteractions: 250,
      },
    });

    const inter = await fixtureA.createInteraction("Build this for my agency");
    await db.lead.create({
      data: {
        audienceMemberId: fixtureA.audienceMember.id,
        interactionId: inter.id,
        contentId: fixtureA.content.id,
        platform: "instagram",
        intent: "AI_AGENT_BUILD",
        stage: "high_intent",
        status: "new",
        score: 85,
      },
    });

    // Account B post that must never appear in Account A's context
    const masterB = await db.masterContent.create({
      data: {
        accountId: fixtureB.account.id,
        title: "Foreign Secret Topic",
        contentPillar: "Foreign Pillar",
        status: "published",
      },
    });
    await db.content.update({
      where: { id: fixtureB.content.id },
      data: { masterContentId: masterB.id },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixtureB.content.id,
        snapshotDateKey: "2026-12-09",
        views: 99000,
        reach: 88000,
      },
    });

    const ctxA = await computePublishedPerformanceContext(fixtureA.account.id);
    assert.equal(ctxA.linkedPostsWithMetricsCount, 1);
    assert.equal(ctxA.baseline.avgViews, 4200);
    assert.equal(ctxA.baseline.totalAttributedLeads, 1);
    assert.equal(ctxA.byDemandKey.length, 2);
    assert.equal(ctxA.byPillar.length, 1);
    assert.equal(ctxA.byPillar[0].pillar, "AI Agents");
    assert.equal(ctxA.byPillar[0].leadCount, 1);
    assert.equal(ctxA.byPillar[0].summaryText.includes("4200 views"), true);
    assert.equal(ctxA.byPillar.some((p) => p.pillar === "Foreign Pillar"), false);
  } finally {
    await db.analyticsSnapshot.deleteMany({
      where: { contentId: { in: [fixtureA.content.id, fixtureB.content.id] } },
    });
    await db.masterContent.deleteMany({
      where: { accountId: { in: [fixtureA.account.id, fixtureB.account.id] } },
    });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("generateVideoRecommendations injects [PAST_PUBLISHED_PERFORMANCE] only when linked metrics exist without distorting demand scores", async () => {
  const fixture = await createFixture();
  const memberIds: string[] = [];
  try {
    const topics: Array<[string, string]> = [
      ["Template", "AI Automations"],
      ["Setup", "WhatsApp Agents"],
      ["Guide", "Tutorials"],
    ];
    for (const [idx, [text, topic]] of topics.entries()) {
      for (let j = 0; j < 2; j++) {
        const m = await db.audienceMember.create({
          data: {
            platform: "instagram",
            platformUserId: `pc-${fixture.tag}-${idx}-${j}`,
            interactionCount: 1,
          },
        });
        memberIds.push(m.id);
        const inter = await db.interaction.create({
          data: {
            platform: "instagram",
            accountId: fixture.account.id,
            contentId: fixture.content.id,
            audienceMemberId: m.id,
            externalId: `pc-int-${fixture.tag}-${idx}-${j}`,
            text,
            interactionType: "comment",
            publishedAt: new Date(),
          },
        });
        await db.commentAnalysis.create({
          data: {
            interactionId: inter.id,
            primaryCategory: "RESOURCE_REQUEST",
            topic,
            sentiment: "neutral",
            contentSignal: true,
            inputHash: `pc-hash-${fixture.tag}-${idx}-${j}`,
          },
        });
      }
    }

    const scriptedOutput = [
      {
        topic: "Idea 1",
        evidenceBasis: "2 comments asked for Template.",
        whyAudienceWantsIt: "People want templates.",
        underlyingProblem: "Need starting point.",
        suggestedAngle: "Walkthrough",
        suggestedHook: "Here is the template flow.",
        sourceDemandKeys: ["text:template"],
      },
      {
        topic: "Idea 2",
        evidenceBasis: "2 comments asked for Setup.",
        whyAudienceWantsIt: "Need setup guide.",
        underlyingProblem: "Setup friction.",
        suggestedAngle: "Step by step",
        suggestedHook: "How to set it up.",
        sourceDemandKeys: ["text:setup"],
      },
      {
        topic: "Idea 3",
        evidenceBasis: "2 comments asked for Guide.",
        whyAudienceWantsIt: "Need guide.",
        underlyingProblem: "Clarity gap.",
        suggestedAngle: "Demo",
        suggestedHook: "Quick walkthrough.",
        sourceDemandKeys: ["text:guide"],
      },
    ];

    // 1. Before linking any published post -> NO [PAST_PUBLISHED_PERFORMANCE]
    const providerNoPerf = new ScriptedRecommendationProvider([scriptedOutput]);
    const resWithoutPerf = await generateVideoRecommendations(fixture.account.id, providerNoPerf);
    assert.equal(providerNoPerf.calls[0].userMessage.includes("[PAST_PUBLISHED_PERFORMANCE]"), false);

    // Clear batch 1 persisted recommendations so batch 2 compares the exact same scripted topic across performance vs no-performance inputs
    await db.contentRecommendation.deleteMany({ where: { accountId: fixture.account.id } });

    // 2. Link a post with verified metrics -> includes [PAST_PUBLISHED_PERFORMANCE] while demandStrength stays identical
    const master = await db.masterContent.create({
      data: {
        accountId: fixture.account.id,
        title: "Published Template Reel",
        contentPillar: "Templates",
        status: "published",
        sourceContextJson: JSON.stringify({ topic: "Template", sourceDemandKeys: ["text:template"], evidence: [] }),
      },
    });
    await db.content.update({
      where: { id: fixture.content.id },
      data: { masterContentId: master.id },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixture.content.id,
        snapshotDateKey: "2026-12-09",
        views: 3100,
        reach: 2400,
        saves: 85,
        totalInteractions: 160,
      },
    });

    const providerWithPerf = new ScriptedRecommendationProvider([scriptedOutput]);
    const resWithPerf = await generateVideoRecommendations(fixture.account.id, providerWithPerf);
    assert.equal(providerWithPerf.calls[0].userMessage.includes("[PAST_PUBLISHED_PERFORMANCE]"), true);
    assert.equal(
      resWithPerf.recommendations[0].demandStrength,
      resWithoutPerf.recommendations[0].demandStrength
    );
  } finally {
    await db.contentRecommendation.deleteMany({ where: { accountId: fixture.account.id } });
    await db.analyticsSnapshot.deleteMany({ where: { contentId: fixture.content.id } });
    await db.commentAnalysis.deleteMany({ where: { interaction: { accountId: fixture.account.id } } });
    await db.interaction.deleteMany({ where: { accountId: fixture.account.id } });
    await db.masterContent.deleteMany({ where: { accountId: fixture.account.id } });
    if (memberIds.length > 0) {
      await db.audienceMember.deleteMany({ where: { id: { in: memberIds } } });
    }
    await fixture.cleanup();
  }
});
