import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeLeadIntent } from "./normalize-intent";

test("already-canonical values pass through unchanged", () => {
  assert.equal(normalizeLeadIntent("SERVICE"), "SERVICE");
  assert.equal(normalizeLeadIntent("WEBINAR"), "WEBINAR");
});

test("maps common free-text phrasings to canonical values", () => {
  assert.equal(normalizeLeadIntent("build an AI agent"), "AI_AGENT_BUILD");
  assert.equal(normalizeLeadIntent("can you make this bot"), "AI_AGENT_BUILD");
  assert.equal(normalizeLeadIntent("automation service"), "SERVICE");
  assert.equal(normalizeLeadIntent("build this for my business"), "SERVICE");
  assert.equal(normalizeLeadIntent("do you teach?"), "TEACHING");
  assert.equal(normalizeLeadIntent("how can I learn this, do you mentor?"), "TEACHING");
  assert.equal(normalizeLeadIntent("when is the next webinar"), "WEBINAR");
  assert.equal(normalizeLeadIntent("can you send me the workflow file"), "RESOURCE");
  assert.equal(normalizeLeadIntent("want to collab?"), "COLLABORATION");
});

test("unmappable text returns null, never a made-up value", () => {
  assert.equal(normalizeLeadIntent("nice video!"), null);
  assert.equal(normalizeLeadIntent(""), null);
  assert.equal(normalizeLeadIntent(null), null);
  assert.equal(normalizeLeadIntent(undefined), null);
});
