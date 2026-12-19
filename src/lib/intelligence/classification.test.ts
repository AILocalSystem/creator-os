import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { QuotaExceededError } from "@/lib/ai/provider";
import { createFixture } from "@/test-utils/fixture";
import { resolveEffectiveContentMetadata } from "./classification-constants";
import {
  generateContentClassificationSuggestion,
  getEffectiveMetadataForContent,
  saveContentClassification,
} from "./classify-content";

test("ContentClassification enforces account isolation, CRUD, MasterContent precedence, and non-mutation", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    // 1. Reject cross-account write and accountId mismatch
    const crossScope = await saveContentClassification([fixtureA.account.id], {
      contentId: fixtureB.content.id,
      pillar: "AI Agents",
      mode: "manual_save",
    });
    assert.equal(crossScope.ok, false);
    if (!crossScope.ok) assert.equal(crossScope.code, "forbidden");

    const mismatchedAccount = await saveContentClassification([fixtureA.account.id], {
      contentId: fixtureA.content.id,
      accountId: fixtureB.account.id,
      pillar: "AI Agents",
      mode: "manual_save",
    });
    assert.equal(mismatchedAccount.ok, false);
    if (!mismatchedAccount.ok) assert.equal(mismatchedAccount.code, "forbidden");

    // 2. Manual classification CRUD on standalone historical post
    await db.content.update({
      where: { id: fixtureA.content.id },
      data: {
        mediaProductType: "REELS",
        duration: 48,
      },
    });
    const saved = await saveContentClassification([fixtureA.account.id], {
      contentId: fixtureA.content.id,
      pillar: "WhatsApp AI Agents",
      editorialFormat: "talking_head_reel",
      language: "hinglish",
      tone: "practical_direct",
      hookPattern: "problem_callout",
      hookText: "Clinic ko roz 100 WhatsApp enquiries aati hain?",
      hookTextOrigin: "manual_verified",
      ctaType: "keyword_comment",
      ctaText: 'Comment "AGENT"',
      notes: "Verified against video opening",
      mode: "manual_save",
    });
    assert.equal(saved.ok, true);
    if (saved.ok) {
      assert.equal(saved.accountId, fixtureA.account.id);
      assert.equal(saved.classificationSource, "manual");
      assert.equal(saved.manuallyVerified, true);
    }

    const effectiveStandalone = await getEffectiveMetadataForContent(
      [fixtureA.account.id],
      fixtureA.content.id
    );
    assert.ok(effectiveStandalone);
    assert.equal(effectiveStandalone!.pillar, "WhatsApp AI Agents");
    assert.equal(effectiveStandalone!.durationSec, 48);
    assert.equal(effectiveStandalone!.mediaTypeLabel, "REELS");
    assert.equal(effectiveStandalone!.hookTextOrigin, "manual_verified");
    assert.equal(effectiveStandalone!.isComplete, true);
    // Must not create fake MasterContent drafts
    assert.equal(
      await db.masterContent.count({ where: { accountId: fixtureA.account.id } }),
      0
    );

    // 3. Linked MasterContent takes precedence over classification without mutating either
    const originalSourceContext = JSON.stringify({
      topic: "Voice AI Agents",
      evidence: [],
      sourceDemandKeys: ["topic:voice_ai"],
    });
    const master = await db.masterContent.create({
      data: {
        accountId: fixtureA.account.id,
        title: "Studio Master Voice Reel",
        contentPillar: "Voice AI Systems",
        format: "educational_short",
        sourceKind: "recommendation",
        sourceContextJson: originalSourceContext,
        briefJson: JSON.stringify({
          audience: "Indian agency builders",
          objective: "Lead generation",
          language: "english",
          tone: "educational_breakdown",
          durationPreset: "45_60s",
          targetDurationSec: 55,
          format: "talking_head_reel",
        }),
        scriptPackageJson: JSON.stringify({
          sections: [
            { key: "hook", label: "Hook", startSec: 0, endSec: 5, text: "Studio script verified hook", source: "ai" },
            { key: "problem", label: "Problem", startSec: 5, endSec: 12, text: "p", source: "ai" },
            { key: "context", label: "Context", startSec: 12, endSec: 20, text: "c", source: "ai" },
            { key: "core_explanation", label: "Core Explanation", startSec: 20, endSec: 38, text: "e", source: "ai" },
            { key: "practical_example", label: "Practical Example", startSec: 38, endSec: 50, text: "ex", source: "ai" },
            { key: "cta", label: "CTA", startSec: 50, endSec: 55, text: "Comment VOICE", source: "ai" },
          ],
          totalDurationSec: 55,
          wordCount: 25,
        }),
        publishingAssetsJson: JSON.stringify({
          caption: "Cap",
          alternativeCaption: "Alt",
          primaryCta: "Comment VOICE for demo",
          keywords: ["voice"],
          hashtags: ["#ai"],
          pinnedComment: "Comment VOICE",
          source: "ai",
          editedFields: [],
        }),
      },
    });
    await db.content.update({
      where: { id: fixtureA.content.id },
      data: { masterContentId: master.id },
    });

    const resolvedLinked = await getEffectiveMetadataForContent(
      [fixtureA.account.id],
      fixtureA.content.id
    );
    assert.ok(resolvedLinked);
    assert.equal(resolvedLinked!.effectiveSource, "master_synced");
    assert.equal(resolvedLinked!.pillar, "Voice AI Systems");
    assert.equal(resolvedLinked!.editorialFormat, "educational_short");
    assert.equal(resolvedLinked!.language, "english");
    assert.equal(resolvedLinked!.hookText, "Studio script verified hook");
    assert.equal(resolvedLinked!.hookTextOrigin, "master_synced");
    assert.equal(resolvedLinked!.ctaText, "Comment VOICE for demo");

    // Verify MasterContent & sourceContextJson stayed untouched
    const masterAfter = await db.masterContent.findUniqueOrThrow({ where: { id: master.id } });
    assert.equal(masterAfter.sourceContextJson, originalSourceContext);
  } finally {
    await db.contentClassification.deleteMany({ where: { accountId: fixtureA.account.id } });
    await db.content.update({ where: { id: fixtureA.content.id }, data: { masterContentId: null } });
    await db.masterContent.deleteMany({ where: { accountId: fixtureA.account.id } });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("AI classification suggestion stages for review, preserves manual edits, handles quota & retries malformed JSON", async () => {
  const fixture = await createFixture();
  try {
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        mediaProductType: "REELS",
        caption: 'Stop manual WhatsApp replies!\n\nComment "FLOW" to see how.',
      },
    });

    // Save manual metadata first
    await saveContentClassification([fixture.account.id], {
      contentId: fixture.content.id,
      pillar: "Creator Verified Pillar",
      hookText: "Manually verified video hook",
      hookTextOrigin: "manual_verified",
      hookPattern: "direct_howto",
      editorialFormat: "talking_head_reel",
      language: "hinglish",
      ctaType: "keyword_comment",
      mode: "manual_save",
    });

    // Attempt 1 malformed JSON -> retry succeeds, manual fields stay preserved!
    let calls = 0;
    const suggestRes = await generateContentClassificationSuggestion(
      [fixture.account.id],
      fixture.content.id,
      {
        provider: {
          modelProvider: "google",
          modelName: "gemini-test",
          suggestContentClassification: async () => {
            calls += 1;
            if (calls === 1) return { bad: "shape" };
            return {
              pillar: "WhatsApp Automation",
              editorialFormat: "demo_walkthrough",
              language: "english",
              tone: "practical_direct",
              hookText: "Stop manual WhatsApp replies!",
              hookPattern: "problem_callout",
              ctaText: 'Comment "FLOW"',
              ctaType: "keyword_comment",
              confidence: 0.82,
              evidenceNote: "Derived from caption only; no spoken transcript available.",
            };
          },
        },
        now: new Date("2026-12-18T10:00:00Z"),
      }
    );
    assert.equal(calls, 2);
    assert.equal(suggestRes.ok, true);
    if (suggestRes.ok) {
      assert.equal(suggestRes.preservedExistingManual, true);
      assert.equal(suggestRes.suggestion.hookTextOrigin, "caption_excerpt");
    }

    // Verify manual fields were NOT overwritten by suggestion staging
    const clsRow = await db.contentClassification.findUniqueOrThrow({
      where: { contentId: fixture.content.id },
    });
    assert.equal(clsRow.pillar, "Creator Verified Pillar");
    assert.equal(clsRow.hookText, "Manually verified video hook");
    assert.equal(clsRow.manuallyVerified, true);
    assert.ok(clsRow.aiSuggestionJson);

    // Silent accept_ai without overwriteManual flag must be blocked
    const blockedOverwrite = await saveContentClassification([fixture.account.id], {
      contentId: fixture.content.id,
      pillar: "WhatsApp Automation",
      mode: "accept_ai",
      overwriteManual: false,
    });
    assert.equal(blockedOverwrite.ok, false);
    if (!blockedOverwrite.ok) assert.equal(blockedOverwrite.code, "conflict");

    // Explicit overwriteManual: true applies AI classification as caption-derived / ai_inferred
    const accepted = await saveContentClassification([fixture.account.id], {
      contentId: fixture.content.id,
      pillar: "WhatsApp Automation",
      editorialFormat: "demo_walkthrough",
      language: "english",
      tone: "practical_direct",
      hookText: "Stop manual WhatsApp replies!",
      hookPattern: "problem_callout",
      ctaText: 'Comment "FLOW"',
      ctaType: "keyword_comment",
      mode: "accept_ai",
      overwriteManual: true,
    });
    assert.equal(accepted.ok, true);
    if (accepted.ok) {
      assert.equal(accepted.classificationSource, "ai_inferred");
      assert.equal(accepted.manuallyVerified, false);
    }
    const clsAfterAccept = await db.contentClassification.findUniqueOrThrow({
      where: { contentId: fixture.content.id },
    });
    assert.equal(clsAfterAccept.aiSuggestionJson, null, "accept_ai must clear staged suggestion so pending review count clears");

    // QuotaExceededError surfaces cleanly
    const quotaRes = await generateContentClassificationSuggestion(
      [fixture.account.id],
      fixture.content.id,
      {
        provider: {
          suggestContentClassification: async () => {
            throw new QuotaExceededError("429");
          },
        },
      }
    );
    assert.equal(quotaRes.ok, false);
    if (!quotaRes.ok) assert.equal(quotaRes.code, "quota_exceeded");

    // Pure metadata fallback sanity check
    const minimal = resolveEffectiveContentMetadata({
      content: { contentType: "carousel", mediaProductType: "CAROUSEL_ALBUM", duration: null },
      classification: null,
    });
    assert.equal(minimal.effectiveSource, "unclassified");
    assert.equal(minimal.isComplete, false);
  } finally {
    await db.contentClassification.deleteMany({ where: { accountId: fixture.account.id } });
    await fixture.cleanup();
  }
});

test("AI classification excludes MasterContent and unverified pillars, keeps Needs Review nullables, and enforces taxonomy/CTA prompt rules", async () => {
  const fixture = await createFixture();
  try {
    // 1. Seed an unrelated MasterContent draft with "AI Workflows" pillar
    const draft = await db.masterContent.create({
      data: {
        accountId: fixture.account.id,
        title: "Future Studio Draft",
        contentPillar: "AI Workflows",
        format: "talking_head_reel",
        sourceKind: "manual",
      },
    });

    // 2. Seed an unverified AI-inferred historical row ("Stale Unverified Pillar")
    //    and one human-verified historical row ("AI Voice & Calling Agents")
    const unverifiedPost = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `p-unver-${fixture.tag}`,
        contentType: "reel",
      },
    });
    await db.contentClassification.create({
      data: {
        contentId: unverifiedPost.id,
        accountId: fixture.account.id,
        pillar: "Stale Unverified Pillar",
        classificationSource: "ai_inferred",
        manuallyVerified: false,
      },
    });

    const verifiedPost = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `p-ver-${fixture.tag}`,
        contentType: "reel",
      },
    });
    await saveContentClassification([fixture.account.id], {
      contentId: verifiedPost.id,
      pillar: "AI Voice & Calling Agents",
      editorialFormat: "demo_walkthrough",
      language: "english",
      hookPattern: "contrarian",
      ctaType: "keyword_comment",
      mode: "manual_save",
    });

    // 3. Target post to classify — capture exact prompts passed to provider
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        contentType: "reel",
        mediaProductType: null,
        caption: "Google Ads aur Meta Ads ke baad ChatGPT Ads explore karne ka time aa gaya hai. Comment \"ADS\".",
      },
    });

    let capturedSys = "";
    let capturedUser = "";
    const res = await generateContentClassificationSuggestion(
      [fixture.account.id],
      fixture.content.id,
      {
        provider: {
          modelProvider: "google",
          modelName: "gemini-test",
          suggestContentClassification: async (sys, user) => {
            capturedSys = sys;
            capturedUser = user;
            return {
              pillar: "AI Marketing & Growth Channels",
              editorialFormat: null,
              language: "hinglish",
              tone: "practical_direct",
              hookText: "Google Ads aur Meta Ads ke baad ChatGPT Ads explore karne ka time aa gaya hai.",
              hookPattern: "statement",
              ctaText: 'Comment "ADS".',
              ctaType: "keyword_comment",
              confidence: 0.72,
              evidenceNote: "Hinglish caption discusses ChatGPT Ads; visual format unverified without video.",
            };
          },
        },
        now: new Date("2026-12-18T12:00:00Z"),
      }
    );

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.suggestion.editorialFormat, null);
      assert.equal(res.suggestion.pillar, "AI Marketing & Growth Channels");
      assert.equal(res.suggestion.confidence, 0.72);
    }

    // Verify MasterContent "AI Workflows" & unverified "Stale Unverified Pillar" were NOT injected into user message
    assert.equal(capturedUser.includes("AI Workflows"), false);
    assert.equal(capturedUser.includes("Stale Unverified Pillar"), false);
    assert.equal(capturedUser.includes("AI Voice & Calling Agents"), true);

    // Verify system prompt covers taxonomy, anti-anchoring, dual-CTA priority, and null Needs Review guidance
    assert.match(capturedSys, /WhatsApp AI Agents/);
    assert.match(capturedSys, /Client Case Studies & Agency Monetization/);
    assert.match(capturedSys, /AI Marketing & Growth Channels/);
    assert.match(capturedSys, /NEVER force unrelated posts into a catch-all pillar like "AI Workflows"/);
    assert.match(capturedSys, /keyword_comment > link_in_bio > dm_inquiry > save_share > follow > none/);
    assert.match(capturedSys, /editorialFormat: null/);
    assert.match(capturedSys, /language: null/);

    // 4. Accepting a suggestion with nullable format/language keeps completeness honest (Needs Review)
    const stagedNullLang = await generateContentClassificationSuggestion(
      [fixture.account.id],
      fixture.content.id,
      {
        provider: {
          suggestContentClassification: async () => ({
            pillar: "Client Case Studies & Agency Monetization",
            editorialFormat: null,
            language: null,
            tone: "practical_direct",
            hookText: "I charged Rs 35,000 for building a WhatsApp AI Agent.",
            hookPattern: "statement",
            ctaText: "Link in bio for the template.",
            ctaType: "link_in_bio",
            confidence: 0.64,
            evidenceNote: "English caption only; spoken Reel language and visual format need human review.",
          }),
        },
      }
    );
    assert.equal(stagedNullLang.ok, true);
    const savedPartial = await saveContentClassification([fixture.account.id], {
      contentId: fixture.content.id,
      pillar: "Client Case Studies & Agency Monetization",
      editorialFormat: null,
      language: null,
      tone: "practical_direct",
      hookText: "I charged Rs 35,000 for building a WhatsApp AI Agent.",
      hookPattern: "statement",
      ctaText: "Link in bio for the template.",
      ctaType: "link_in_bio",
      mode: "accept_ai",
      overwriteManual: true,
    });
    assert.equal(savedPartial.ok, true);

    const effective = await getEffectiveMetadataForContent(
      [fixture.account.id],
      fixture.content.id
    );
    assert.ok(effective);
    assert.equal(effective!.isComplete, false);
    assert.deepEqual(effective!.missingFields, ["editorialFormat", "language"]);
    assert.equal(effective!.isCoreComplete, true);
    assert.deepEqual(effective!.missingCoreFields, []);
    assert.ok(draft.id);
  } finally {
    await db.contentClassification.deleteMany({ where: { accountId: fixture.account.id } });
    await db.masterContent.deleteMany({ where: { accountId: fixture.account.id } });
    await db.content.deleteMany({
      where: { accountId: fixture.account.id, id: { not: fixture.content.id } },
    });
    await fixture.cleanup();
  }
});

test("confirm_ai verifies AI suggestions, defaults hookTextOrigin to caption_excerpt, clears staged JSON, protects manual rows, and keeps isCoreComplete honest", async () => {
  const fixture = await createFixture();
  try {
    await db.content.update({
      where: { id: fixture.content.id },
      data: {
        mediaProductType: "REELS",
        caption: 'Stop losing clinic leads on WhatsApp.\n\nComment "BOT" for the setup.',
      },
    });

    // 1. Stage an AI suggestion with nullable editorialFormat & language
    const staged = await generateContentClassificationSuggestion(
      [fixture.account.id],
      fixture.content.id,
      {
        provider: {
          modelProvider: "google",
          modelName: "gemini-test",
          suggestContentClassification: async () => ({
            pillar: "WhatsApp AI Agents",
            editorialFormat: null,
            language: null,
            tone: "practical_direct",
            hookText: "Stop losing clinic leads on WhatsApp.",
            hookPattern: "problem_callout",
            ctaText: 'Comment "BOT" for the setup.',
            ctaType: "keyword_comment",
            confidence: 0.79,
            evidenceNote: "Caption only; Reel format and spoken language need creator review.",
          }),
        },
        now: new Date("2026-12-18T14:00:00Z"),
      }
    );
    assert.equal(staged.ok, true);

    // 2. Confirm AI suggestion (without optional format/language)
    const confirmed = await saveContentClassification([fixture.account.id], {
      contentId: fixture.content.id,
      pillar: "WhatsApp AI Agents",
      editorialFormat: null,
      language: null,
      tone: "practical_direct",
      hookText: "Stop losing clinic leads on WhatsApp.",
      hookPattern: "problem_callout",
      ctaText: 'Comment "BOT" for the setup.',
      ctaType: "keyword_comment",
      mode: "confirm_ai",
    });
    assert.equal(confirmed.ok, true);
    if (confirmed.ok) {
      assert.equal(confirmed.classificationSource, "ai_inferred");
      assert.equal(confirmed.manuallyVerified, true);
    }

    const clsAfterConfirm = await db.contentClassification.findUniqueOrThrow({
      where: { contentId: fixture.content.id },
    });
    assert.equal(clsAfterConfirm.classificationSource, "ai_inferred");
    assert.equal(clsAfterConfirm.manuallyVerified, true);
    assert.equal(clsAfterConfirm.hookTextOrigin, "caption_excerpt");
    assert.equal(clsAfterConfirm.aiSuggestionJson, null);
    assert.equal(clsAfterConfirm.aiConfidence, 0.79);
    assert.equal(clsAfterConfirm.editorialFormat, null);
    assert.equal(clsAfterConfirm.language, null);

    const effective = await getEffectiveMetadataForContent(
      [fixture.account.id],
      fixture.content.id
    );
    assert.ok(effective);
    assert.equal(effective!.manuallyVerified, true);
    assert.equal(effective!.isCoreComplete, true);
    assert.deepEqual(effective!.missingCoreFields, []);
    assert.equal(effective!.isComplete, false);
    assert.deepEqual(effective!.missingFields, ["editorialFormat", "language"]);

    // 3. Once confirmed (manuallyVerified: true), silent confirm_ai without overwriteManual is blocked
    const blockedOverwrite = await saveContentClassification([fixture.account.id], {
      contentId: fixture.content.id,
      pillar: "Different Topic",
      hookPattern: "question",
      ctaType: "none",
      mode: "confirm_ai",
      overwriteManual: false,
    });
    assert.equal(blockedOverwrite.ok, false);
    if (!blockedOverwrite.ok) {
      assert.equal(blockedOverwrite.code, "conflict");
    }

    // Confirm nothing was overwritten
    const clsAfterBlocked = await db.contentClassification.findUniqueOrThrow({
      where: { contentId: fixture.content.id },
    });
    assert.equal(clsAfterBlocked.pillar, "WhatsApp AI Agents");
  } finally {
    await db.contentClassification.deleteMany({ where: { accountId: fixture.account.id } });
    await fixture.cleanup();
  }
});
