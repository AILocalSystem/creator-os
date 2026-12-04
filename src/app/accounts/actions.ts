"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { syncInstagramContent } from "@/lib/instagram/sync-content";
import { syncInstagramComments } from "@/lib/instagram/sync-comments";
import { PlatformAuthError, PlatformRateLimitError } from "@/lib/social/provider";

export type SyncOutcome =
  | { status: "success"; contentSynced: number; commentsSynced: number; contentProcessed: number }
  | { status: "auth_failed"; message: string }
  | { status: "rate_limited"; message: string }
  | { status: "error"; message: string };

// Distinguishes failure kinds rather than showing an empty result as if
// there simply were no comments (spec §18).
export async function syncInstagram(accountId: string): Promise<SyncOutcome> {
  try {
    const { synced: contentSynced } = await syncInstagramContent(accountId);
    const { synced: commentsSynced, contentProcessed } = await syncInstagramComments(accountId);
    revalidatePath("/accounts");
    revalidatePath("/content");
    revalidatePath("/comments");
    return { status: "success", contentSynced, commentsSynced, contentProcessed };
  } catch (err) {
    if (err instanceof PlatformAuthError) {
      await db.account.update({ where: { id: accountId }, data: { status: "expired" } }).catch(() => {});
      return { status: "auth_failed", message: err.message };
    }
    if (err instanceof PlatformRateLimitError) return { status: "rate_limited", message: err.message };
    return { status: "error", message: err instanceof Error ? err.message : String(err) };
  }
}

export async function disconnectInstagram(accountId: string) {
  await db.account.update({
    where: { id: accountId },
    data: { status: "disconnected", accessTokenRef: null, refreshTokenRef: null, tokenExpiresAt: null },
  });
  revalidatePath("/accounts");
}
