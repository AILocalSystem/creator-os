/**
 * Generates an scrypt password hash suitable for OWNER_PASSWORD_HASH.
 *
 * Usage:
 *   npx tsx scripts/hash-owner-password.ts "your-strong-password"
 */
import { hashOwnerPassword } from "../src/lib/auth/password";

const password = process.argv[2];
if (!password || password.length < 12) {
  console.error(
    "Usage: npx tsx scripts/hash-owner-password.ts <password> (minimum 12 characters)"
  );
  process.exit(1);
}

console.log(hashOwnerPassword(password));
