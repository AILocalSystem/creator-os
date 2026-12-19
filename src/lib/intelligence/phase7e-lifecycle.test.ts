import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { saveRecommendationAsDraft } from "@/app/opportunities/actions";
import {
  getLinkedPostsForMasterContent,
} from "@/lib/analytics/queries";
import { linkContentToMasterContent } from "@/lib/analytics/reconcile";
import { getCalendarWorkspaceData } from "@/lib/calendar/queries";
import { planMasterContent } from "@/lib/calendar/schedule";
import { evaluateRecommendationOutcome } from "@/lib/intelligence/recommendation-outcome";
import { generateVideoRecommendations } from "@/lib/recommendations/generate-recommendations";
import {
  generateFullScriptForMasterContent,
  getStudioContentById,
  saveManualStudioEdits,
  updateMasterContentReviewStatus,
} from "@/lib/studio/generate-content";
import { createFixture } from "@/test-utils/fixture";
import { ScriptedRecommendationProvider } from "@/test-utils/scripted-recommendation-provider";
import { ScriptedStudioProvider } from "@/test-utils/scripted-studio-provider";

function makeFullScriptOutput() {
  return {
    sections: [
      {
        key: "hook",
        text: "WhatsApp webhook retry pe ek hi message teen baar kyun bhejta hai?",
        estimatedSec: 5,
        deliveryNotes: "Direct camera look.",
      },
      {
        key: "problem",
        text: "Jab network slow hota hai toh webhook same message dubara bhej deta hai.",
        estimatedSec: 9,
      },
      {
        key: "context",
        text: "Agar agent duplicate message check na kare toh customer ko teen replies milte hain.",
        estimatedSec: 9,
      },
      {
        key: "core_explanation",
        text: "Sabse pehle webhook ke baad message ID ko store mein check karo aur duplicate ID wahin stop karo.",
        estimatedSec: 16,
      },
      {
        key: "practical_example",
        text: "Ek clinic workflow mein network delay ke baad bhi sirf ek confirmation message jaata hai.",
        estimatedSec: 11,
      },
      {
        key: "cta",
        text: "Agar webhook flow samajhna hai toh comments mein WEBHOOK likho.",
        estimatedSec: 5,
      },
    ],
    publishingAssets: {
      caption: "Stop duplicate WhatsApp replies on webhook retries with message-ID checks.",
      alternativeCaption: "Simple deduplication step for cleaner WhatsApp AI agents.",
      primaryCta: "Comments mein WEBHOOK likho.",
      keywords: ["whatsapp ai agent", "n8n", "webhook"],
      hashtags: ["#whatsappautomation", "#aiagents", "#n8n"],
      pinnedComment: "Aap duplicate webhooks kaise rokte ho?",
    },
  };
}

test("Phase 7E complete lifecycle: Recommendation -> Studio -> Opt-In Script -> Calendar -> Multi-Post Reconcile -> Independent Outcomes -> Real/Demo Isolation", async () => {
  const realFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `mock-${tag}`,
      status: "connected",
    },
  });

  const memberIds: string[] = [];
  const createdContentIds: string[] = [];

  try {
    // Seed 3 verified past Reels under "WhatsApp AI Agents" with Insights + enquiries
    for (let idx = 0; idx < 3; idx++) {
      const post = await db.content.create({
        data: {
          accountId: realFixture.account.id,
          platform: "instagram",
          platformContentId: `seed-reel-${tag}-${idx}`,
          contentType: "reel",
          mediaProductType: "REELS",
          caption: `WhatsApp AI Agent walkthrough ${idx + 1}`,
          publishedAt: new Date(Date.now() - (idx + 10) * 86_400_000),
        },
      });
      createdContentIds.push(post.id);

      await db.contentClassification.create({
        data: {
          contentId: post.id,
          accountId: realFixture.account.id,
          pillar: "WhatsApp AI Agents",
          hookPattern: "problem_callout",
          ctaType: "keyword_comment",
          classificationSource: "manual",
          manuallyVerified: true,
        },
      });

      await db.analyticsSnapshot.create({
        data: {
          contentId: post.id,
          snapshotDateKey: `2026-12-0${idx + 1}`,
          status: "ok",
          views: 2000 + idx * 100,
          reach: 1500,
          likes: 50,
          comments: 10,
          saves: 30, // ~2.0% save rate
          shares: 10,
          totalInteractions: 100,
        },
      });

      if (idx === 0) {
        const member = await db.audienceMember.create({
          data: {
            platform: "instagram",
            platformUserId: `lead-user-${tag}`,
            username: `buyer_${tag}`,
            interactionCount: 1,
          },
        });
        memberIds.push(member.id);
        await db.lead.create({
          data: {
            audienceMemberId: member.id,
            contentId: post.id,
            platform: "instagram",
            intent: "AI_AGENT_BUILD",
            stage: "qualified",
            status: "new",
            score: 85,
          },
        });
      }
    }

    // Seed 3 distinct recurring Audience Demands (>=2 comments each) on realFixture.content
    const demandSeeds: Array<[string, string]> = [
      ["Template", "AI Automations"],
      ["Setup", "WhatsApp AI Agents"],
      ["Guide me", "Workflows"],
    ];
    for (const [text, topic] of demandSeeds) {
      for (let i = 0; i < 2; i++) {
        const member = await db.audienceMember.create({
          data: {
            platform: "instagram",
            platformUserId: `demand-${tag}-${topic}-${i}`,
            username: `user_${tag}_${i}`,
            interactionCount: 1,
          },
        });
        memberIds.push(member.id);
        const comment = await db.interaction.create({
          data: {
            platform: "instagram",
            accountId: realFixture.account.id,
            contentId: realFixture.content.id,
            audienceMemberId: member.id,
            externalId: `ext-${tag}-${topic}-${i}`,
            text,
            interactionType: "comment",
            publishedAt: new Date(),
          },
        });
        await db.commentAnalysis.create({
          data: {
            interactionId: comment.id,
            primaryCategory: "TUTORIAL_REQUEST",
            topic,
            sentiment: "neutral",
            contentSignal: true,
            businessSignal: i === 0,
            communitySignal: false,
            requiresReply: true,
            requiresHumanReview: false,
            confidence: 0.9,
            inputHash: `h-${tag}-${topic}-${i}`,
          },
        });
      }
    }

    // 1. Generate recommendation via 3-signal engine
    const recProvider = new ScriptedRecommendationProvider([
      [
        {
          topic: "Fix Duplicate WhatsApp Webhook Retries",
          mainTopic: "WhatsApp AI Agents",
          citedPerformanceTopic: "WhatsApp AI Agents",
          whyRelevant: "Combines WhatsApp setup demand with verified save rate & enquiries.",
          suggestedVideoStyle: "demo_walkthrough",
          evidenceBasis: "2 comments asked for Setup.",
          whyAudienceWantsIt: "Builders hit duplicate webhook triggers.",
          underlyingProblem: "Retries aren't deduplicated.",
          suggestedAngle: "Message-ID guard before running the AI agent.",
          suggestedHook: "Ek hi WhatsApp message teen baar kyun jaata hai?",
          experiment: {
            whatToChangeOrTest: "Open with live webhook screen demo before explaining theory.",
            whatToObserve: "Compare Save Rate and comment enquiries against 2.0% / 2,100 views baseline.",
          },
          sourceDemandKeys: ["text:setup"],
        },
        {
          topic: "Starter AI Automation Template Flow",
          evidenceBasis: "2 comments asked for Template.",
          whyAudienceWantsIt: "Audience wants starter flow.",
          underlyingProblem: "Blank canvas friction.",
          suggestedAngle: "Simple 3-node starter.",
          suggestedHook: "Zero se workflow kaise banayein?",
          sourceDemandKeys: ["text:template"],
        },
        {
          topic: "Step-by-step Workflow Guide",
          evidenceBasis: "2 comments asked for Guide me.",
          whyAudienceWantsIt: "Audience wants clear steps.",
          underlyingProblem: "Setup confusion.",
          suggestedAngle: "Mental model first.",
          suggestedHook: "Pehle yeh 3 steps samjho.",
          sourceDemandKeys: ["text:guide"],
        },
      ],
    ]);

    const genRecs = await generateVideoRecommendations(realFixture.account.id, recProvider);
    assert.equal(genRecs.recommendations.length, 3);
    const whatsappRec = genRecs.recommendations.find(
      (r) => r.topic === "Fix Duplicate WhatsApp Webhook Retries"
    );
    assert.ok(whatsappRec);
    assert.equal(whatsappRec!.performanceEvidence?.matchedMainTopic, "WhatsApp AI Agents");
    assert.equal(whatsappRec!.performanceEvidence?.medianViews, 2100);

    // 2. Save to Studio + test duplicate-save idempotency
    const saved1 = await saveRecommendationAsDraft({
      accountId: realFixture.account.id,
      recommendationId: whatsappRec!.id,
      topic: whatsappRec!.topic,
    });
    assert.equal(saved1.ok, true);
    if (!saved1.ok) return;

    const saved2 = await saveRecommendationAsDraft({
      accountId: realFixture.account.id,
      recommendationId: whatsappRec!.id,
      topic: whatsappRec!.topic,
    });
    assert.equal(saved2.ok, true);
    if (!saved2.ok) return;
    assert.equal(saved2.id, saved1.id, "Duplicate save click must return the same Studio draft");

    // 3 & 4. Generate script + publishing assets with opt-in account learning, then edit script
    const studioProvider = new ScriptedStudioProvider({
      fullResponses: [makeFullScriptOutput()],
    });
    const genScript = await generateFullScriptForMasterContent(
      saved1.id,
      [realFixture.account.id],
      studioProvider,
      { includeAccountLearning: true },
      { includeAccountLearning: true }
    );
    assert.equal(genScript.ok, true);
    if (!genScript.ok) return;
    assert.equal(genScript.item.generationMeta?.usedAccountLearning, true);
    assert.ok(
      studioProvider.fullCalls[0].userMessage.includes("<verified_account_learnings>"),
      "Opt-in must send verified account learnings to Studio prompt"
    );
    assert.ok(
      studioProvider.fullCalls[0].userMessage.includes("WhatsApp AI Agents"),
      "Verified winning topic must appear inside <verified_account_learnings>"
    );

    const edited = await saveManualStudioEdits(
      saved1.id,
      [realFixture.account.id],
      {
        sections: [
          {
            key: "hook",
            text: "Edited Hook: Ek hi WhatsApp reply teen baar kyun jaata hai?",
          },
        ],
      },
      genScript.item.updatedAt
    );
    assert.equal(edited.ok, true);
    if (!edited.ok) return;

    // 5. Approve & plan on Calendar while preserving recommendation & experiment context
    const approved = await updateMasterContentReviewStatus(
      saved1.id,
      [realFixture.account.id],
      "approve"
    );
    assert.equal(approved.ok, true);
    if (!approved.ok) return;

    const planned = await planMasterContent(saved1.id, [realFixture.account.id], {
      date: "2027-06-15",
      time: "19:00",
      timezone: "Asia/Kolkata",
      expectedUpdatedAt: approved.item.updatedAt,
      now: new Date("2027-01-01T00:00:00.000Z"),
    });
    assert.equal(planned.ok, true);
    if (!planned.ok) return;
    assert.equal(planned.item.status, "scheduled");

    const calData = await getCalendarWorkspaceData(
      [
        {
          id: realFixture.account.id,
          platform: "instagram",
          username: realFixture.account.username,
          displayName: null,
        },
      ],
      {
        view: "month",
        anchorDate: "2027-06-15",
        now: new Date("2027-01-01T00:00:00.000Z"),
      }
    );
    assert.equal(calData.planningInsights.recommendationBackedCount, 1);
    assert.equal(calData.planningInsights.activeExperiments.length, 1);
    assert.equal(
      calData.planningInsights.activeExperiments[0].whatToChangeOrTest,
      "Open with live webhook screen demo before explaining theory."
    );

    // 6. Simulate manual Instagram publication (2 separate published posts) & reconcile both
    const publishedPost1 = await db.content.create({
      data: {
        accountId: realFixture.account.id,
        platform: "instagram",
        platformContentId: `pub-1-${tag}`,
        contentType: "reel",
        mediaProductType: "REELS",
        caption: "Published Reel 1 — WhatsApp webhook fix",
        publishedAt: new Date("2027-06-15T14:00:00.000Z"),
      },
    });
    createdContentIds.push(publishedPost1.id);
    await db.analyticsSnapshot.create({
      data: {
        contentId: publishedPost1.id,
        snapshotDateKey: "2027-06-18",
        status: "ok",
        views: 4200, // +100% vs 2100 baseline
        reach: 3000, // +100% vs 1500 baseline
        likes: 180,
        comments: 30,
        saves: 90, // 3.0% save rate vs 2.0%
        shares: 30,
        totalInteractions: 330, // 11.0% ER
      },
    });

    const publishedPost2 = await db.content.create({
      data: {
        accountId: realFixture.account.id,
        platform: "instagram",
        platformContentId: `pub-2-${tag}`,
        contentType: "reel",
        mediaProductType: "REELS",
        caption: "Published Reel 2 — Follow-up webhook recap",
        publishedAt: new Date("2027-06-17T14:00:00.000Z"),
      },
    });
    createdContentIds.push(publishedPost2.id);
    await db.analyticsSnapshot.create({
      data: {
        contentId: publishedPost2.id,
        snapshotDateKey: "2027-06-20",
        status: "ok",
        views: 1100, // declined vs baseline
        reach: 900,
        likes: 20,
        comments: 2,
        saves: 5, // declined save rate
        shares: 2,
        totalInteractions: 29,
      },
    });

    // Reconcile Post 1 -> succeeds
    const link1 = await linkContentToMasterContent([realFixture.account.id], {
      contentId: publishedPost1.id,
      masterContentId: saved1.id,
      markMasterContentPublished: true,
    });
    assert.equal(link1.ok, true);

    // Repeated reconciliation of same post -> idempotent without error or duplicate link
    const repeatLink1 = await linkContentToMasterContent([realFixture.account.id], {
      contentId: publishedPost1.id,
      masterContentId: saved1.id,
    });
    assert.equal(repeatLink1.ok, true);

    // Reconcile Post 2 onto same MasterContent -> requires duplicate link confirmation, then succeeds
    const link2NeedsConfirm = await linkContentToMasterContent([realFixture.account.id], {
      contentId: publishedPost2.id,
      masterContentId: saved1.id,
    });
    assert.equal(link2NeedsConfirm.ok, false);
    if (!link2NeedsConfirm.ok) {
      assert.equal(link2NeedsConfirm.code, "duplicate_link_confirmation_required");
    }

    const link2Confirmed = await linkContentToMasterContent([realFixture.account.id], {
      contentId: publishedPost2.id,
      masterContentId: saved1.id,
      allowMultipleSamePlatformLinks: true,
    });
    assert.equal(link2Confirmed.ok, true);

    // 7 & 8. Verify independent unmerged post histories and outcome evaluation vs baseline
    const linkedSummaries = await getLinkedPostsForMasterContent(saved1.id, [
      realFixture.account.id,
    ]);
    assert.equal(linkedSummaries.length, 2);

    const studioItem = await getStudioContentById(saved1.id, [realFixture.account.id]);
    assert.ok(studioItem?.sourceContext?.experiment);

    const summary1 = linkedSummaries.find((p) => p.contentId === publishedPost1.id)!;
    const summary2 = linkedSummaries.find((p) => p.contentId === publishedPost2.id)!;
    const outcome1 = evaluateRecommendationOutcome({
      contentId: summary1.contentId,
      actual: {
        views: summary1.views,
        reach: summary1.reach,
        engagementRateByReach: summary1.engagementRateByReach,
        saveRateByReach: summary1.saveRateByReach,
        attributedLeadCount: summary1.leadCount,
        snapshotStatus: summary1.snapshotStatus,
      },
      currentPeerBaseline: { medianViews: summary1.baselineMedianViews },
      sourceContext: studioItem!.sourceContext,
    });
    const outcome2 = evaluateRecommendationOutcome({
      contentId: summary2.contentId,
      actual: {
        views: summary2.views,
        reach: summary2.reach,
        engagementRateByReach: summary2.engagementRateByReach,
        saveRateByReach: summary2.saveRateByReach,
        attributedLeadCount: summary2.leadCount,
        snapshotStatus: summary2.snapshotStatus,
      },
      currentPeerBaseline: { medianViews: summary2.baselineMedianViews },
      sourceContext: studioItem!.sourceContext,
    });

    assert.ok(outcome1.improvedCount >= 3, "Post 1 beat baseline on views, reach, saves, ER");
    assert.ok(outcome2.declinedCount >= 2, "Post 2 trailed baseline independently without merging");
    assert.ok(outcome1.causationNote.includes("not that the idea or experiment caused it"));
    assert.equal(
      outcome1.experimentReview?.whatToChangeOrTest,
      "Open with live webhook screen demo before explaining theory."
    );

    // 9 & 10. Real/Demo isolation checks
    const demoAttemptRecPosts = await getLinkedPostsForMasterContent(saved1.id, [
      demoAccount.id,
    ]);
    assert.deepEqual(demoAttemptRecPosts, []);

    const demoAttemptReconcile = await linkContentToMasterContent([demoAccount.id], {
      contentId: publishedPost1.id,
      masterContentId: saved1.id,
    });
    assert.equal(demoAttemptReconcile.ok, false);
    if (!demoAttemptReconcile.ok) {
      assert.equal(demoAttemptReconcile.code, "forbidden");
    }
  } finally {
    await db.contentRecommendation.deleteMany({
      where: { accountId: realFixture.account.id },
    });
    await db.contentClassification.deleteMany({
      where: { accountId: realFixture.account.id },
    });
    await db.lead.deleteMany({
      where: { audienceMemberId: { in: memberIds } },
    });
    await db.commentAnalysis.deleteMany({
      where: { interaction: { accountId: realFixture.account.id } },
    });
    await db.interaction.deleteMany({
      where: { accountId: realFixture.account.id },
    });
    await db.analyticsSnapshot.deleteMany({
      where: { contentId: { in: createdContentIds } },
    });
    await db.content.deleteMany({
      where: { id: { in: createdContentIds } },
    });
    await db.masterContent.deleteMany({
      where: { accountId: realFixture.account.id },
    });
    if (memberIds.length > 0) {
      await db.audienceMember.deleteMany({ where: { id: { in: memberIds } } });
    }
    await db.account.deleteMany({ where: { id: demoAccount.id } });
    await realFixture.cleanup();
  }
});
