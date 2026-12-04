import { test } from "node:test";
import assert from "node:assert/strict";
import { buildUserMessage, systemPrompt } from "./prompt";

const WHATSAPP_AGENT_CAPTION =
  "I charged a real estate builder ₹35,000 just to set up a WhatsApp AI Agent. You don't have to build it yourself — comment 'Setup' and I'll send you the details.";

// Regression coverage for the context bug this fix addresses: real Instagram
// posts almost always have title=null and only a caption — the analyzer must
// not silently fall back to "(unknown)" in that case, and short/ambiguous
// comments must reach the model together with that post context in one
// message (spec: analyzer must not classify comment text in isolation).
for (const comment of ["Setup", "Price?", "How?", "DM", "Template", "Can you build this?"]) {
  test(`"${comment}" is sent to the model together with the real post's caption (no title present)`, () => {
    const message = buildUserMessage({
      text: comment,
      platform: "instagram",
      contentTitle: null,
      contentCaption: WHATSAPP_AGENT_CAPTION,
    });
    assert.ok(message.includes("WhatsApp AI Agent"), "post caption must be present as context");
    assert.ok(message.includes(`Comment: ${comment}`), "the comment text itself must still be present");
    assert.ok(message.indexOf("Post:") < message.indexOf("Comment:"), "post context must precede the comment");
  });
}

test("title takes precedence over caption when a title is actually present", () => {
  const message = buildUserMessage({
    text: "Setup",
    platform: "instagram",
    contentTitle: "Explicit Title",
    contentCaption: WHATSAPP_AGENT_CAPTION,
  });
  assert.ok(message.includes("Post: Explicit Title"));
  assert.ok(!message.includes("WhatsApp AI Agent"));
});

test("falls back to (unknown) when neither title nor caption exists", () => {
  const message = buildUserMessage({ text: "Setup", platform: "instagram" });
  assert.ok(message.includes("Post: (unknown)"));
});

test("long captions are truncated so post context stays bounded", () => {
  const longCaption = "A".repeat(1000);
  const message = buildUserMessage({ text: "Setup", platform: "instagram", contentCaption: longCaption });
  assert.ok(message.includes("…"), "truncated caption should be marked");
  assert.ok(!message.includes("A".repeat(1000)), "the full 1000-char caption must not be sent verbatim");
});

test("a reply is flagged as part of a thread; a top-level comment is not", () => {
  const reply = buildUserMessage({ text: "Sure", platform: "instagram", interactionType: "reply" });
  const comment = buildUserMessage({ text: "Sure", platform: "instagram", interactionType: "comment" });
  assert.ok(reply.includes("reply within a comment thread"));
  assert.ok(!comment.includes("reply within a comment thread"));
});

test("retry hint is appended when present", () => {
  const message = buildUserMessage({ text: "Setup", platform: "instagram", retryHint: "topic was empty" });
  assert.ok(message.includes("Your previous output was invalid: topic was empty"));
});

test("system prompt still instructs the separations the pipeline depends on", () => {
  const prompt = systemPrompt();
  assert.ok(prompt.includes("RESOURCE_REQUEST"), "resource-request-vs-lead separation must remain documented");
  assert.ok(prompt.includes("positive feedback"), "content-request-vs-feedback separation must remain documented");
  assert.ok(prompt.includes("Teaching/training/webinar/course"), "training-vs-generic-interest separation must remain documented");
  assert.ok(prompt.toLowerCase().includes("post context"), "the tightened prompt must explicitly call out using post context");
});
