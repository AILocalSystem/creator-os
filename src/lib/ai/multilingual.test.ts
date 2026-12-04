import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { ScriptedProvider } from "@/test-utils/scripted-provider";
import { analyzeInteraction } from "./analyze-comment";

// The pipeline itself is language-agnostic — it never translates or rewrites
// the original text, only stores whatever structured analysis the provider
// returns for it. These fixtures prove that holds across the languages the
// mock dataset actually contains (spec §19 of the original brief, §20 item
// 14 of Phase 4.5).
const FIXTURES: { label: string; text: string }[] = [
  { label: "English", text: "Can this work with WhatsApp?" },
  { label: "Hindi", text: "WhatsApp pe kaise use karu isse?" },
  { label: "Hinglish", text: "Bhai ye WhatsApp business api se connect hoga kya?" },
  { label: "Marathi", text: "हे WhatsApp सोबत काम करेल का?" },
  { label: "Marathi-English mixed", text: "Hा video khup useful hota, pan WhatsApp integration explain nahi zala" },
];

const OUTPUT = {
  primaryCategory: "TOPIC_REQUEST",
  topic: "WhatsApp AI Agents",
  sentiment: "neutral",
  contentSignal: true,
  businessSignal: false,
  communitySignal: false,
  requiresReply: true,
  requiresHumanReview: false,
  confidence: 0.9,
};

for (const fixture of FIXTURES) {
  test(`${fixture.label}: original text preserved verbatim, analysis persisted`, async () => {
    const testFixture = await createFixture();
    try {
      const interaction = await testFixture.createInteraction(fixture.text);
      const provider = new ScriptedProvider([OUTPUT]);

      const result = await analyzeInteraction(interaction.id, provider);
      assert.equal(result.status, "analyzed");

      const stored = await db.interaction.findUniqueOrThrow({ where: { id: interaction.id } });
      assert.equal(stored.text, fixture.text);

      // The provider actually received the untouched original text.
      assert.equal(provider.calls[0].text, fixture.text);
    } finally {
      await testFixture.cleanup();
    }
  });
}
