import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { QuotaExceededError } from "@/lib/ai/provider";
import { createFixture } from "@/test-utils/fixture";
import {
  ScriptedStudioProvider,
  makeScriptedCaptionResponse,
} from "@/test-utils/scripted-studio-provider";
import { loadStudioAccountLearningContext } from "./account-learning-context";
import {
  createManualContentDraft,
  createRecommendationIdeaDraft,
  generateFullScriptForMasterContent,
  getStudioContentById,
  listStudioContent,
  regenerateCaptionForMasterContent,
  regenerateScriptSectionForMasterContent,
  saveManualStudioEdits,
  updateMasterContentReviewStatus,
} from "./generate-content";

function validFullAiOutput(prefix = "AI") {
  return {
    sections: [
      {
        key: "hook",
        text: `${prefix}: WhatsApp webhook timeout se duplicate leads kaise rokein?`,
        estimatedSec: 5,
        deliveryNotes: "Punchy opening, direct eye contact.",
      },
      {
        key: "problem",
        text: `${prefix}: Jab server slow respond karta hai, webhook same payload dobara bhejta hai.`,
        estimatedSec: 8,
      },
      {
        key: "context",
        text: `${prefix}: Bina deduplication ke aapka workflow har retry ko naya customer samajhta hai.`,
        estimatedSec: 8,
      },
      {
        key: "core_explanation",
        text: `${prefix}: Iske liye webhook ke turant baad message ID ko store mein check karo. Agar ID pehle se exist karti hai toh execution yahin stop kar do. Naya message ho tabhi agent aur CRM update run karo.`,
        estimatedSec: 17,
      },
      {
        key: "practical_example",
        text: `${prefix}: Jaise ek clinic booking flow mein network lag aaya, toh patient ko sirf ek hi confirmation message jaata hai.`,
        estimatedSec: 12,
      },
      {
        key: "cta",
        text: `${prefix}: Agar node structure dekhna hai toh comments mein WEBHOOK likho.`,
        estimatedSec: 5,
      },
    ],
    publishingAssets: {
      caption: `${prefix} caption: Stop duplicate WhatsApp replies using message-ID idempotency in n8n.`,
      alternativeCaption: `${prefix} alt caption: Simple deduplication pattern for reliable WhatsApp AI agents.`,
      primaryCta: "Comments mein WEBHOOK likho.",
      keywords: ["n8n", "whatsapp ai agent", "webhook"],
      hashtags: ["#n8n", "#whatsappautomation", "#aiagents"],
      pinnedComment: "Aap webhook retries handle karne ke liye kaunsa store use karte ho?",
    },
  };
}

async function cleanupAccountMasterContent(accountId: string) {
  await db.masterContent.deleteMany({ where: { accountId } });
}

test("recommendation-to-script preserves immutable sourceContextJson across generation and edits", async () => {
  const fixture = await createFixture();
  try {
    const context = {
      topic: "n8n WhatsApp Webhook Deduplication",
      evidenceBasis: "6 comments asked about duplicate WhatsApp messages.",
      whyAudienceWantsIt: "Builders hit repeated messages on slow networks.",
      underlyingProblem: "Missing idempotency check on incoming webhooks.",
      suggestedAngle: "Message-ID cache check before AI agent node.",
      suggestedHook: "Ek hi WhatsApp reply teen baar jaa raha hai?",
      demandStrength: 84,
      businessRelevance: 45,
      sourceDemandKeys: ["text:whatsapp"],
      evidence: [
        {
          demandLabel: "WhatsApp duplicate replies",
          supportingCommentCount: 6,
          uniqueAudienceCount: 5,
          representativeComments: [
            { interactionId: "i-1", authorUsername: "rohit", text: "Bhai same reply 2 baar jaata hai" },
          ],
        },
      ],
    };

    const draft = await createRecommendationIdeaDraft(fixture.account.id, context);
    assert.equal(draft.sourceKind, "recommendation");
    assert.equal(draft.status, "idea");
    assert.equal(draft.reviewStatus, "not_started");
    assert.equal(draft.scriptPackage, null);
    assert.ok(draft.sourceContext);
    assert.equal(draft.sourceContext!.demandStrength, 84);

    const provider = new ScriptedStudioProvider({
      fullResponses: [validFullAiOutput("Full")],
    });
    const generated = await generateFullScriptForMasterContent(
      draft.id,
      [fixture.account.id],
      provider
    );
    assert.equal(generated.ok, true);
    if (!generated.ok) return;

    assert.equal(generated.item.status, "scripted");
    assert.equal(generated.item.reviewStatus, "in_review");
    assert.equal(generated.item.scriptPackage?.sections.length, 6);
    assert.ok(generated.item.script?.includes("[Hook · 0s–"));
    assert.equal(generated.item.hook, generated.item.scriptPackage?.sections[0].text);
    assert.equal(generated.item.cta, generated.item.scriptPackage?.sections[5].text);
    assert.ok(generated.item.generationMeta?.lastAiSnapshot);

    // Edit manually and verify sourceContextJson + lastAiSnapshot remain intact
    const saved = await saveManualStudioEdits(
      draft.id,
      [fixture.account.id],
      {
        sections: [{ key: "problem", text: "Manually edited problem description here." }],
      },
      generated.item.updatedAt
    );
    assert.equal(saved.ok, true);
    if (!saved.ok) return;

    const rawRow = await db.masterContent.findUniqueOrThrow({ where: { id: draft.id } });
    assert.equal(rawRow.sourceContextJson, JSON.stringify(draft.sourceContext));
    assert.ok(
      saved.item.generationMeta?.lastAiSnapshot?.scriptPackage.sections[1].text.startsWith("Full:"),
      "lastAiSnapshot must preserve AI version for recovery after manual edits"
    );
  } finally {
    await cleanupAccountMasterContent(fixture.account.id);
    await fixture.cleanup();
  }
});

test("manual topic creation applies Hinglish + 45_60s (55s) defaults", async () => {
  const fixture = await createFixture();
  try {
    const created = await createManualContentDraft(
      fixture.account.id,
      {},
      "AI Calling Agent Prompt Structure",
      "Voice AI"
    );

    assert.equal(created.sourceKind, "manual");
    assert.equal(created.status, "idea");
    assert.equal(created.reviewStatus, "not_started");
    assert.equal(created.sourceContext, null);
    assert.equal(created.brief.language, "hinglish");
    assert.equal(created.brief.durationPreset, "45_60s");
    assert.equal(created.brief.targetDurationSec, 55);
    assert.equal(created.brief.format, "talking_head_reel");
    assert.equal(created.contentPillar, "Voice AI");
  } finally {
    await cleanupAccountMasterContent(fixture.account.id);
    await fixture.cleanup();
  }
});

test("single-section regeneration preserves all 5 sibling sections and user edits", async () => {
  const fixture = await createFixture();
  try {
    const draft = await createManualContentDraft(fixture.account.id, {}, "Agent Tool Calling");
    const provider = new ScriptedStudioProvider({
      fullResponses: [validFullAiOutput("Initial")],
      sectionResponses: [
        {
          key: "hook",
          text: "Regenerated hook line specifically targeting n8n builders.",
          estimatedSec: 6,
          deliveryNotes: "Slow down on n8n builders.",
        },
      ],
    });

    const generated = await generateFullScriptForMasterContent(
      draft.id,
      [fixture.account.id],
      provider
    );
    assert.equal(generated.ok, true);
    if (!generated.ok) return;

    // User edits core_explanation with long custom text (testing no shrinking + drift warning)
    const longCustomExplanation = new Array(130).fill("custom").join(" ");
    const edited = await saveManualStudioEdits(draft.id, [fixture.account.id], {
      sections: [{ key: "core_explanation", text: longCustomExplanation }],
    });
    assert.equal(edited.ok, true);
    if (!edited.ok) return;

    const regen = await regenerateScriptSectionForMasterContent(
      draft.id,
      [fixture.account.id],
      { sectionKey: "hook", instruction: "Make it sharper" },
      provider
    );
    assert.equal(regen.ok, true);
    if (!regen.ok) return;

    const sections = regen.item.scriptPackage!.sections;
    assert.equal(sections[0].key, "hook");
    assert.equal(sections[0].text, "Regenerated hook line specifically targeting n8n builders.");
    assert.equal(sections[0].source, "ai");

    // Sibling edited section must remain intact and NOT shrunk
    const core = sections.find((s) => s.key === "core_explanation")!;
    assert.equal(core.text, longCustomExplanation);
    assert.equal(core.source, "edited");
    assert.ok(core.endSec - core.startSec >= 35, "edited sibling section must not be shrunk");
    assert.ok(regen.item.scriptPackage!.durationWarning, "should warn when total duration drifts");

    // Other 4 AI sections remain unchanged
    assert.equal(sections[1].text, generated.item.scriptPackage!.sections[1].text);
    assert.equal(sections[5].text, generated.item.scriptPackage!.sections[5].text);

    // Prompt included all 6 sections + [TARGET_SECTION] + instruction
    assert.equal(provider.sectionCalls.length, 1);
    assert.ok(provider.sectionCalls[0].userMessage.includes("[TARGET_SECTION]"));
    assert.ok(provider.sectionCalls[0].userMessage.includes("Make it sharper"));
  } finally {
    await cleanupAccountMasterContent(fixture.account.id);
    await fixture.cleanup();
  }
});

test("caption regeneration reads current edited script and preserves primaryCta, keywords, hashtags, and pinnedComment", async () => {
  const fixture = await createFixture();
  try {
    const draft = await createManualContentDraft(fixture.account.id, {}, "CRM Sync");
    const provider = new ScriptedStudioProvider({
      fullResponses: [validFullAiOutput("V1")],
      captionResponses: [
        makeScriptedCaptionResponse({
          caption: "Updated caption reflecting edited CRM sync script.",
          alternativeCaption: "Alt caption for CRM sync.",
        }),
      ],
    });

    const gen = await generateFullScriptForMasterContent(draft.id, [fixture.account.id], provider);
    assert.equal(gen.ok, true);
    if (!gen.ok) return;

    const initialAssets = gen.item.publishingAssets!;

    // Save edited CTA + edited primaryCta, keywords, hashtags, pinnedComment,
    // while passing caption unchanged — only actually modified fields must enter editedFields.
    const edited = await saveManualStudioEdits(draft.id, [fixture.account.id], {
      sections: [{ key: "cta", text: "Comment CRM for the exact steps." }],
      publishingAssets: {
        caption: initialAssets.caption, // unchanged!
        primaryCta: "Custom edited CTA: Comment CRM",
        keywords: ["custom crm", "webhook"],
        hashtags: ["#customcrm", "#n8n"],
        pinnedComment: "Custom pinned comment: Kaunsa CRM use karte ho?",
      },
    });
    assert.equal(edited.ok, true);
    if (!edited.ok) return;

    assert.deepEqual(
      edited.item.publishingAssets?.editedFields.sort(),
      ["hashtags", "keywords", "pinnedComment", "primaryCta"],
      "unchanged caption must not be marked edited"
    );

    // Also edit caption once so we verify caption regen clears caption/alternativeCaption
    // from editedFields while keeping the other 4 edited fields intact.
    const editedCaption = await saveManualStudioEdits(draft.id, [fixture.account.id], {
      publishingAssets: {
        caption: "Manual caption before regen",
        primaryCta: "Custom edited CTA: Comment CRM", // unchanged from previous save
      },
    });
    assert.equal(editedCaption.ok, true);
    if (!editedCaption.ok) return;
    assert.ok(editedCaption.item.publishingAssets?.editedFields.includes("caption"));

    const captionRes = await regenerateCaptionForMasterContent(
      draft.id,
      [fixture.account.id],
      provider
    );
    assert.equal(captionRes.ok, true);
    if (!captionRes.ok) return;

    assert.equal(provider.captionCalls.length, 1);
    assert.ok(
      provider.captionCalls[0].userMessage.includes("Comment CRM for the exact steps."),
      "caption regeneration must read the latest edited script"
    );
    assert.equal(
      captionRes.item.publishingAssets?.caption,
      "Updated caption reflecting edited CRM sync script."
    );
    assert.equal(
      captionRes.item.publishingAssets?.alternativeCaption,
      "Alt caption for CRM sync."
    );
    assert.equal(
      captionRes.item.publishingAssets?.primaryCta,
      "Custom edited CTA: Comment CRM"
    );
    assert.deepEqual(captionRes.item.publishingAssets?.keywords, ["custom crm", "webhook"]);
    assert.deepEqual(captionRes.item.publishingAssets?.hashtags, ["#customcrm", "#n8n"]);
    assert.equal(
      captionRes.item.publishingAssets?.pinnedComment,
      "Custom pinned comment: Kaunsa CRM use karte ho?"
    );
    assert.equal(captionRes.item.publishingAssets?.source, "edited");
    assert.deepEqual(
      captionRes.item.publishingAssets?.editedFields.sort(),
      ["hashtags", "keywords", "pinnedComment", "primaryCta"],
      "caption regen must preserve non-caption editedFields and clear caption from editedFields"
    );
    assert.equal(
      captionRes.item.scriptPackage?.sections[5].text,
      "Comment CRM for the exact steps.",
      "scriptPackage must remain untouched by caption regeneration"
    );
  } finally {
    await cleanupAccountMasterContent(fixture.account.id);
    await fixture.cleanup();
  }
});

test("optimistic updatedAt detects stale save conflicts", async () => {
  const fixture = await createFixture();
  try {
    const draft = await createManualContentDraft(fixture.account.id, {}, "Conflict Check");
    const staleTimestamp = draft.updatedAt;

    // Ensure distinct timestamp millisecond on SQLite update
    await new Promise((resolve) => setTimeout(resolve, 15));
    const firstSave = await saveManualStudioEdits(
      draft.id,
      [fixture.account.id],
      { title: "First Update" },
      staleTimestamp
    );
    assert.equal(firstSave.ok, true);

    const conflictingSave = await saveManualStudioEdits(
      draft.id,
      [fixture.account.id],
      { title: "Stale Overwrite" },
      staleTimestamp
    );
    assert.equal(conflictingSave.ok, false);
    if (!conflictingSave.ok) {
      assert.equal(conflictingSave.code, "conflict");
      assert.ok(conflictingSave.latestUpdatedAt);
    }

    const latest = await getStudioContentById(draft.id, [fixture.account.id]);
    assert.equal(latest?.title, "First Update");
  } finally {
    await cleanupAccountMasterContent(fixture.account.id);
    await fixture.cleanup();
  }
});

test("retries once on malformed AI output and preserves draft on QuotaExceededError", async () => {
  const fixture = await createFixture();
  try {
    const draft = await createManualContentDraft(fixture.account.id, {}, "Retry & Quota");

    // 1) Malformed output first, valid on second attempt
    const retryProvider = new ScriptedStudioProvider({
      fullResponses: [
        { sections: [{ key: "hook", text: "incomplete" }] },
        validFullAiOutput("Recovered"),
      ],
    });
    const recovered = await generateFullScriptForMasterContent(
      draft.id,
      [fixture.account.id],
      retryProvider
    );
    assert.equal(recovered.ok, true);
    assert.equal(retryProvider.fullCalls.length, 2);
    assert.ok(retryProvider.fullCalls[1].userMessage.includes("failed validation"));

    // 2) QuotaExceededError preserves already-saved scriptPackage intact
    const quotaProvider = new ScriptedStudioProvider({
      sectionResponses: [new QuotaExceededError("Gemini quota exhausted")],
    });
    const quotaRes = await regenerateScriptSectionForMasterContent(
      draft.id,
      [fixture.account.id],
      { sectionKey: "hook" },
      quotaProvider
    );
    assert.equal(quotaRes.ok, false);
    if (!quotaRes.ok) {
      assert.equal(quotaRes.code, "quota_exceeded");
    }

    const afterQuota = await getStudioContentById(draft.id, [fixture.account.id]);
    assert.ok(afterQuota?.scriptPackage?.sections[0].text.startsWith("Recovered:"));
  } finally {
    await cleanupAccountMasterContent(fixture.account.id);
    await fixture.cleanup();
  }
});

test("review workflow transitions and strict account isolation", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    const draftA = await createManualContentDraft(fixtureA.account.id, {}, "Account A Draft");
    const draftB = await createManualContentDraft(fixtureB.account.id, {}, "Account B Draft");

    const listA = await listStudioContent([fixtureA.account.id]);
    assert.equal(listA.length, 1);
    assert.equal(listA[0].id, draftA.id);

    // Account A cannot read or mutate Account B's draft
    assert.equal(await getStudioContentById(draftB.id, [fixtureA.account.id]), null);
    const crossEdit = await saveManualStudioEdits(draftB.id, [fixtureA.account.id], {
      title: "Hijacked",
    });
    assert.equal(crossEdit.ok, false);
    if (!crossEdit.ok) assert.equal(crossEdit.code, "not_found");

    // Review transitions
    const approved = await updateMasterContentReviewStatus(
      draftA.id,
      [fixtureA.account.id],
      "approve"
    );
    assert.equal(approved.ok, true);
    if (approved.ok) {
      assert.equal(approved.item.reviewStatus, "approved");
      assert.equal(approved.item.status, "ready");
      assert.ok(approved.item.reviewedAt);
    }

    const requested = await updateMasterContentReviewStatus(
      draftA.id,
      [fixtureA.account.id],
      "request_changes"
    );
    assert.equal(requested.ok, true);
    if (requested.ok) {
      assert.equal(requested.item.reviewStatus, "changes_requested");
      assert.equal(requested.item.status, "scripted");
    }
  } finally {
    await cleanupAccountMasterContent(fixtureA.account.id);
    await cleanupAccountMasterContent(fixtureB.account.id);
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("planner format stays preserved during brief/full-script generation and archived/published items reject edits", async () => {
  const fixture = await createFixture();
  try {
    const provider = new ScriptedStudioProvider({
      fullResponses: [validFullAiOutput("Fmt")],
      sectionResponses: [
        {
          key: "hook",
          text: "Updated Hook",
          estimatedSec: 5,
          deliveryNotes: null,
        },
      ],
      captionResponses: [makeScriptedCaptionResponse({ caption: "FmtCap caption" })],
    });

    const carouselDraft = await createManualContentDraft(
      fixture.account.id,
      { language: "hinglish" },
      "Carousel Workflow Checklist",
      null,
      { format: "carousel", seriesOrCampaign: "n8n Basics" }
    );
    assert.equal(carouselDraft.format, "carousel");

    // Full script generation with briefOverride.format="talking_head_reel" must NOT clobber MasterContent.format
    const generated = await generateFullScriptForMasterContent(
      carouselDraft.id,
      [fixture.account.id],
      provider,
      { language: "english", format: "talking_head_reel" }
    );
    assert.equal(generated.ok, true);
    if (generated.ok) {
      assert.equal(generated.item.format, "carousel");
      assert.equal(generated.item.seriesOrCampaign, "n8n Basics");
    }

    // saveManualStudioEdits updating brief.language without patch.format must also preserve "carousel"
    const edited = await saveManualStudioEdits(carouselDraft.id, [fixture.account.id], {
      brief: { language: "hinglish", format: "talking_head_reel" },
    });
    assert.equal(edited.ok, true);
    if (edited.ok) {
      assert.equal(edited.item.format, "carousel");
    }

    // Guard rejected & published items against silent un-archive / un-publish
    for (const lockedStatus of ["rejected", "published"] as const) {
      await db.masterContent.update({
        where: { id: carouselDraft.id },
        data: { status: lockedStatus },
      });

      const editRes = await saveManualStudioEdits(carouselDraft.id, [fixture.account.id], {
        title: "Should fail",
      });
      assert.equal(editRes.ok, false);
      if (!editRes.ok) assert.equal(editRes.code, "validation_error");

      const regenSectionRes = await regenerateScriptSectionForMasterContent(
        carouselDraft.id,
        [fixture.account.id],
        { sectionKey: "hook" },
        provider
      );
      assert.equal(regenSectionRes.ok, false);
      if (!regenSectionRes.ok) assert.equal(regenSectionRes.code, "validation_error");

      const regenCapRes = await regenerateCaptionForMasterContent(
        carouselDraft.id,
        [fixture.account.id],
        provider
      );
      assert.equal(regenCapRes.ok, false);
      if (!regenCapRes.ok) assert.equal(regenCapRes.code, "validation_error");

      const regenFullRes = await generateFullScriptForMasterContent(
        carouselDraft.id,
        [fixture.account.id],
        provider
      );
      assert.equal(regenFullRes.ok, false);
      if (!regenFullRes.ok) assert.equal(regenFullRes.code, "validation_error");

      const row = await db.masterContent.findUnique({ where: { id: carouselDraft.id } });
      assert.equal(row?.status, lockedStatus);
    }
  } finally {
    await cleanupAccountMasterContent(fixture.account.id);
    await fixture.cleanup();
  }
});

test("account learning context stays strictly verified-only, respects opt-in flag across full/section/caption regen, and preserves approval invalidation", async () => {
  const fixture = await createFixture();
  const otherFixture = await createFixture();
  try {
    // 1) Missing account returns safe empty context
    const missingCtx = await loadStudioAccountLearningContext("nonexistent-account-id");
    assert.equal(missingCtx.verifiedPostCount, 0);
    assert.equal(missingCtx.hasEnoughHistory, false);
    assert.deepEqual(missingCtx.summaryLines, []);

    // 2) Create 3 verified MasterContent-linked Reels for fixture.account + 1 unverified staged-AI post + 1 other-account verified post
    const masterLinked = await db.masterContent.create({
      data: {
        accountId: fixture.account.id,
        title: "n8n Webhook Master",
        contentPillar: "n8n Workflows",
        status: "published",
        reviewStatus: "approved",
        reviewedAt: new Date("2026-12-01T10:00:00.000Z"),
      },
    });

    for (let i = 0; i < 3; i++) {
      const content = await db.content.create({
        data: {
          accountId: fixture.account.id,
          platform: "instagram",
          platformContentId: `learn-verified-${i}-${fixture.account.id}`,
          contentType: "reel",
          mediaProductType: "REELS",
          publishedAt: new Date(`2026-12-0${i + 1}T10:00:00.000Z`),
          masterContentId: masterLinked.id,
        },
      });
      await db.analyticsSnapshot.create({
        data: {
          contentId: content.id,
          snapshotDateKey: "2026-12-10",
          status: "ok",
          views: 1000 + i * 200,
          reach: 800 + i * 100,
          saves: 20 + i * 5,
          likes: 50,
          comments: 10,
          shares: 5,
        },
      });
      await db.contentClassification.create({
        data: {
          contentId: content.id,
          accountId: fixture.account.id,
          classificationSource: "manual",
          manuallyVerified: true,
          hookPattern: "question",
          ctaType: "keyword_comment",
          pillar: "n8n Workflows",
        },
      });
    }

    // Unverified staged-AI post must be excluded completely
    const unverifiedPost = await db.content.create({
      data: {
        accountId: fixture.account.id,
        platform: "instagram",
        platformContentId: `learn-unverified-${fixture.account.id}`,
        contentType: "reel",
        mediaProductType: "REELS",
        publishedAt: new Date("2026-12-05T10:00:00.000Z"),
      },
    });
    await db.contentClassification.create({
      data: {
        contentId: unverifiedPost.id,
        accountId: fixture.account.id,
        classificationSource: "ai_inferred",
        manuallyVerified: false,
        pillar: "Unverified Secret Pillar",
        aiSuggestionJson: JSON.stringify({
          pillar: "Unverified Secret Pillar",
          editorialFormat: "demo_walkthrough",
          language: "english",
        }),
      },
    });

    // Other account verified post must NEVER leak
    const otherMaster = await db.masterContent.create({
      data: {
        accountId: otherFixture.account.id,
        title: "Other Account Post",
        contentPillar: "Other Secret Topic",
        status: "published",
      },
    });
    const otherPost = await db.content.create({
      data: {
        accountId: otherFixture.account.id,
        platform: "instagram",
        platformContentId: `learn-other-${otherFixture.account.id}`,
        contentType: "reel",
        publishedAt: new Date("2026-12-06T10:00:00.000Z"),
        masterContentId: otherMaster.id,
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: otherPost.id,
        snapshotDateKey: "2026-12-10",
        status: "ok",
        views: 99999,
        reach: 50000,
      },
    });

    const ctx = await loadStudioAccountLearningContext(fixture.account.id, {
      pillar: "n8n Workflows",
      topic: "Webhook retries",
    });
    assert.equal(ctx.accountId, fixture.account.id);
    assert.equal(ctx.verifiedPostCount, 3);
    assert.equal(ctx.hasEnoughHistory, true);
    assert.deepEqual(
      ctx.topVerifiedTopics.map((t) => t.label),
      ["n8n Workflows"]
    );
    assert.equal(
      ctx.topVerifiedTopics.some((t) => t.label.includes("Unverified") || t.label.includes("Other")),
      false
    );
    assert.ok(ctx.limitationsNote.toLowerCase().includes("spoken language"));
    assert.ok(ctx.summaryLines.length >= 1);

    // Also verify video style + spoken language limitation note when verified rows lack editorialFormat & language
    const noStyleFixture = await createFixture();
    try {
      await db.contentClassification.create({
        data: {
          contentId: noStyleFixture.content.id,
          accountId: noStyleFixture.account.id,
          classificationSource: "manual",
          manuallyVerified: true,
          pillar: "Voice AI",
          editorialFormat: null,
          language: null,
        },
      });
      const noStyleCtx = await loadStudioAccountLearningContext(noStyleFixture.account.id);
      assert.equal(noStyleCtx.verifiedPostCount, 1);
      assert.equal(noStyleCtx.hasEnoughHistory, false);
      assert.ok(noStyleCtx.limitationsNote.toLowerCase().includes("video style"));
      assert.ok(noStyleCtx.limitationsNote.toLowerCase().includes("spoken language"));
    } finally {
      await db.contentClassification.deleteMany({
        where: { accountId: noStyleFixture.account.id },
      });
      await noStyleFixture.cleanup();
    }

    // 3) Opt-in OFF by default: no <verified_account_learnings> in prompt, usedAccountLearning=false
    const draft = await createManualContentDraft(
      fixture.account.id,
      {},
      "Webhook Retries Guide",
      "n8n Workflows"
    );
    const provider = new ScriptedStudioProvider({
      fullResponses: [validFullAiOutput("NoLearn"), validFullAiOutput("WithLearn")],
      sectionResponses: [
        {
          key: "hook",
          text: "Hook using verified learnings.",
          estimatedSec: 5,
          deliveryNotes: null,
        },
      ],
      captionResponses: [
        makeScriptedCaptionResponse({ caption: "Caption using verified learnings." }),
      ],
    });

    const genOff = await generateFullScriptForMasterContent(
      draft.id,
      [fixture.account.id],
      provider
    );
    assert.equal(genOff.ok, true);
    if (!genOff.ok) return;
    assert.equal(
      provider.fullCalls[0].userMessage.includes("<verified_account_learnings>"),
      false
    );
    assert.equal(genOff.item.generationMeta?.usedAccountLearning, false);

    // 4) Opt-in ON via options persists includeAccountLearning on brief & injects learnings
    const genOn = await generateFullScriptForMasterContent(
      draft.id,
      [fixture.account.id],
      provider,
      undefined,
      { includeAccountLearning: true }
    );
    assert.equal(genOn.ok, true);
    if (!genOn.ok) return;
    assert.equal(genOn.item.brief.includeAccountLearning, true);
    assert.equal(genOn.item.generationMeta?.usedAccountLearning, true);
    assert.ok(provider.fullCalls[1].userMessage.includes("<verified_account_learnings>"));
    assert.ok(provider.fullCalls[1].userMessage.includes("n8n Workflows"));
    assert.equal(
      provider.fullCalls[1].userMessage.includes("Unverified Secret Pillar"),
      false
    );

    // Approve draft, then verify section & caption regen honor persisted includeAccountLearning AND invalidate approval
    const approved = await updateMasterContentReviewStatus(
      draft.id,
      [fixture.account.id],
      "approve"
    );
    assert.equal(approved.ok, true);
    assert.equal(approved.ok && approved.item.reviewStatus, "approved");

    const sectionRes = await regenerateScriptSectionForMasterContent(
      draft.id,
      [fixture.account.id],
      { sectionKey: "hook" },
      provider
    );
    assert.equal(sectionRes.ok, true);
    if (!sectionRes.ok) return;
    assert.ok(provider.sectionCalls[0].userMessage.includes("<verified_account_learnings>"));
    assert.equal(sectionRes.item.generationMeta?.usedAccountLearning, true);
    assert.equal(sectionRes.item.reviewStatus, "in_review");
    assert.equal(sectionRes.item.status, "scripted");

    // Explicit opt-out on caption regen skips <verified_account_learnings>
    const captionRes = await regenerateCaptionForMasterContent(
      draft.id,
      [fixture.account.id],
      provider,
      { includeAccountLearning: false }
    );
    assert.equal(captionRes.ok, true);
    if (!captionRes.ok) return;
    assert.equal(
      provider.captionCalls[0].userMessage.includes("<verified_account_learnings>"),
      false
    );
    assert.equal(captionRes.item.generationMeta?.usedAccountLearning, false);
  } finally {
    await db.contentClassification.deleteMany({
      where: { accountId: { in: [fixture.account.id, otherFixture.account.id] } },
    });
    await db.analyticsSnapshot.deleteMany({
      where: { content: { accountId: { in: [fixture.account.id, otherFixture.account.id] } } },
    });
    await db.content.deleteMany({
      where: {
        accountId: { in: [fixture.account.id, otherFixture.account.id] },
        id: { notIn: [fixture.content.id, otherFixture.content.id] },
      },
    });
    await cleanupAccountMasterContent(fixture.account.id);
    await cleanupAccountMasterContent(otherFixture.account.id);
    await fixture.cleanup();
    await otherFixture.cleanup();
  }
});

test("loadStudioAccountLearningContext excludes 1-comment mentions and marks fallback demands isTopicMatch=false", async () => {
  const fixture = await createFixture();
  const extraMemberIds: string[] = [];
  try {
    // 1-comment topic: must NOT be treated as recurring demand
    const singleInter = await fixture.createInteraction("Can you cover single comment topic?");
    await db.commentAnalysis.create({
      data: {
        interactionId: singleInter.id,
        primaryCategory: "TUTORIAL_REQUEST",
        topic: "OneOff Niche Topic",
        sentiment: "neutral",
        businessSignal: false,
        contentSignal: true,
        inputHash: `oneoff-${fixture.tag}`,
      },
    });

    // 2-comment recurring demand unrelated to query topic "Calendar Batching"
    for (let i = 0; i < 2; i += 1) {
      const m = await db.audienceMember.create({
        data: {
          platform: "instagram",
          platformUserId: `rec-u-${i}-${fixture.tag}`,
          username: `recuser${i}`,
        },
      });
      extraMemberIds.push(m.id);
      const inter = await db.interaction.create({
        data: {
          platform: "instagram",
          accountId: fixture.account.id,
          contentId: fixture.content.id,
          audienceMemberId: m.id,
          externalId: `rec-ext-${i}-${fixture.tag}`,
          text: "How do I deploy WhatsApp webhooks?",
          interactionType: "comment",
          publishedAt: new Date(),
        },
      });
      await db.commentAnalysis.create({
        data: {
          interactionId: inter.id,
          primaryCategory: "TUTORIAL_REQUEST",
          topic: "WhatsApp Webhooks",
          sentiment: "neutral",
          businessSignal: true,
          contentSignal: true,
          leadIntent: "WORKFLOW_SETUP",
          inputHash: `rec-${i}-${fixture.tag}`,
        },
      });
    }

    const ctx = await loadStudioAccountLearningContext(fixture.account.id, {
      pillar: "Calendar Batching",
      topic: "Editorial Planning",
    });

    assert.equal(
      ctx.relevantDemands.some((d) => d.label.toLowerCase().includes("oneoff")),
      false,
      "1-comment mention must be excluded from recurring demands"
    );
    const whatsapp = ctx.relevantDemands.find((d) =>
      d.label.toLowerCase().includes("whatsapp")
    );
    assert.ok(whatsapp, "2-comment demand should be surfaced as broader recurring demand");
    assert.equal(whatsapp?.isTopicMatch, false);
  } finally {
    await db.commentAnalysis.deleteMany({
      where: { interaction: { accountId: fixture.account.id } },
    });
    await db.interaction.deleteMany({
      where: { accountId: fixture.account.id },
    });
    if (extraMemberIds.length > 0) {
      await db.audienceMember.deleteMany({ where: { id: { in: extraMemberIds } } });
    }
    await fixture.cleanup();
  }
});

test("createManualContentDraft preserves resolved experiment/post sourceContextJson across generation and manual edits without changing sourceKind", async () => {
  const fixture = await createFixture();
  try {
    await db.contentClassification.create({
      data: {
        contentId: fixture.content.id,
        accountId: fixture.account.id,
        pillar: "Voice AI",
        editorialFormat: "talking_head_reel",
        hookPattern: "question",
        ctaType: "dm_inquiry",
        classificationSource: "manual",
        manuallyVerified: true,
      },
    });
    await db.analyticsSnapshot.create({
      data: {
        contentId: fixture.content.id,
        capturedAt: new Date("2026-12-10T12:00:00.000Z"),
        status: "ok",
        views: 2100,
        reach: 1600,
        likes: 110,
        comments: 12,
        saves: 75,
        shares: 18,
      },
    });

    const draft = await createManualContentDraft(
      fixture.account.id,
      { language: "hinglish", durationPreset: "45_60s" },
      "Voice AI Follow-up",
      "Voice AI",
      {
        sourcePostId: fixture.content.id,
      }
    );

    assert.equal(draft.sourceKind, "manual");
    assert.ok(draft.sourceContext);
    assert.equal(draft.sourceContext!.evidenceBasis, "Inspired by past post");
    assert.equal(draft.sourceContext!.mainTopic, "Voice AI");
    assert.deepEqual(draft.sourceContext!.experiment?.supportingPostIds, [
      fixture.content.id,
    ]);

    const provider = new ScriptedStudioProvider({
      fullResponses: [validFullAiOutput("Exp")],
    });
    const generated = await generateFullScriptForMasterContent(
      draft.id,
      [fixture.account.id],
      provider
    );
    assert.equal(generated.ok, true);
    if (!generated.ok) return;

    assert.equal(generated.item.sourceKind, "manual");
    assert.equal(
      generated.item.sourceContext?.evidenceBasis,
      "Inspired by past post"
    );

    const edited = await saveManualStudioEdits(
      draft.id,
      [fixture.account.id],
      {
        sections: [{ key: "hook", text: "Updated hook preserving experiment context." }],
      },
      generated.item.updatedAt
    );
    assert.equal(edited.ok, true);
    if (!edited.ok) return;

    const rawRow = await db.masterContent.findUniqueOrThrow({ where: { id: draft.id } });
    assert.equal(rawRow.sourceKind, "manual");
    assert.equal(rawRow.sourceContextJson, JSON.stringify(draft.sourceContext));
  } finally {
    await cleanupAccountMasterContent(fixture.account.id);
    await db.analyticsSnapshot.deleteMany({ where: { contentId: fixture.content.id } });
    await db.contentClassification.deleteMany({ where: { contentId: fixture.content.id } });
    await fixture.cleanup();
  }
});
