import { test } from "node:test";
import assert from "node:assert/strict";
import { encryptToken, decryptToken } from "./token-crypto";

test("round-trips a token through encrypt/decrypt", () => {
  const original = "IGQVJ...fake-long-lived-token...xyz";
  const encrypted = encryptToken(original);
  assert.notEqual(encrypted, original, "ciphertext must not equal the plaintext");
  assert.equal(decryptToken(encrypted), original);
});

test("different encryptions of the same token produce different ciphertext (random IV)", () => {
  const a = encryptToken("same-token");
  const b = encryptToken("same-token");
  assert.notEqual(a, b);
});
