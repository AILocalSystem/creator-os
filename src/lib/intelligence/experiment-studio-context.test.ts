import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { discoverContentPatterns } from "./pattern-discovery";
import { getPerformanceIntelligenceData } from "./performance-intelligence";
import { evaluateRecommendationOutcome } from "./recommendation-outcome";
import { resolveExperimentStudioContext } from "./experiment-studio-context";

async function seedVerifiedReel(params: {
  accountId: string;
  platformContentId: string;
  title: string;
  pillar: string;
  hookPattern: string;
  ctaType: string;
  editorialFormat?: string;
  views: number;
  reach: number;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  audienceMemberId?: string;
  enquiryCount?: number;
}) {
  const content = await db.content.create({
    data: {
      accountId: params.accountId,
      platform: "instagram",
      platformContentId: params.platformContentId,
      contentType: "reel",
      mediaProductType: "REELS",
      title: params.title,
      caption: `${params.title} caption`,
      publishedAt: new Date("2026-12-01T12:00:00.000Z"),
    },
  });

  await db.contentClassification.create({
    data: {
      contentId: content.id,
      accountId: params.accountId,
      pillar: params.pillar,
      hookPattern: params.hookPattern,
      ctaType: params.ctaType,
      editorialFormat: params.editorialFormat ?? "talking_head_reel",
      classificationSource: "manual",
      manuallyVerified: true,
    },
  });

  await db.analyticsSnapshot.create({
    data: {
      contentId: content.id,
      capturedAt: new Date("2026-12-10T12:00:00.000Z"),
      status: "ok",
      views: params.views,
      reach: params.reach,
      likes: params.likes,
      comments: params.comments,
      saves: params.saves,
      shares: params.shares,
      totalInteractions:
        params.likes + params.comments + params.saves + params.shares,
    },
  });

  if (params.enquiryCount && params.enquiryCount > 0 && params.audienceMemberId) {
    for (let i = 0; i < params.enquiryCount; i += 1) {
      await db.lead.create({
        data: {
          contentId: content.id,
          audienceMemberId: params.audienceMemberId,
          platform: "instagram",
          intent: "CONSULTING",
          stage: "high_intent",
          status: "new",
          score: 85,
          scoreFactors: JSON.stringify(["Expressed consulting intent"]),
        },
      });
    }
  }

  return content;
}

test("resolveExperimentStudioContext resolves genuine experiment and sourcePost contexts without fabricating demand data", async () => {
  const fixture = await createFixture();
  const otherFixture = await createFixture();

  try {
    // Empty inputs return null
    assert.equal(
      await resolveExperimentStudioContext(fixture.account.id, {}),
      null
    );

    const post1 = await seedVerifiedReel({
      accountId: fixture.account.id,
      platformContentId: `exp-1-${fixture.tag}`,
      title: "WhatsApp Webhook Deduplication",
      pillar: "WhatsApp AI",
      hookPattern: "problem_callout",
      ctaType: "keyword_comment",
      editorialFormat: "screen_demo_reel",
      views: 2400,
      reach: 1800,
      likes: 120,
      comments: 14,
      saves: 90,
      shares: 25,
      audienceMemberId: fixture.audienceMember.id,
      enquiryCount: 2,
    });

    const post2 = await seedVerifiedReel({
      accountId: fixture.account.id,
      platformContentId: `exp-2-${fixture.tag}`,
      title: "WhatsApp Template Approvals",
      pillar: "WhatsApp AI",
      hookPattern: "direct_howto",
      ctaType: "link_in_bio",
      editorialFormat: "talking_head_reel",
      views: 1800,
      reach: 1400,
      likes: 95,
      comments: 8,
      saves: 56,
      shares: 12,
    });

    const post3 = await seedVerifiedReel({
      accountId: fixture.account.id,
      platformContentId: `exp-3-${fixture.tag}`,
      title: "WhatsApp Bot Fallbacks",
      pillar: "WhatsApp AI",
      hookPattern: "statement",
      ctaType: "save_share",
      views: 1500,
      reach: 1200,
      likes: 70,
      comments: 5,
      saves: 48,
      shares: 10,
    });

    // Unverified post with AI tags only (must NOT leak unverified pillar/format)
    const unverifiedPost = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `unv-${fixture.tag}`,
        contentType: "reel",
        mediaProductType: "REELS",
        title: "Unverified Post Idea",
        publishedAt: new Date("2026-12-05T12:00:00.000Z"),
      },
    });
    await db.contentClassification.create({
      data: {
        contentId: unverifiedPost.id,
        accountId: fixture.account.id,
        pillar: "Unverified Secret Pillar",
        editorialFormat: "screen_demo_reel",
        classificationSource: "ai_inferred",
        manuallyVerified: false,
      },
    });

    // Foreign post on another account
    const foreignPost = await seedVerifiedReel({
      accountId: otherFixture.account.id,
      platformContentId: `foreign-${otherFixture.tag}`,
      title: "Foreign Account Post",
      pillar: "Foreign Topic",
      hookPattern: "question",
      ctaType: "dm_inquiry",
      views: 5000,
      reach: 4000,
      likes: 200,
      comments: 20,
      saves: 100,
      shares: 40,
    });

    const intel = await getPerformanceIntelligenceData([fixture.account], {
      range: "all",
      accountId: fixture.account.id,
    });
    const patterns = discoverContentPatterns(intel, {
      accountId: fixture.account.id,
    });
    assert.ok(patterns.experiments.length > 0, "Expected deterministic experiments");

    const targetExp = patterns.experiments[0];
    const expCtx = await resolveExperimentStudioContext(fixture.account.id, {
      experimentId: targetExp.id,
    });
    assert.ok(expCtx, "Expected experiment context to resolve");
    assert.equal(expCtx.evidenceBasis, "Experiment from What Can I Learn?");
    assert.deepEqual(expCtx.sourceDemandKeys, []);
    assert.deepEqual(expCtx.evidence, []);
    assert.equal(expCtx.mainTopic, "WhatsApp AI");
    assert.equal(expCtx.performanceEvidence?.matchedMainTopic, "WhatsApp AI");
    assert.equal(expCtx.performanceEvidence?.matchedPostCount, 3);
    assert.equal(expCtx.performanceEvidence?.medianViews, 1800);
    assert.equal(expCtx.businessEvidence?.matchedTopicEnquiries, 2);
    assert.equal(
      expCtx.experiment?.whatToChangeOrTest,
      targetExp.whatToChangeOrTest
    );

    // Source post context (verified)
    const postCtx = await resolveExperimentStudioContext(fixture.account.id, {
      sourcePostId: post1.id,
    });
    assert.ok(postCtx, "Expected source post context to resolve");
    assert.equal(postCtx.evidenceBasis, "Inspired by past post");
    assert.deepEqual(postCtx.sourceDemandKeys, []);
    assert.deepEqual(postCtx.evidence, []);
    assert.equal(postCtx.mainTopic, "WhatsApp AI");
    assert.equal(postCtx.suggestedVideoStyle, "screen_demo_reel");
    assert.deepEqual(postCtx.experiment?.supportingPostIds, [post1.id]);
    assert.equal(
      postCtx.experiment?.whatToChangeOrTest,
      "Create a fresh follow-up or variation building on this past post."
    );
    assert.ok(
      postCtx.performanceEvidence?.supportingPosts.some((p) => p.id === post1.id)
    );

    // Evaluate outcome loop compatibility
    const outcome = evaluateRecommendationOutcome({
      contentId: post2.id,
      actual: {
        views: 3000,
        reach: 2200,
        engagementRateByReach: 8.5,
        saveRateByReach: 6.0,
        attributedLeadCount: 3,
        snapshotStatus: "ok",
      },
      sourceContext: expCtx,
    });
    assert.equal(outcome.hasRecommendationContext, true);
    assert.ok(outcome.improvedCount >= 1);
    assert.equal(
      outcome.experimentReview?.whatToChangeOrTest,
      targetExp.whatToChangeOrTest
    );

    // Unverified post never exposes unverified pillar or format
    const unverifiedCtx = await resolveExperimentStudioContext(
      fixture.account.id,
      { sourcePostId: unverifiedPost.id }
    );
    assert.ok(unverifiedCtx);
    assert.equal(unverifiedCtx.mainTopic, null);
    assert.equal(unverifiedCtx.suggestedVideoStyle, null);
    assert.deepEqual(unverifiedCtx.experiment?.supportingPostIds, [
      unverifiedPost.id,
    ]);

    // Cross-account isolation blocks foreign post
    const foreignBlocked = await resolveExperimentStudioContext(
      fixture.account.id,
      { sourcePostId: foreignPost.id }
    );
    assert.equal(foreignBlocked, null);

    // Missing experiment/post returns null
    const unknownCtx = await resolveExperimentStudioContext(fixture.account.id, {
      experimentId: "non-existent-exp",
      sourcePostId: "non-existent-post",
    });
    assert.equal(unknownCtx, null);
  } finally {
    await db.lead.deleteMany({
      where: {
        content: {
          accountId: { in: [fixture.account.id, otherFixture.account.id] },
        },
      },
    });
    await db.analyticsSnapshot.deleteMany({
      where: {
        content: {
          accountId: { in: [fixture.account.id, otherFixture.account.id] },
        },
      },
    });
    await db.contentClassification.deleteMany({
      where: { accountId: { in: [fixture.account.id, otherFixture.account.id] } },
    });
    await db.content.deleteMany({
      where: {
        accountId: { in: [fixture.account.id, otherFixture.account.id] },
        id: { notIn: [fixture.content.id, otherFixture.content.id] },
      },
    });
    await otherFixture.cleanup();
    await fixture.cleanup();
  }
});
