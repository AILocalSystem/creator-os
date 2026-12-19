import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { evaluateAccountConnectionHealth } from "@/lib/instagram/sync-status";
import { decryptToken } from "@/lib/social/token-crypto";
import { InstagramProvider } from "@/lib/social/instagram-provider";
import { PlatformAuthError, type NormalizedContent } from "@/lib/social/provider";

export interface SyncContentResult {
  synced: number;
}

// Idempotent via Content's existing @@unique([platform, accountId,
// platformContentId]) — no schema change needed (spec §6/§9).
export async function syncInstagramContent(
  accountId: string,
  provider: InstagramProvider = new InstagramProvider()
): Promise<SyncContentResult> {
  const account = await db.account.findUniqueOrThrow({ where: { id: accountId } });
  if (!account.accessTokenRef) throw new Error("Account has no stored access token — reconnect Instagram.");
  const health = evaluateAccountConnectionHealth(account);
  if (health.isExpired) {
    throw new PlatformAuthError("Instagram access token has expired — reconnect Instagram.");
  }
  const accessToken = decryptToken(account.accessTokenRef);

  const items = await provider.getContent(accessToken, env.INSTAGRAM_INITIAL_CONTENT_LIMIT);
  for (const item of items) {
    await upsertContent(accountId, item);
  }
  return { synced: items.length };
}

async function upsertContent(accountId: string, item: NormalizedContent) {
  const data = {
    contentType: item.contentType,
    mediaProductType: item.mediaProductType ?? null,
    caption: item.caption,
    url: item.url,
    thumbnailUrl: item.thumbnailUrl,
    metadata: item.metadata ? JSON.stringify(item.metadata) : null,
  };
  await db.content.upsert({
    where: {
      platform_accountId_platformContentId: { platform: "instagram", accountId, platformContentId: item.platformContentId },
    },
    create: {
      accountId,
      platform: "instagram",
      platformContentId: item.platformContentId,
      publishedAt: item.publishedAt,
      status: "published",
      ...data,
    },
    update: data,
  });
}
