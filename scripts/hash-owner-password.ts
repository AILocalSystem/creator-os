/**
 * Generates an scrypt password hash suitable for OWNER_PASSWORD_HASH using
 * hidden interactive terminal input so plaintext passwords are never saved in
 * shell history or exposed via process arguments.
 *
 * Usage:
 *   npx tsx scripts/hash-owner-password.ts
 */
import readline from "node:readline";
import { hashOwnerPassword } from "../src/lib/auth/password";

function readHiddenPassword(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(
        new Error(
          "Interactive TTY required for hidden password input. Run this directly in your terminal."
        )
      );
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    const mutable = rl as readline.Interface & {
      stdoutMuted?: boolean;
      _writeToOutput?: (value: string) => void;
    };
    mutable.stdoutMuted = false;
    mutable._writeToOutput = (value: string) => {
      if (mutable.stdoutMuted) {
        if (value.includes("\n") || value.includes("\r")) {
          process.stdout.write("\n");
        }
        return;
      }
      process.stdout.write(value);
    };

    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer);
    });
    mutable.stdoutMuted = true;
  });
}

async function main(): Promise<void> {
  if (process.argv.length > 2) {
    console.error(
      "Do not pass passwords as command-line arguments. Run without arguments for hidden input:\n  npx tsx scripts/hash-owner-password.ts"
    );
    process.exit(1);
  }

  const password = await readHiddenPassword("Enter owner password (hidden, min 12 chars): ");
  if (password.length < 12) {
    console.error("Password must be at least 12 characters.");
    process.exit(1);
  }

  const confirm = await readHiddenPassword("Confirm owner password (hidden): ");
  if (password !== confirm) {
    console.error("Passwords do not match.");
    process.exit(1);
  }

  console.log(hashOwnerPassword(password));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Failed to generate password hash.");
  process.exit(1);
});
