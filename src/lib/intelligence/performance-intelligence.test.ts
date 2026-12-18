import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import {
  SAMPLE_CONFIDENCE_DISCLOSURE,
  SAMPLE_CONFIDENCE_LABELS,
  compareMetricToPeerMedian,
  computePostAgeInfo,
  computeViewsPerReachedAccount,
  formatSampleComparisonLabel,
  getSampleConfidenceTier,
  normalizeCanonicalFormat,
} from "./performance-metrics";
import { saveContentClassification } from "./classify-content";
import {
  getPerformanceIntelligenceData,
  resolveVerifiedClassification,
} from "./performance-intelligence";

const NOW = new Date("2026-12-18T12:00:00.000Z");

// ---------------------------------------------------------------------------
// 14. Client-safety check on performance-metrics.ts
// ---------------------------------------------------------------------------
test("14. performance-metrics.ts is strictly client-safe (no db, env, prisma, or node:* imports)", () => {
  const filePath = path.join(
    process.cwd(),
    "src",
    "lib",
    "intelligence",
    "performance-metrics.ts"
  );
  const content = fs.readFileSync(filePath, "utf8");
  const forbiddenPatterns = [
    { label: "@/lib/db", regex: /["']@\/lib\/db["']/ },
    { label: "@/lib/env", regex: /["']@\/lib\/env["']/ },
    { label: "@prisma/client", regex: /["']@prisma\/client["']/ },
    { label: "node:", regex: /["']node:[^"']+["']/ },
  ];
  for (const { label, regex } of forbiddenPatterns) {
    assert.equal(
      regex.test(content),
      false,
      `performance-metrics.ts must not reference or import ${label}`
    );
  }
});

// ---------------------------------------------------------------------------
// 2, 3, 4, 5, 12. Pure metric comparisons, confidence tiers, null/zero/pctDiff
// ---------------------------------------------------------------------------
test("2 & 4. Median benchmarks (odd/even peers) and sample-size confidence tier boundaries", () => {
  assert.equal(getSampleConfidenceTier(0), "insufficient");
  assert.equal(getSampleConfidenceTier(2), "insufficient");
  assert.equal(getSampleConfidenceTier(3), "low");
  assert.equal(getSampleConfidenceTier(4), "low");
  assert.equal(getSampleConfidenceTier(5), "moderate");
  assert.equal(getSampleConfidenceTier(9), "moderate");
  assert.equal(getSampleConfidenceTier(10), "strong");
  assert.equal(getSampleConfidenceTier(25), "strong");
  assert.equal(SAMPLE_CONFIDENCE_LABELS.insufficient, "Too Few Posts Yet (< 3)");
  assert.equal(SAMPLE_CONFIDENCE_LABELS.low, "Early History (3–4 Posts)");
  assert.equal(SAMPLE_CONFIDENCE_LABELS.moderate, "Steady History (5–9 Posts)");
  assert.equal(SAMPLE_CONFIDENCE_LABELS.strong, "Compared with 10+ Other Posts");
  assert.ok(SAMPLE_CONFIDENCE_DISCLOSURE.includes("Too Few <3"));
  assert.ok(SAMPLE_CONFIDENCE_DISCLOSURE.includes("Early 3–4"));
  assert.ok(SAMPLE_CONFIDENCE_DISCLOSURE.includes("Steady 5–9"));
  assert.ok(SAMPLE_CONFIDENCE_DISCLOSURE.includes("Compared with 10+"));
  assert.ok(SAMPLE_CONFIDENCE_DISCLOSURE.includes("not statistical guarantees"));

  assert.equal(
    formatSampleComparisonLabel("strong", 13, "Reels"),
    "Compared with 13 Other Reels"
  );
  assert.equal(
    formatSampleComparisonLabel("moderate", 7, "Carousels"),
    "Steady History (7 Other Carousels)"
  );
  assert.equal(
    formatSampleComparisonLabel("low", 4, "Posts"),
    "Early History (4 Other Posts)"
  );
  assert.equal(
    formatSampleComparisonLabel("insufficient", 2, "Reels"),
    "Too Few Reels Yet (< 3)"
  );
  assert.equal(
    formatSampleComparisonLabel("strong", 10),
    "Compared with 10 Other Posts"
  );
  assert.equal(
    formatSampleComparisonLabel("insufficient"),
    SAMPLE_CONFIDENCE_LABELS.insufficient
  );
  assert.equal(
    formatSampleComparisonLabel("low"),
    SAMPLE_CONFIDENCE_LABELS.low
  );
  assert.equal(
    formatSampleComparisonLabel("moderate"),
    SAMPLE_CONFIDENCE_LABELS.moderate
  );
  assert.equal(
    formatSampleComparisonLabel("strong"),
    SAMPLE_CONFIDENCE_LABELS.strong
  );
  assert.equal(
    formatSampleComparisonLabel("strong", Number.NaN, "Reels"),
    SAMPLE_CONFIDENCE_LABELS.strong
  );

  // Insufficient (<3) returns null baselineMedian, null diffs, unavailable direction
  const insuff = compareMetricToPeerMedian(500, [100, 200, null, undefined], {
    metricLabel: "Views",
  });
  assert.equal(insuff.sampleCount, 2);
  assert.equal(insuff.confidenceTier, "insufficient");
  assert.equal(insuff.baselineMedian, null);
  assert.equal(insuff.absoluteDiff, null);
  assert.equal(insuff.pctDiff, null);
  assert.equal(insuff.direction, "unavailable");

  // Odd peers (n = 3 -> Low): [100, 500, 300] -> median 300
  const lowOdd = compareMetricToPeerMedian(450, [100, 500, 300], {
    metricLabel: "Views",
  });
  assert.equal(lowOdd.sampleCount, 3);
  assert.equal(lowOdd.confidenceTier, "low");
  assert.equal(lowOdd.baselineMedian, 300);
  assert.equal(lowOdd.absoluteDiff, 150);
  assert.equal(lowOdd.pctDiff, 50);
  assert.equal(lowOdd.direction, "above");

  // Even peers (n = 4 -> Low): [100, 200, 400, 800] -> median 300
  const lowEven = compareMetricToPeerMedian(270, [800, 100, 400, 200], {
    metricLabel: "Views",
  });
  assert.equal(lowEven.sampleCount, 4);
  assert.equal(lowEven.confidenceTier, "low");
  assert.equal(lowEven.baselineMedian, 300);
  assert.equal(lowEven.absoluteDiff, -30);
  assert.equal(lowEven.pctDiff, -10);
  assert.equal(lowEven.direction, "near");

  // Moderate (n = 5)
  const mod = compareMetricToPeerMedian(60, [100, 100, 100, 100, 100]);
  assert.equal(mod.sampleCount, 5);
  assert.equal(mod.confidenceTier, "moderate");
  assert.equal(mod.pctDiff, -40);
  assert.equal(mod.direction, "below");

  // Strong (n = 10)
  const strong = compareMetricToPeerMedian(
    120,
    [100, 100, 100, 100, 100, 100, 100, 100, 100, 100]
  );
  assert.equal(strong.sampleCount, 10);
  assert.equal(strong.confidenceTier, "strong");
  assert.equal(strong.direction, "above"); // exactly +20% -> above
});

test("5 & 12. Null/status preservation, baseline===0, negative baseline, and neutral direction", () => {
  // Missing / null actual never coerced to 0
  const missingActual = compareMetricToPeerMedian(null, [100, 200, 300], {
    metricLabel: "Avg Watch Time",
    status: "unsupported",
  });
  assert.equal(missingActual.actual, null);
  assert.equal(missingActual.baselineMedian, 200);
  assert.equal(missingActual.absoluteDiff, null);
  assert.equal(missingActual.pctDiff, null);
  assert.equal(missingActual.direction, "unavailable");
  assert.equal(missingActual.status, "unsupported");
  assert.ok(missingActual.limitations.some((l) => l.includes("Not provided by Instagram")));

  // Explicit 0 actual IS preserved as 0 (not null)
  const zeroActual = compareMetricToPeerMedian(0, [10, 20, 30], {
    metricLabel: "Saves",
    status: "ok",
  });
  assert.equal(zeroActual.actual, 0);
  assert.equal(zeroActual.baselineMedian, 20);
  assert.equal(zeroActual.absoluteDiff, -20);
  assert.equal(zeroActual.pctDiff, -100);
  assert.equal(zeroActual.direction, "below");

  // baselineMedian === 0 gives valid absoluteDiff, null pctDiff, neutral direction, explicit limitation
  const zeroBaseline = compareMetricToPeerMedian(3, [0, 0, 0, 1, 0], {
    metricLabel: "Attributed Leads",
  });
  assert.equal(zeroBaseline.actual, 3);
  assert.equal(zeroBaseline.baselineMedian, 0);
  assert.equal(zeroBaseline.absoluteDiff, 3);
  assert.equal(zeroBaseline.pctDiff, null);
  assert.equal(zeroBaseline.direction, "neutral");
  assert.ok(
    zeroBaseline.limitations.some((l) =>
      l.includes("Percentage change hidden because your usual post is 0")
    )
  );

  // Negative baseline edge case gives valid absoluteDiff, null pctDiff
  const negBaseline = compareMetricToPeerMedian(5, [-2, -4, -6], {
    metricLabel: "Net Delta",
  });
  assert.equal(negBaseline.baselineMedian, -4);
  assert.equal(negBaseline.absoluteDiff, 9);
  assert.equal(negBaseline.pctDiff, null);
  assert.equal(negBaseline.direction, "neutral");

  // Neutral interpretation (viewsPerReachedAccount) NEVER returns "above" or "below"
  assert.equal(computeViewsPerReachedAccount(3000, 1000), 3);
  assert.equal(computeViewsPerReachedAccount(1000, 0), null);
  assert.equal(computeViewsPerReachedAccount(null, 1000), null);

  const neutralComp = compareMetricToPeerMedian(3.0, [1.1, 1.2, 1.3], {
    metricLabel: "Views per Reached Account",
    interpretDirection: "neutral",
  });
  assert.equal(neutralComp.direction, "neutral");
  assert.ok(neutralComp.pctDiff !== null && neutralComp.pctDiff > 100);

  const neutralUnavailable = compareMetricToPeerMedian(null, [1.1, 1.2, 1.3], {
    metricLabel: "Views per Reached Account",
    interpretDirection: "neutral",
  });
  assert.equal(neutralUnavailable.direction, "unavailable");

  // Canonical format normalization
  assert.equal(normalizeCanonicalFormat("REELS", "reel"), "REEL");
  assert.equal(normalizeCanonicalFormat("REEL", null), "REEL");
  assert.equal(normalizeCanonicalFormat("CAROUSEL_ALBUM", "carousel"), "CAROUSEL");
  assert.equal(normalizeCanonicalFormat("CAROUSEL", null), "CAROUSEL");
  assert.equal(normalizeCanonicalFormat("FEED", "carousel"), "CAROUSEL");
  assert.equal(normalizeCanonicalFormat("IMAGE", "post"), "POST");
  assert.equal(normalizeCanonicalFormat("FEED", "post"), "POST");
  assert.equal(normalizeCanonicalFormat("POST", null), "POST");
  assert.equal(normalizeCanonicalFormat("STORY", null), "STORY");
});

// ---------------------------------------------------------------------------
// 6. Post age & maturity helper
// ---------------------------------------------------------------------------
test("6. computePostAgeInfo uses snapshotCapturedAt ?? now, assigns buckets, and never divides cumulative stats by days", () => {
  const pub = "2026-12-01T00:00:00.000Z";
  const snapEarly = "2026-12-05T12:00:00.000Z"; // 4.5d at capture
  const nowLater = "2026-12-20T00:00:00.000Z"; // 19.0d current

  const early = computePostAgeInfo(pub, snapEarly, nowLater);
  assert.equal(early.postAgeAtCaptureDays, 4.5);
  assert.equal(early.postAgeCurrentDays, 19);
  assert.equal(early.ageBucket, "early_0_7d");
  assert.equal(early.usedNowFallback, false);

  const establishing = computePostAgeInfo(
    "2026-12-01T00:00:00.000Z",
    "2026-12-15T00:00:00.000Z",
    nowLater
  );
  assert.equal(establishing.postAgeAtCaptureDays, 14);
  assert.equal(establishing.ageBucket, "establishing_7_30d");

  const mature = computePostAgeInfo(
    "2026-11-01T00:00:00.000Z",
    "2026-12-05T00:00:00.000Z",
    nowLater
  );
  assert.equal(mature.postAgeAtCaptureDays, 34);
  assert.equal(mature.ageBucket, "mature_30d_plus");

  // Fallback to now when snapshotCapturedAt is null
  const fallback = computePostAgeInfo(
    "2026-12-12T00:00:00.000Z",
    null,
    "2026-12-18T00:00:00.000Z"
  );
  assert.equal(fallback.postAgeAtCaptureDays, 6);
  assert.equal(fallback.ageBucket, "early_0_7d");
  assert.equal(fallback.usedNowFallback, true);

  // Missing publishedAt -> unknown
  const unknown = computePostAgeInfo(null, snapEarly, nowLater);
  assert.equal(unknown.postAgeAtCaptureDays, null);
  assert.equal(unknown.postAgeCurrentDays, null);
  assert.equal(unknown.ageBucket, "unknown");
});

// ---------------------------------------------------------------------------
// 9 & 10. Pure classification resolution precedence
// ---------------------------------------------------------------------------
test("9 & 10. resolveVerifiedClassification enforces MasterContent > manuallyVerified > unverified/staged AI nulling", () => {
  // MasterContent wins over ContentClassification
  const masterWins = resolveVerifiedClassification({
    contentDuration: 40,
    masterContent: {
      contentPillar: "AI Agents",
      format: "talking_head_reel",
      hook: "Fallback hook",
      cta: "Fallback CTA",
      briefJson: JSON.stringify({
        audience: "Founders",
        objective: "Leads",
        language: "hinglish",
        tone: "practical_direct",
        durationPreset: "45_60s",
        targetDurationSec: 55,
        format: "talking_head_reel",
      }),
      scriptPackageJson: JSON.stringify({
        sections: [
          { key: "hook", label: "Hook", startSec: 0, endSec: 5, text: "Script hook", source: "ai" },
          { key: "problem", label: "Problem", startSec: 5, endSec: 12, text: "p", source: "ai" },
          { key: "context", label: "Context", startSec: 12, endSec: 20, text: "c", source: "ai" },
          { key: "core_explanation", label: "Core Explanation", startSec: 20, endSec: 38, text: "e", source: "ai" },
          { key: "practical_example", label: "Practical Example", startSec: 38, endSec: 50, text: "ex", source: "ai" },
          { key: "cta", label: "CTA", startSec: 50, endSec: 55, text: "Comment", source: "ai" },
        ],
        totalDurationSec: 55,
        wordCount: 20,
      }),
      publishingAssetsJson: JSON.stringify({
        caption: "Cap",
        alternativeCaption: "Alt",
        primaryCta: "Comment AGENT",
        keywords: ["agent"],
        hashtags: ["#ai"],
        pinnedComment: "Comment AGENT",
        source: "ai",
        editedFields: [],
      }),
    },
    classification: {
      pillar: "Old Manual Pillar",
      editorialFormat: "carousel",
      language: "english",
      tone: "founder_story",
      hookText: "Old hook",
      hookPattern: "question",
      ctaText: "Old CTA",
      ctaType: "keyword_comment",
      aiConfidence: 0.9,
      aiSuggestionJson: null,
      manuallyVerified: true,
    },
  });
  assert.equal(masterWins.verified, true);
  assert.equal(masterWins.source, "master_synced");
  assert.equal(masterWins.verifiedPillar, "AI Agents");
  assert.equal(masterWins.verifiedFormat, "talking_head_reel");
  assert.equal(masterWins.verifiedLanguage, "hinglish");
  assert.equal(masterWins.verifiedTone, "practical_direct");
  assert.equal(masterWins.hookText, "Script hook");
  assert.equal(masterWins.ctaText, "Comment AGENT");
  assert.equal(masterWins.durationSec, 55);
  assert.equal(masterWins.verifiedHookPattern, "question");

  // Unapproved AI (`manuallyVerified: false`) must NEVER enter verified fields even if pillar populated
  const unverifiedAi = resolveVerifiedClassification({
    contentDuration: 35,
    masterContent: null,
    classification: {
      pillar: "AI Inferred Pillar",
      editorialFormat: "talking_head_reel",
      language: "hinglish",
      tone: "practical_direct",
      hookText: "Inferred hook",
      hookPattern: "problem_callout",
      ctaText: "Comment AI",
      ctaType: "keyword_comment",
      aiConfidence: 0.88,
      aiSuggestionJson: null,
      manuallyVerified: false,
    },
  });
  assert.equal(unverifiedAi.verified, false);
  assert.equal(unverifiedAi.source, "unverified_ai");
  assert.equal(unverifiedAi.verifiedPillar, null);
  assert.equal(unverifiedAi.verifiedFormat, null);
  assert.equal(unverifiedAi.verifiedLanguage, null);
  assert.equal(unverifiedAi.verifiedTone, null);
  assert.equal(unverifiedAi.verifiedHookPattern, null);
  assert.equal(unverifiedAi.verifiedCtaType, null);
  assert.equal(unverifiedAi.hookText, null);
  assert.equal(unverifiedAi.ctaText, null);

  // Staged AI suggestion only -> staged_ai, all verified* fields null
  const stagedAi = resolveVerifiedClassification({
    contentDuration: null,
    masterContent: null,
    classification: {
      pillar: null,
      editorialFormat: null,
      language: null,
      tone: null,
      hookText: null,
      hookPattern: null,
      ctaText: null,
      ctaType: null,
      aiConfidence: null,
      aiSuggestionJson: JSON.stringify({
        pillar: "Staged Pillar",
        editorialFormat: "talking_head_reel",
        language: "english",
        tone: "practical_direct",
        hookText: "Staged hook",
        hookPattern: "question",
        ctaText: "Comment NOW",
        ctaType: "keyword_comment",
        confidence: 0.82,
        evidenceNote: "From caption",
        hookTextOrigin: "caption_excerpt",
        generatedAt: "2026-12-10T00:00:00.000Z",
        modelProvider: "gemini",
        modelName: "gemini-2.5-flash",
      }),
      manuallyVerified: false,
    },
  });
  assert.equal(stagedAi.verified, false);
  assert.equal(stagedAi.source, "staged_ai");
  assert.equal(stagedAi.verifiedPillar, null);
  assert.equal(stagedAi.hasStagedAiSuggestion, true);
});

// ---------------------------------------------------------------------------
// 1, 3, 6, 7, 8, 9, 10, 11. End-to-end DB tests via createFixture()
// ---------------------------------------------------------------------------
test("1, 3, 6, 7, 8, 11. End-to-end 4-dimension intelligence, leave-one-out invariance, age-matched subgroup, strict Lead.contentId, and account/Real-Demo isolation", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-account-${fixtureA.tag}`,
      username: `demo_${fixtureA.tag}`,
      status: "connected",
    },
  });
  const createdContentIds: string[] = [];
  const createdMasterIds: string[] = [];
  const createdLeadIds: string[] = [];
  const createdInteractionIds: string[] = [];

  try {
    // MasterContent for target post (fixtureA.content)
    const master = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "WhatsApp Bot Blueprint",
        contentPillar: "AI Agents",
        format: "talking_head_reel",
        status: "published",
        briefJson: JSON.stringify({
          audience: "Indian agencies",
          objective: "Lead gen",
          language: "hinglish",
          tone: "practical_direct",
          durationPreset: "45_60s",
          targetDurationSec: 52,
          format: "talking_head_reel",
        }),
      },
    });
    createdMasterIds.push(master.id);

    // Target post (fixtureA.content): establishing_7_30d (published 15d before snapshot)
    await db.content.update({
      where: { id: fixtureA.content.id },
      data: {
        contentType: "reel",
        mediaProductType: "REELS",
        publishedAt: new Date("2026-12-01T12:00:00.000Z"),
        masterContentId: master.id,
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixtureA.content.id,
        capturedAt: new Date("2026-12-16T12:00:00.000Z"), // age at capture = 15.0d -> establishing_7_30d
        snapshotDateKey: "2026-12-16",
        views: 4500,
        reach: 3000,
        likes: 200,
        comments: 30,
        shares: 45,
        saves: 120,
        totalInteractions: 395,
        avgWatchTimeMs: 14500,
        totalWatchTimeMs: 65250000,
      },
    });

    // 4 peer REELs on Account A:
    // - 3 in establishing_7_30d (10d, 12d, 20d at capture) so age-matched subgroup has n = 3!
    // - 1 in mature_30d_plus (40d at capture) to create age spread in full pool!
    // Peer views: [1000, 1500, 2000, 3000] -> leave-one-out median for target = (1500 + 2000)/2 = 1750!
    // If target (4500) had NOT been excluded, median of [1000,1500,2000,3000,4500] would be 2000!
    const peerSpecs = [
      { views: 1000, reach: 800, saves: 16, shares: 8, likes: 40, comments: 4, watch: 8000, ageDays: 10, verified: true, pillar: "Automation" },
      { views: 1500, reach: 1000, saves: 30, shares: 10, likes: 60, comments: 10, watch: 10000, ageDays: 12, verified: false, pillar: null },
      { views: 2000, reach: 1600, saves: 40, shares: 16, likes: 80, comments: 16, watch: 12000, ageDays: 20, verified: true, pillar: "AI Agents" },
      { views: 3000, reach: 2000, saves: 80, shares: 20, likes: 120, comments: 20, watch: 15000, ageDays: 40, verified: false, pillar: null },
    ];

    for (const [idx, spec] of peerSpecs.entries()) {
      const capDate = new Date("2026-12-16T12:00:00.000Z");
      const pubDate = new Date(capDate.getTime() - spec.ageDays * 86_400_000);
      const peer = await db.content.create({
        data: {
          accountId: fixtureA.account.id,
          platform: "instagram",
          platformContentId: `peer-reel-${idx}-${fixtureA.tag}`,
          contentType: "reel",
          mediaProductType: "REELS",
          publishedAt: pubDate,
          duration: 45,
          isStandalone: true,
        },
      });
      createdContentIds.push(peer.id);

      await db.analyticsSnapshot.create({
        data: {
          contentId: peer.id,
          capturedAt: capDate,
          snapshotDateKey: "2026-12-16",
          views: spec.views,
          reach: spec.reach,
          likes: spec.likes,
          comments: spec.comments,
          shares: spec.shares,
          saves: spec.saves,
          totalInteractions: spec.likes + spec.comments + spec.shares + spec.saves,
          avgWatchTimeMs: spec.watch,
          totalWatchTimeMs: spec.watch * spec.views,
        },
      });

      if (spec.verified && spec.pillar) {
        await db.contentClassification.create({
          data: {
            contentId: peer.id,
            accountId: fixtureA.account.id,
            pillar: spec.pillar,
            editorialFormat: "educational_short",
            language: "english",
            tone: "educational_breakdown",
            hookPattern: "direct_howto",
            ctaType: "save_share",
            classificationSource: "manual",
            manuallyVerified: true,
          },
        });
      }
    }

    // Create a high-engagement CAROUSEL on Account A with 200 likes & 50 comments,
    // including analyzed comments, but ZERO Lead rows -> Business must show 0 leads!
    const highEngCarousel = await db.content.create({
      data: {
        accountId: fixtureA.account.id,
        platform: "instagram",
        platformContentId: `carousel-no-leads-${fixtureA.tag}`,
        contentType: "carousel",
        mediaProductType: "FEED", // Real IG carousel shape!
        publishedAt: new Date("2026-12-10T12:00:00.000Z"),
        isStandalone: true,
      },
    });
    createdContentIds.push(highEngCarousel.id);
    await db.analyticsSnapshot.create({
      data: {
        contentId: highEngCarousel.id,
        capturedAt: new Date("2026-12-16T12:00:00.000Z"),
        views: 9000,
        reach: 7000,
        likes: 200,
        comments: 50,
        shares: 25,
        saves: 90,
        totalInteractions: 365,
        avgWatchTimeMs: null,
        metricStatusJson: JSON.stringify({ avgWatchTimeMs: "unsupported" }),
      },
    });
    const carouselInter = await db.interaction.create({
      data: {
        platform: "instagram",
        accountId: fixtureA.account.id,
        contentId: highEngCarousel.id,
        audienceMemberId: fixtureA.audienceMember.id,
        externalId: `carousel-c-${fixtureA.tag}`,
        text: "Great carousel, super helpful!",
        interactionType: "comment",
      },
    });
    createdInteractionIds.push(carouselInter.id);

    // Leads attributed ONLY to target post (fixtureA.content) via Lead.contentId:
    // Lead 1: high_intent, score 85, status "qualified", intent "AI_AGENT_BUILD"
    // Lead 2: interest, score 55, status "new", intent "CONSULTING"
    // Plus Lead 3: DM lead with contentId: null (must NOT appear on any post!)
    const inter1 = await fixtureA.createInteraction("Build me a WhatsApp bot");
    const inter2 = await fixtureA.createInteraction("Can we do consulting?");
    const dmInter = await db.interaction.create({
      data: {
        platform: "instagram",
        accountId: fixtureA.account.id,
        contentId: null,
        audienceMemberId: fixtureA.audienceMember.id,
        externalId: `dm-${fixtureA.tag}`,
        text: "DM inquiry without contentId",
        interactionType: "dm",
      },
    });
    createdInteractionIds.push(dmInter.id);

    const lead1 = await db.lead.create({
      data: {
        audienceMemberId: fixtureA.audienceMember.id,
        interactionId: inter1.id,
        contentId: fixtureA.content.id,
        platform: "instagram",
        intent: "AI_AGENT_BUILD",
        stage: "high_intent",
        status: "qualified",
        score: 85,
        scoreFactors: JSON.stringify(["Explicit build ask", "High intent"]),
      },
    });
    const lead2 = await db.lead.create({
      data: {
        audienceMemberId: fixtureA.audienceMember.id,
        interactionId: inter2.id,
        contentId: fixtureA.content.id,
        platform: "instagram",
        intent: "CONSULTING",
        stage: "interest",
        status: "new",
        score: 55,
      },
    });
    const leadDm = await db.lead.create({
      data: {
        audienceMemberId: fixtureA.audienceMember.id,
        interactionId: dmInter.id,
        contentId: null,
        platform: "instagram",
        intent: "SERVICE",
        stage: "high_intent",
        status: "new",
        score: 90,
      },
    });
    createdLeadIds.push(lead1.id, lead2.id, leadDm.id);

    // Account-level snapshots on Account A (must NEVER mix with media sums!)
    await db.accountAnalyticsSnapshot.create({
      data: {
        accountId: fixtureA.account.id,
        periodDateKey: "2026-12-16",
        periodStart: new Date("2026-12-15T18:30:00Z"),
        periodEnd: new Date("2026-12-16T18:30:00Z"),
        reach: 999999,
      },
    });
    await db.accountAnalyticsPeriodSnapshot.create({
      data: {
        accountId: fixtureA.account.id,
        rangeDays: 30,
        periodDateKeyStart: "2026-11-16",
        periodDateKeyEnd: "2026-12-16",
        periodStart: new Date("2026-11-16T00:00:00Z"),
        periodEnd: new Date("2026-12-16T00:00:00Z"),
        uniqueReach: 888888,
        views: 777777,
      },
    });

    // Account B + Demo account data that must NEVER enter Account A baselines or rows
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixtureB.content.id,
        views: 999999,
        reach: 500000,
      },
    });
    const demoPost = await db.content.create({
      data: {
        accountId: demoAccount.id,
        platform: "instagram",
        platformContentId: `demo-post-${fixtureA.tag}`,
        contentType: "reel",
        mediaProductType: "REELS",
        publishedAt: new Date("2026-12-10T12:00:00Z"),
      },
    });
    createdContentIds.push(demoPost.id);
    await db.analyticsSnapshot.create({
      data: { contentId: demoPost.id, views: 555555, reach: 444444 },
    });

    // Pass mixed [fixtureA.account, demoAccount] -> Demo is automatically excluded!
    const data = await getPerformanceIntelligenceData(
      [fixtureA.account, demoAccount],
      { now: NOW }
    );

    assert.deepEqual(data.activeAccountIds, [fixtureA.account.id]);
    assert.equal(data.posts.length, 6); // 5 Reels + 1 Carousel on Account A only
    assert.equal(data.accountSnapshotSeparation.accountDailySnapshotCount, 1);
    assert.equal(data.accountSnapshotSeparation.accountPeriodSnapshotCount, 1);
    assert.equal(data.accountSnapshotSeparation.combinedWithMediaMetrics, false);

    const target = data.posts.find((p) => p.id === fixtureA.content.id);
    assert.ok(target);
    assert.equal(target.canonicalFormat, "REEL");
    assert.equal(target.ageInfo.ageBucket, "establishing_7_30d");
    assert.equal(target.ageInfo.postAgeAtCaptureDays, 15);

    // Leave-one-out check: target (4500) excluded -> peers [1000, 1500, 2000, 3000] -> median 1750!
    assert.equal(target.discovery.views, 4500);
    assert.equal(target.discovery.reach, 3000);
    assert.equal(target.discovery.viewsPerReachedAccount, 1.5);
    assert.equal(target.discovery.viewsPerReachedAccountComparison.direction, "neutral");
    assert.equal(target.discovery.viewsComparison.sampleCount, 4);
    assert.equal(target.discovery.viewsComparison.confidenceTier, "low");
    assert.equal(target.discovery.viewsComparison.baselineMedian, 1750);
    assert.equal(target.discovery.viewsComparison.absoluteDiff, 2750);
    assert.equal(target.discovery.viewsComparison.direction, "above");

    // Age-matched subgroup: peers in establishing_7_30d are [1000, 1500, 2000] -> n=3, median=1500!
    assert.equal(target.discovery.ageMatchedAvailable, true);
    assert.equal(target.discovery.ageMatchedSampleCount, 3);
    assert.equal(target.discovery.ageMatchedViews.baselineMedian, 1500);
    assert.equal(target.discovery.ageMatchedViews.confidenceTier, "low");
    assert.ok(target.discovery.ageLimitationNote?.includes("Establishing"));

    // Mature peer (only 1 post in mature_30d_plus) has 0 peers in mature_30d_plus -> unavailable!
    const maturePost = data.posts.find((p) => p.discovery.views === 3000);
    assert.ok(maturePost);
    assert.equal(maturePost.ageInfo.ageBucket, "mature_30d_plus");
    assert.equal(maturePost.discovery.ageMatchedAvailable, false);
    assert.equal(maturePost.discovery.ageMatchedSampleCount, 0);
    assert.equal(maturePost.discovery.ageMatchedViews.baselineMedian, null);
    assert.ok(maturePost.discovery.ageLimitationNote?.includes("unavailable"));

    // Engagement & Resonance dimensions
    assert.equal(target.engagement.totalInteractions, 395);
    assert.equal(target.engagement.totalInteractionsSource, "official");
    assert.equal(
      Number(target.engagement.engagementRateByReach!.toFixed(2)),
      Number(((395 / 3000) * 100).toFixed(2))
    );
    assert.equal(target.resonance.saveRateByReach, 4); // 120/3000*100
    assert.equal(target.resonance.shareRateByReach, 1.5); // 45/3000*100
    assert.equal(target.resonance.avgWatchTimeMs, 14500);
    assert.equal(target.resonance.watchTimeSupported, true);
    assert.equal(target.resonance.completionRateSupported, false);

    // Business Outcomes on target post (2 leads via Lead.contentId; DM lead excluded)
    assert.equal(target.business.attributedLeadCount, 2);
    assert.equal(target.business.highIntentLeadCount, 1);
    assert.equal(target.business.avgLeadScore, 70);
    assert.equal(target.business.maxLeadScore, 85);
    assert.equal(target.business.leads.length, 2);
    assert.equal(target.business.leads[0].audienceMember?.id, fixtureA.audienceMember.id);
    assert.deepEqual(target.business.leadStatusDistribution, [
      { status: "new", count: 1 },
      { status: "qualified", count: 1 },
    ]);
    assert.deepEqual(target.business.leadIntentDistribution, [
      { intent: "AI_AGENT_BUILD", count: 1 },
      { intent: "CONSULTING", count: 1 },
    ]);
    // Peer lead counts are [0, 0, 0, 0] -> median 0 -> absoluteDiff = 2, pctDiff = null!
    assert.equal(target.business.leadCountComparison.baselineMedian, 0);
    assert.equal(target.business.leadCountComparison.absoluteDiff, 2);
    assert.equal(target.business.leadCountComparison.pctDiff, null);

    // 8. High-engagement Carousel (200 likes, 50 comments) has ZERO leads & unsupported watch time
    const carouselRow = data.posts.find((p) => p.id === highEngCarousel.id);
    assert.ok(carouselRow);
    assert.equal(carouselRow.canonicalFormat, "CAROUSEL");
    assert.equal(carouselRow.engagement.comments, 50);
    assert.equal(carouselRow.business.attributedLeadCount, 0);
    assert.equal(carouselRow.business.avgLeadScore, null);
    assert.equal(carouselRow.business.maxLeadScore, null);
    assert.equal(carouselRow.resonance.watchTimeSupported, false);
    assert.equal(carouselRow.resonance.avgWatchTimeMs, null);
    assert.equal(carouselRow.resonance.avgWatchTimeMsComparison.status, "unsupported");
    // Carousel has 0 carousel peers -> insufficient baseline, NEVER mixed into REEL baseline!
    assert.equal(carouselRow.discovery.viewsComparison.sampleCount, 0);
    assert.equal(carouselRow.discovery.viewsComparison.confidenceTier, "insufficient");

    // 3. Filter invariance: filtering to verifiedPillar: "AI Agents" reduces posts to 2,
    //    but target post's peer benchmark remains 4 peers (median 1750)!
    const filtered = await getPerformanceIntelligenceData([fixtureA.account], {
      verifiedPillar: "AI Agents",
      now: NOW,
    });
    assert.equal(filtered.posts.length, 2);
    const filteredTarget = filtered.posts.find((p) => p.id === fixtureA.content.id);
    assert.ok(filteredTarget);
    assert.equal(filteredTarget.discovery.viewsComparison.sampleCount, 4);
    assert.equal(filteredTarget.discovery.viewsComparison.baselineMedian, 1750);

    // Date range filter invariance: 30d excludes the Nov 6 mature Reel from posts (5 remain),
    // yet target's leave-one-out peer benchmark STILL includes all 4 peer Reels (median 1750)!
    const filtered30d = await getPerformanceIntelligenceData([fixtureA.account], {
      range: "30d",
      now: NOW,
    });
    assert.equal(filtered30d.posts.length, 5);
    const filtered30dTarget = filtered30d.posts.find((p) => p.id === fixtureA.content.id);
    assert.ok(filtered30dTarget);
    assert.equal(filtered30dTarget.discovery.viewsComparison.sampleCount, 4);
    assert.equal(filtered30dTarget.discovery.viewsComparison.baselineMedian, 1750);

    // Verified filter options only include MasterContent + manuallyVerified posts
    assert.deepEqual(data.verifiedFilterOptions, {
      pillars: ["AI Agents", "Automation"],
      editorialFormats: ["educational_short", "talking_head_reel"],
      languages: ["english", "hinglish"],
    });

    // Account-level snapshots did NOT contaminate discovery totalViews (9000 + 4500 + 1000 + 1500 + 2000 + 3000 = 21000)
    assert.equal(data.dimensionSummaries.discovery.totalViews, 21000);
    assert.equal(data.dimensionSummaries.business.totalAttributedLeads, 2);

    // Cross-account guard: passing fixtureB.account.id when scoped only to [fixtureA.account] returns 0 rows
    const crossGuard = await getPerformanceIntelligenceData([fixtureA.account], {
      accountId: fixtureB.account.id,
      now: NOW,
    });
    assert.deepEqual(crossGuard.activeAccountIds, []);
    assert.equal(crossGuard.posts.length, 0);
  } finally {
    await db.accountAnalyticsPeriodSnapshot.deleteMany({
      where: { accountId: fixtureA.account.id },
    });
    await db.accountAnalyticsSnapshot.deleteMany({
      where: { accountId: fixtureA.account.id },
    });
    await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
    await db.interaction.deleteMany({ where: { id: { in: createdInteractionIds } } });
    await db.contentClassification.deleteMany({
      where: { accountId: fixtureA.account.id },
    });
    await db.analyticsSnapshot.deleteMany({
      where: {
        contentId: {
          in: [fixtureA.content.id, fixtureB.content.id, ...createdContentIds],
        },
      },
    });
    await db.content.updateMany({
      where: { id: fixtureA.content.id },
      data: { masterContentId: null },
    });
    await db.content.deleteMany({ where: { id: { in: createdContentIds } } });
    await db.masterContent.deleteMany({ where: { id: { in: createdMasterIds } } });
    await db.account.deleteMany({ where: { id: demoAccount.id } });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

// ---------------------------------------------------------------------------
// 5, 9, 10, 13. Pending, expired, permission-error, missing duration, staged AI, insufficient & empty
// ---------------------------------------------------------------------------
test("5, 9, 10, 13. Handles pending/expired/permission errors, missing duration, staged/unverified AI, insufficient data (n<3), and empty workspace", async () => {
  // Empty workspace
  const empty = await getPerformanceIntelligenceData([], { now: NOW });
  assert.deepEqual(empty.activeAccountIds, []);
  assert.equal(empty.posts.length, 0);
  assert.equal(empty.dimensionSummaries.discovery.totalViews, null);
  assert.equal(empty.dimensionSummaries.business.avgLeadScore, null);
  assert.equal(empty.classificationCoverage.verifiedPct, null);

  const fixture = await createFixture();
  const extraIds: string[] = [];

  try {
    // Post 1: REEL with pending metrics & staged AI suggestion (must stay unverified!)
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        contentType: "reel",
        mediaProductType: "REELS",
        duration: null, // missing duration -> completion % omitted disclosure
        publishedAt: new Date("2026-12-17T00:00:00.000Z"),
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixture.content.id,
        capturedAt: new Date("2026-12-18T00:00:00.000Z"),
        status: "pending_processing",
        views: null,
        reach: null,
        avgWatchTimeMs: null,
        metricStatusJson: JSON.stringify({
          views: "null_pending",
          reach: "null_pending",
          avgWatchTimeMs: "null_pending",
        }),
      },
    });
    await db.contentClassification.create({
      data: {
        contentId: fixture.content.id,
        accountId: fixture.account.id,
        classificationSource: "manual",
        manuallyVerified: false,
        aiSuggestionJson: JSON.stringify({
          pillar: "Unapproved Staged Pillar",
          editorialFormat: "talking_head_reel",
          language: "hinglish",
          tone: "practical_direct",
          hookText: "Staged hook",
          hookPattern: "question",
          ctaText: "Comment AI",
          ctaType: "keyword_comment",
          confidence: 0.91,
          evidenceNote: "Caption only",
          hookTextOrigin: "caption_excerpt",
          generatedAt: "2026-12-18T00:00:00.000Z",
          modelProvider: "gemini",
          modelName: "gemini-2.5-flash",
        }),
      },
    });

    // Post 2: REEL with retention_expired & permission_denied & ai_inferred (manuallyVerified: false)
    const p2 = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `expired-reel-${fixture.tag}`,
        contentType: "reel",
        mediaProductType: "REELS",
        duration: null,
        publishedAt: new Date("2026-08-01T00:00:00.000Z"),
      },
    });
    extraIds.push(p2.id);
    await db.analyticsSnapshot.create({
      data: {
        contentId: p2.id,
        capturedAt: new Date("2026-12-18T00:00:00.000Z"),
        status: "partial",
        views: 1200,
        reach: null,
        likes: 40,
        comments: 5,
        shares: null,
        saves: null,
        avgWatchTimeMs: 9200,
        metricStatusJson: JSON.stringify({
          views: "ok",
          reach: "retention_expired",
          shares: "permission_denied",
        }),
      },
    });
    await db.contentClassification.create({
      data: {
        contentId: p2.id,
        accountId: fixture.account.id,
        pillar: "Unverified AI Pillar",
        editorialFormat: "talking_head_reel",
        language: "english",
        classificationSource: "ai_inferred",
        aiConfidence: 0.77,
        manuallyVerified: false,
      },
    });

    const data = await getPerformanceIntelligenceData([fixture.account], {
      now: NOW,
    });

    assert.equal(data.posts.length, 2);
    // Neither post is verified; verifiedFilterOptions MUST NOT expose unapproved AI pillars/formats/languages!
    assert.deepEqual(data.verifiedFilterOptions.pillars, []);
    assert.deepEqual(data.verifiedFilterOptions.editorialFormats, []);
    assert.deepEqual(data.verifiedFilterOptions.languages, []);
    assert.equal(data.classificationCoverage.verifiedCount, 0);
    assert.equal(data.classificationCoverage.stagedAiCount, 1);
    assert.equal(data.classificationCoverage.unverifiedAiCount, 1);
    assert.equal(data.classificationCoverage.verifiedPct, 0);

    // Insufficient data (only 2 REELs total -> leave-one-out has <= 1 peer, and full-format baseline has n=2 < 3)
    const reelBaseline = data.accountPeerBaselines.find(
      (b) => b.accountId === fixture.account.id && b.canonicalFormat === "REEL"
    );
    assert.ok(reelBaseline);
    assert.equal(reelBaseline.totalPosts, 2);
    assert.equal(reelBaseline.metrics.views.confidenceTier, "insufficient");
    assert.equal(reelBaseline.metrics.views.median, null);

    const pendingPost = data.posts.find((p) => p.id === fixture.content.id);
    assert.ok(pendingPost);
    assert.equal(pendingPost.ageInfo.ageBucket, "early_0_7d");
    assert.equal(pendingPost.ageInfo.postAgeAtCaptureDays, 1);
    assert.equal(pendingPost.discovery.views, null); // never coerced to 0
    assert.equal(pendingPost.discovery.reach, null);
    assert.equal(pendingPost.discovery.viewsComparison.status, "null_pending");
    assert.equal(pendingPost.discovery.viewsComparison.confidenceTier, "insufficient");
    assert.equal(pendingPost.classification.verified, false);
    assert.equal(pendingPost.classification.source, "staged_ai");
    assert.equal(pendingPost.classification.verifiedPillar, null);
    assert.ok(pendingPost.limitations.some((l) => l.includes("still pending")));
    assert.ok(pendingPost.limitations.some((l) => l.includes("Video length isn't provided")));
    assert.ok(pendingPost.limitations.some((l) => l.includes("unreviewed AI suggestion")));

    const expiredPost = data.posts.find((p) => p.id === p2.id);
    assert.ok(expiredPost);
    assert.equal(expiredPost.discovery.views, 1200);
    assert.equal(expiredPost.discovery.reach, null);
    assert.equal(expiredPost.engagement.totalInteractions, 45);
    assert.equal(expiredPost.engagement.totalInteractionsSource, "calculated");
    assert.equal(expiredPost.engagement.engagementRateByReach, null);
    assert.equal(expiredPost.resonance.completionRateSupported, false);
    assert.equal(expiredPost.classification.verified, false);
    assert.equal(expiredPost.classification.source, "unverified_ai");
    assert.equal(expiredPost.classification.verifiedPillar, null);
    assert.ok(expiredPost.limitations.some((l) => l.includes("retention")));
    assert.ok(expiredPost.limitations.some((l) => l.includes("permission")));
    assert.ok(expiredPost.limitations.some((l) => l.includes("Video length isn't provided")));

    // Filtering by an unapproved AI pillar must return 0 posts
    const filterByUnapproved = await getPerformanceIntelligenceData(
      [fixture.account],
      { verifiedPillar: "Unverified AI Pillar", now: NOW }
    );
    assert.equal(filterByUnapproved.posts.length, 0);

    // Verify no developer field identifiers leak into user-facing global/panel disclosures
    const allDisclosures = [
      ...data.globalLimitations,
      data.dimensionSummaries.discovery.disclosure,
      data.dimensionSummaries.engagement.disclosure,
      data.dimensionSummaries.resonance.disclosure,
      data.dimensionSummaries.business.disclosure,
      data.accountSnapshotSeparation.note,
    ].join("\n");
    for (const devToken of [
      "Lead.contentId",
      "durationSec",
      "ContentClassification",
      "aiSuggestionJson",
      "publishedAt",
      "MasterContent",
    ]) {
      assert.equal(
        allDisclosures.includes(devToken),
        false,
        `User-facing disclosures must not leak developer identifier ${devToken}`
      );
    }
  } finally {
    await db.contentClassification.deleteMany({
      where: { accountId: fixture.account.id },
    });
    await db.analyticsSnapshot.deleteMany({
      where: { contentId: { in: [fixture.content.id, ...extraIds] } },
    });
    await db.content.deleteMany({ where: { id: { in: extraIds } } });
    await fixture.cleanup();
  }
});

test("confirm_ai-saved post (ai_inferred + manuallyVerified: true, nullable format/language) is treated as verified without fabricating format or language", async () => {
  const fixture = await createFixture();
  try {
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        contentType: "reel",
        mediaProductType: "REELS",
        publishedAt: new Date("2026-12-12T00:00:00.000Z"),
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixture.content.id,
        capturedAt: new Date("2026-12-18T00:00:00.000Z"),
        status: "ok",
        views: 2500,
        reach: 1800,
      },
    });

    const saved = await saveContentClassification([fixture.account.id], {
      contentId: fixture.content.id,
      pillar: "Confirmed AI Pillar",
      editorialFormat: null,
      language: null,
      tone: "practical_direct",
      hookText: "Confirmed opening line",
      hookPattern: "problem_callout",
      ctaText: 'Comment "YES"',
      ctaType: "keyword_comment",
      mode: "confirm_ai",
    });
    assert.equal(saved.ok, true);
    if (saved.ok) {
      assert.equal(saved.classificationSource, "ai_inferred");
      assert.equal(saved.manuallyVerified, true);
    }

    const data = await getPerformanceIntelligenceData([fixture.account], {
      now: NOW,
    });
    assert.equal(data.posts.length, 1);
    const post = data.posts[0];
    assert.equal(post.classification.verified, true);
    assert.equal(post.classification.verifiedPillar, "Confirmed AI Pillar");
    assert.equal(post.classification.verifiedFormat, null);
    assert.equal(post.classification.verifiedLanguage, null);

    assert.deepEqual(data.verifiedFilterOptions.pillars, ["Confirmed AI Pillar"]);
    assert.deepEqual(data.verifiedFilterOptions.editorialFormats, []);
    assert.deepEqual(data.verifiedFilterOptions.languages, []);

    const filtered = await getPerformanceIntelligenceData([fixture.account], {
      verifiedPillar: "Confirmed AI Pillar",
      now: NOW,
    });
    assert.equal(filtered.posts.length, 1);
  } finally {
    await db.contentClassification.deleteMany({
      where: { accountId: fixture.account.id },
    });
    await db.analyticsSnapshot.deleteMany({
      where: { contentId: fixture.content.id },
    });
    await fixture.cleanup();
  }
});
