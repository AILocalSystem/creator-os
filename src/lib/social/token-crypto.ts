import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { env } from "@/lib/env";

// AES-256-GCM at rest — Account.accessTokenRef/refreshTokenRef store the
// ciphertext this produces, never the raw token (spec §4 of the Instagram
// phase: never in logs, UI, or plaintext DB columns). TOKEN_ENCRYPTION_KEY
// can be any string; it's hashed to a fixed 32-byte key so the .env value
// doesn't need to be a precisely-formatted key itself.
function deriveKey(): Buffer {
  if (!env.TOKEN_ENCRYPTION_KEY) {
    throw new Error("TOKEN_ENCRYPTION_KEY is not set in .env — required to store Instagram tokens securely.");
  }
  return createHash("sha256").update(env.TOKEN_ENCRYPTION_KEY).digest();
}

export function encryptToken(plaintext: string): string {
  const key = deriveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv, authTag, ciphertext].map((b) => b.toString("base64")).join(".");
}

export function decryptToken(stored: string): string {
  const key = deriveKey();
  const [ivB64, authTagB64, ciphertextB64] = stored.split(".");
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(authTagB64, "base64");
  const ciphertext = Buffer.from(ciphertextB64, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
