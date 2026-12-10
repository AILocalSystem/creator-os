import { test } from "node:test";
import assert from "node:assert/strict";
import { CREATOR_NICHE } from "@/lib/ai/prompt";
import { createDefaultStudioBrief } from "./constants";
import {
  buildCaptionRegenerationUserMessage,
  buildFullGenerationUserMessage,
  buildSectionRegenerationUserMessage,
  studioCaptionRegenerationSystemPrompt,
  studioFullGenerationSystemPrompt,
  studioSectionRegenerationSystemPrompt,
} from "./prompt";
import { normalizeBeatTimings } from "./schema";

test("full generation prompt enforces niche, conversational Hinglish default, non-fabrication, and untrusted delimiters", () => {
  const brief = createDefaultStudioBrief();
  const sys = studioFullGenerationSystemPrompt(brief);

  assert.ok(sys.includes(CREATOR_NICHE));
  assert.ok(sys.toLowerCase().includes("hinglish"));
  assert.ok(sys.toLowerCase().includes("short, crisp spoken sentences"));
  assert.ok(sys.toLowerCase().includes("never invent statistics"));
  assert.ok(sys.includes("full JSON blueprint"));
  assert.ok(sys.includes("link bhejta hoon"));
  assert.ok(sys.toLowerCase().includes("never copy or transcribe the spoken script word-for-word"));
  assert.ok(sys.toLowerCase().includes("hey guys"));
  assert.ok(sys.includes("<creator_brief>"));
  assert.ok(sys.includes("<audience_evidence>"));

  const user = buildFullGenerationUserMessage({
    title: "WhatsApp Webhook Deduplication",
    topic: "WhatsApp Webhook Deduplication",
    contentPillar: "n8n Workflows",
    brief,
    sourceContext: {
      topic: "WhatsApp Webhook Deduplication",
      evidenceBasis: "5 comments asked how to stop duplicate WhatsApp replies.",
      whyAudienceWantsIt: "Users hit duplicate message loops on webhook retries.",
      underlyingProblem: "No idempotency check before agent execution.",
      suggestedAngle: "Show a simple message ID check node before reply.",
      suggestedHook: "Same WhatsApp message 3 baar ja raha hai?",
      demandStrength: 82,
      businessRelevance: 40,
      sourceDemandKeys: ["text:whatsapp"],
      evidence: [
        {
          demandLabel: "WhatsApp duplicate replies",
          supportingCommentCount: 5,
          uniqueAudienceCount: 4,
          representativeComments: [
            { authorUsername: "rohit", text: "Bhai reply 2-3 baar jaata hai" },
          ],
        },
      ],
    },
  });

  assert.ok(user.includes("<creator_brief>"));
  assert.ok(user.includes("</creator_brief>"));
  assert.ok(user.includes("<audience_evidence>"));
  assert.ok(user.includes("</audience_evidence>"));
  assert.ok(user.includes("Bhai reply 2-3 baar jaata hai"));
});

test("manual topic prompt handles null sourceContext without inventing evidence", () => {
  const brief = createDefaultStudioBrief({ language: "english", tone: "educational_breakdown", durationPreset: "30s" });
  const sys = studioFullGenerationSystemPrompt(brief);
  assert.ok(sys.includes("Target duration: 30 seconds"));
  assert.ok(sys.toLowerCase().includes("spoken english"));

  const user = buildFullGenerationUserMessage({
    title: "How tool calling works in AI agents",
    brief,
    sourceContext: null,
  });
  assert.ok(user.includes("manual creator topic"));
});

test("section regeneration prompt passes all 6 sections, [TARGET_SECTION], and optional creator instruction", () => {
  const brief = createDefaultStudioBrief();
  const pkg = normalizeBeatTimings(
    [
      { key: "hook", text: "Hook line here for the reel." },
      { key: "problem", text: "Problem line explaining the issue clearly." },
      { key: "context", text: "Context line explaining why it happens." },
      { key: "core_explanation", text: "Core explanation walking through each step." },
      { key: "practical_example", text: "Practical example showing real workflow." },
      { key: "cta", text: "Comment FLOW if you want the breakdown." },
    ],
    55
  );

  const sys = studioSectionRegenerationSystemPrompt(brief);
  assert.ok(sys.includes("[TARGET_SECTION]"));

  const user = buildSectionRegenerationUserMessage({
    title: "AI Agent Error Handling",
    brief,
    sourceContext: null,
    currentSections: pkg.sections,
    targetSectionKey: "hook",
    instruction: "Make the hook sharper for clinic owners",
  });

  assert.ok(user.includes("<target_section>hook</target_section>"));
  assert.ok(user.includes("[hook (Hook) · 0s-"));
  assert.ok(user.includes("[TARGET_SECTION]"));
  assert.ok(user.includes("Core explanation walking through each step."));
  assert.ok(user.includes("<creator_instruction>\nMake the hook sharper for clinic owners\n</creator_instruction>"));
});

test("caption regeneration prompt includes the current edited script text", () => {
  const brief = createDefaultStudioBrief();
  const pkg = normalizeBeatTimings(
    [
      { key: "hook", text: "Edited hook specifically about CRM lead sync." },
      { key: "problem", text: "Leads get dropped between forms and WhatsApp." },
      { key: "context", text: "Manual CSV export creates hours of delay." },
      { key: "core_explanation", text: "Connect webhook directly to validation node." },
      { key: "practical_example", text: "Real estate inquiry routes in seconds." },
      { key: "cta", text: "Comment SYNC for the workflow checklist." },
    ],
    55
  );

  const sys = studioCaptionRegenerationSystemPrompt(brief);
  assert.ok(sys.includes("<current_script>"));
  assert.ok(sys.includes('"caption" and "alternativeCaption"'));
  assert.ok(sys.toLowerCase().includes("concise 2–4 line"));
  assert.ok(sys.toLowerCase().includes("never copy or transcribe the spoken script word-for-word"));
  assert.ok(sys.includes("full JSON blueprint"));

  const user = buildCaptionRegenerationUserMessage({
    title: "CRM Lead Sync",
    brief,
    sourceContext: null,
    currentSections: pkg.sections,
  });

  assert.ok(user.includes("<current_script>"));
  assert.ok(user.includes("Edited hook specifically about CRM lead sync."));
  assert.ok(user.includes("Comment SYNC for the workflow checklist."));
});
