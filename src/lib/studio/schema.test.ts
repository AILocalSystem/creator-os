import { test } from "node:test";
import assert from "node:assert/strict";
import { createDefaultStudioBrief, SCRIPT_SECTION_KEYS } from "./constants";
import {
  CaptionRegenerationOutputSchema,
  FullScriptGenerationOutputSchema,
  PublishingAssetsOutputSchema,
  SectionRegenerationOutputSchema,
  StudioBriefSchema,
  isDurationWithinTarget,
  materializeFullScriptText,
  normalizeBeatTimings,
  parseBriefJson,
  parseScriptPackageJson,
} from "./schema";

function makeValidSections(overrides: Partial<Record<(typeof SCRIPT_SECTION_KEYS)[number], string>> = {}) {
  return [
    {
      key: "hook" as const,
      text: overrides.hook ?? "WhatsApp AI agent banate waqt ek webhook mistake sab kuch break kar deti hai.",
      estimatedSec: 5,
    },
    {
      key: "problem" as const,
      text: overrides.problem ?? "Jab webhook timeout hota hai, client tools baar-baar same message retry karte hain.",
      estimatedSec: 8,
    },
    {
      key: "context" as const,
      text: overrides.context ?? "Iska matlab user ko ek hi reply teen baar milta hai aur CRM mein duplicate leads banti hain.",
      estimatedSec: 8,
    },
    {
      key: "core_explanation" as const,
      text:
        overrides.core_explanation ??
        "Isko fix karne ke liye n8n workflow mein sabse pehle message ID ko ek lightweight cache ya database mein check karo. Agar woh ID pehle process ho chuki hai, toh workflow ko wahin stop kar do. Naya message ho tabhi agent node aur reply call run karo.",
      estimatedSec: 17,
    },
    {
      key: "practical_example" as const,
      text:
        overrides.practical_example ??
        "Socho ek clinic booking bot chal raha hai. Webhook delay hua aur Meta ne same event dobara bheja. Idempotency check ki wajah se patient ko sirf ek clean confirmation message jaata hai.",
      estimatedSec: 12,
    },
    {
      key: "cta" as const,
      text: overrides.cta ?? "Agar aapko iska step-by-step n8n flow chahiye toh comments mein WEBHOOK likho.",
      estimatedSec: 5,
    },
  ];
}

const VALID_PUBLISHING_ASSETS = {
  caption: "WhatsApp AI agent duplicate replies ko aise roko using idempotency checks in n8n.",
  alternativeCaption: "Building a WhatsApp automation? Make sure webhook retries don't spam your users.",
  primaryCta: "Comments mein WEBHOOK likho agar full node setup dekhna hai.",
  keywords: ["n8n", "whatsapp ai agent", "webhook idempotency"],
  hashtags: ["#aiagent", "#n8n", "#whatsappautomation", "#aiautomation"],
  pinnedComment: "Aap kaunse step pe webhook retries handle karte ho — cache ya database check?",
};

test("FullScriptGenerationOutputSchema validates exact 6 ordered sections + publishingAssets", () => {
  const valid = {
    sections: makeValidSections(),
    publishingAssets: VALID_PUBLISHING_ASSETS,
  };
  const parsed = FullScriptGenerationOutputSchema.safeParse(valid);
  assert.equal(parsed.success, true);

  // Wrong order must fail
  const reordered = {
    sections: [valid.sections[1], valid.sections[0], ...valid.sections.slice(2)],
    publishingAssets: VALID_PUBLISHING_ASSETS,
  };
  assert.equal(FullScriptGenerationOutputSchema.safeParse(reordered).success, false);

  // Missing section must fail
  const truncated = {
    sections: valid.sections.slice(0, 5),
    publishingAssets: VALID_PUBLISHING_ASSETS,
  };
  assert.equal(FullScriptGenerationOutputSchema.safeParse(truncated).success, false);
});

test("SectionRegenerationOutputSchema, PublishingAssetsOutputSchema, and CaptionRegenerationOutputSchema validate payloads", () => {
  assert.equal(
    SectionRegenerationOutputSchema.safeParse({
      key: "hook",
      text: "Ek chhoti si webhook setting aapke poore WhatsApp bot ko duplicate messages se bacha sakti hai.",
      estimatedSec: 6,
      deliveryNotes: "Direct eye contact, crisp pause after setting.",
    }).success,
    true
  );

  assert.equal(PublishingAssetsOutputSchema.safeParse(VALID_PUBLISHING_ASSETS).success, true);
  assert.equal(
    PublishingAssetsOutputSchema.safeParse({ ...VALID_PUBLISHING_ASSETS, keywords: [] }).success,
    false
  );

  assert.equal(
    CaptionRegenerationOutputSchema.safeParse({
      caption: "Concise 2-line Hinglish caption.",
      alternativeCaption: "Concise alternative Hinglish caption.",
    }).success,
    true
  );
  assert.equal(
    CaptionRegenerationOutputSchema.safeParse({
      caption: "   ",
      alternativeCaption: "Alt caption",
    }).success,
    false
  );
});

test("StudioBriefSchema applies Hinglish + 45_60s (55s) defaults via createDefaultStudioBrief", () => {
  const defaults = createDefaultStudioBrief();
  const parsed = StudioBriefSchema.parse(defaults);
  assert.equal(parsed.language, "hinglish");
  assert.equal(parsed.durationPreset, "45_60s");
  assert.equal(parsed.targetDurationSec, 55);
  assert.equal(parsed.format, "talking_head_reel");
});

test("normalizeBeatTimings enforces contiguous timings, realistic word estimates, and drift warning", () => {
  const sections = makeValidSections();
  // Inject absurd AI hint (3 words claiming 55s -> should clamp realistically)
  const withAbsurdHint = sections.map((s) =>
    s.key === "hook" ? { ...s, text: "Stop duplicate webhooks.", estimatedSec: 55, source: "ai" as const } : s
  );

  const pkg = normalizeBeatTimings(withAbsurdHint, 55);
  assert.equal(pkg.sections.length, 6);
  assert.equal(pkg.sections[0].startSec, 0);
  for (let i = 0; i < pkg.sections.length; i++) {
    assert.equal(pkg.sections[i].key, SCRIPT_SECTION_KEYS[i]);
    assert.ok(pkg.sections[i].endSec > pkg.sections[i].startSec);
    if (i > 0) {
      assert.equal(pkg.sections[i].startSec, pkg.sections[i - 1].endSec, "sections must be contiguous");
    }
  }
  assert.ok(pkg.sections[0].endSec <= 6, "3 words must not claim 55s");
  assert.equal(pkg.totalDurationSec, pkg.sections[5].endSec);
  assert.ok(pkg.wordCount > 40);

  // Drift detection when an edited section is long
  const longEdit = makeValidSections({
    core_explanation: new Array(140).fill("step").join(" "),
  }).map((s) => ({ ...s, source: s.key === "core_explanation" ? ("edited" as const) : ("ai" as const) }));

  const drifted = normalizeBeatTimings(longEdit, 55);
  assert.equal(isDurationWithinTarget(drifted.totalDurationSec, 55), false);
  assert.ok(drifted.durationWarning && drifted.durationWarning.includes("target 55s"));
  // Edited section must NOT be shrunk to fit 55s
  const editedSection = drifted.sections.find((s) => s.key === "core_explanation")!;
  assert.ok(editedSection.endSec - editedSection.startSec >= 40);
});

test("materializeFullScriptText and safe JSON parsers work cleanly", () => {
  const pkg = normalizeBeatTimings(makeValidSections(), 55);
  const fullText = materializeFullScriptText(pkg.sections);
  assert.ok(fullText.includes("[Hook · 0s–"));
  assert.ok(fullText.includes("[CTA · "));

  assert.equal(parseBriefJson("not-json"), null);
  assert.equal(parseScriptPackageJson(null), null);
  assert.deepEqual(parseScriptPackageJson(JSON.stringify(pkg)), pkg);
});
