"use server";

import { requireOwnerSession } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { syncInstagramContent } from "@/lib/instagram/sync-content";
import { syncInstagramComments } from "@/lib/instagram/sync-comments";
import {
  evaluateAccountConnectionHealth,
  sanitizeSyncErrorMessage,
} from "@/lib/instagram/sync-status";
import { InstagramProvider } from "@/lib/social/instagram-provider";
import { PlatformAuthError, PlatformRateLimitError } from "@/lib/social/provider";

export type SyncAuthFailureReason = "expired" | "missing_token" | "api_auth_error";

export type SyncOutcome =
  | {
      status: "success";
      syncRunId: string;
      contentSynced: number;
      commentsSynced: number;
      contentProcessed: number;
    }
  | {
      status: "auth_failed";
      syncRunId?: string;
      reason: SyncAuthFailureReason;
      message: string;
    }
  | {
      status: "rate_limited";
      syncRunId?: string;
      message: string;
    }
  | {
      status: "error";
      syncRunId?: string;
      message: string;
    };

export interface ExecuteInstagramSyncOptions {
  provider?: InstagramProvider;
  now?: Date;
}

async function failSyncRun(syncRunId: string, errorMessage: string) {
  await db.syncRun
    .update({
      where: { id: syncRunId },
      data: {
        status: "error",
        errorMessage,
        finishedAt: new Date(),
      },
    })
    .catch(() => {});
}

/**
 * Runs a full Instagram content + comments sync with pre-flight token/status
 * validation, SyncRun audit tracking, and sanitized error reporting.
 * Extracted from the server action so tests can inject a fake provider/clock
 * without Next.js cache revalidation context.
 */
export async function executeInstagramSync(
  accountId: string,
  options?: ExecuteInstagramSyncOptions
): Promise<SyncOutcome> {
  await requireOwnerSession();
  const now = options?.now ?? new Date();
  const account = await db.account.findUnique({ where: { id: accountId } });
  if (!account) {
    await logger.warn("sync", "Instagram sync requested for missing account", { accountId });
    return { status: "error", message: "Instagram account not found." };
  }

  const syncRun = await db.syncRun.create({
    data: {
      accountId: account.id,
      syncType: "manual",
      status: "running",
      objectsFetched: 0,
      startedAt: now,
    },
  });

  const health = evaluateAccountConnectionHealth(account, now);

  if (health.isExpired) {
    const message = "Instagram access token has expired. Please reconnect Instagram.";
    if (account.status !== "expired") {
      await db.account.update({ where: { id: account.id }, data: { status: "expired" } }).catch(() => {});
    }
    await failSyncRun(syncRun.id, message);
    await logger.warn("sync", "Instagram sync skipped: access token expired", {
      accountId: account.id,
      syncRunId: syncRun.id,
      username: account.username,
      tokenExpiresAt: health.tokenExpiresAt?.toISOString() ?? null,
    });
    return { status: "auth_failed", syncRunId: syncRun.id, reason: "expired", message };
  }

  if (!health.hasToken || account.status === "disconnected") {
    const message =
      account.status === "disconnected"
        ? "Instagram account is disconnected. Please reconnect Instagram."
        : "Account has no stored access token. Please reconnect Instagram.";
    await failSyncRun(syncRun.id, message);
    await logger.warn("sync", "Instagram sync skipped: account not connected or missing token", {
      accountId: account.id,
      syncRunId: syncRun.id,
      username: account.username,
      storedStatus: account.status,
      hasToken: health.hasToken,
    });
    return { status: "auth_failed", syncRunId: syncRun.id, reason: "missing_token", message };
  }

  try {
    const { synced: contentSynced } = await syncInstagramContent(account.id, options?.provider);
    const { synced: commentsSynced, contentProcessed } = await syncInstagramComments(account.id, options?.provider);
    const objectsFetched = contentSynced + commentsSynced;

    await db.syncRun.update({
      where: { id: syncRun.id },
      data: {
        status: "success",
        objectsFetched,
        finishedAt: new Date(),
      },
    });

    await logger.info("sync", "Instagram sync completed", {
      accountId: account.id,
      syncRunId: syncRun.id,
      username: account.username,
      contentSynced,
      commentsSynced,
      contentProcessed,
      objectsFetched,
    });

    return {
      status: "success",
      syncRunId: syncRun.id,
      contentSynced,
      commentsSynced,
      contentProcessed,
    };
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err);
    const message = sanitizeSyncErrorMessage(rawMessage);
    await failSyncRun(syncRun.id, message);

    if (err instanceof PlatformAuthError) {
      await db.account.update({ where: { id: account.id }, data: { status: "expired" } }).catch(() => {});
      await logger.error("auth", "Instagram sync failed: authorization rejected", {
        accountId: account.id,
        syncRunId: syncRun.id,
        username: account.username,
        httpStatus: err.details?.httpStatus,
        metaErrorCode: err.details?.metaErrorCode,
        metaErrorType: err.details?.metaErrorType,
        message,
      });
      return { status: "auth_failed", syncRunId: syncRun.id, reason: "api_auth_error", message };
    }

    if (err instanceof PlatformRateLimitError) {
      await logger.warn("rate_limit", "Instagram sync rate limited", {
        accountId: account.id,
        syncRunId: syncRun.id,
        username: account.username,
        httpStatus: err.details?.httpStatus,
        metaErrorCode: err.details?.metaErrorCode,
        message,
      });
      return { status: "rate_limited", syncRunId: syncRun.id, message };
    }

    await logger.error("sync", "Instagram sync failed", {
      accountId: account.id,
      syncRunId: syncRun.id,
      username: account.username,
      errorName: err instanceof Error ? err.name : typeof err,
      message,
    });
    return { status: "error", syncRunId: syncRun.id, message };
  }
}

// Distinguishes failure kinds rather than showing an empty result as if
// there simply were no comments (spec §18).
export async function syncInstagram(accountId: string): Promise<SyncOutcome> {
  await requireOwnerSession();
  const outcome = await executeInstagramSync(accountId);
  revalidatePath("/accounts");
  if (outcome.status === "success") {
    revalidatePath("/content");
    revalidatePath("/comments");
  }
  return outcome;
}

export async function disconnectInstagram(accountId: string) {
  await requireOwnerSession();
  await db.account.update({
    where: { id: accountId },
    data: { status: "disconnected", accessTokenRef: null, refreshTokenRef: null, tokenExpiresAt: null },
  });
  await logger.info("auth", "Instagram account disconnected", { accountId });
  revalidatePath("/accounts");
}
