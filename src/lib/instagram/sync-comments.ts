import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { evaluateAccountConnectionHealth } from "@/lib/instagram/sync-status";
import { decryptToken } from "@/lib/social/token-crypto";
import { InstagramProvider } from "@/lib/social/instagram-provider";
import { PlatformAuthError, type NormalizedComment } from "@/lib/social/provider";

export interface SyncCommentsResult {
  synced: number;
  contentProcessed: number;
}

// Idempotent via Interaction's existing @@unique([platform, accountId,
// externalId]) (spec §9). Re-syncing never overwrites `text` on an existing
// row (spec §8) — only likeCount is refreshed.
export async function syncInstagramComments(
  accountId: string,
  provider: InstagramProvider = new InstagramProvider()
): Promise<SyncCommentsResult> {
  const account = await db.account.findUniqueOrThrow({ where: { id: accountId } });
  if (!account.accessTokenRef) throw new Error("Account has no stored access token — reconnect Instagram.");
  const health = evaluateAccountConnectionHealth(account);
  if (health.isExpired) {
    throw new PlatformAuthError("Instagram access token has expired — reconnect Instagram.");
  }
  const accessToken = decryptToken(account.accessTokenRef);

  const contentRows = await db.content.findMany({ where: { accountId, platform: "instagram" } });
  let synced = 0;
  const touchedAudienceMemberIds = new Set<string>();

  for (const content of contentRows) {
    const comments = await provider.getComments(accessToken, content.platformContentId, env.INSTAGRAM_INITIAL_COMMENTS_LIMIT);
    for (const comment of comments) {
      const audienceMemberId = await upsertComment(accountId, content.id, comment);
      if (audienceMemberId) touchedAudienceMemberIds.add(audienceMemberId);
      synced++;
    }
  }

  for (const id of touchedAudienceMemberIds) await recomputeAudienceMemberRollup(id);

  return { synced, contentProcessed: contentRows.length };
}

async function upsertComment(accountId: string, contentId: string, comment: NormalizedComment): Promise<string | undefined> {
  let audienceMemberId: string | undefined;
  // Never invent missing author info (spec §8) — only upsert an
  // AudienceMember when the API actually gave us an author id.
  if (comment.authorExternalId) {
    const member = await db.audienceMember.upsert({
      where: { platform_platformUserId: { platform: "instagram", platformUserId: comment.authorExternalId } },
      create: {
        platform: "instagram",
        platformUserId: comment.authorExternalId,
        username: comment.authorUsername,
      },
      update: {
        username: comment.authorUsername ?? undefined,
      },
    });
    audienceMemberId = member.id;
  }

  await db.interaction.upsert({
    where: { platform_accountId_externalId: { platform: "instagram", accountId, externalId: comment.externalId } },
    create: {
      platform: "instagram",
      accountId,
      contentId,
      externalId: comment.externalId,
      authorExternalId: comment.authorExternalId,
      authorUsername: comment.authorUsername,
      audienceMemberId,
      text: comment.text,
      interactionType: "comment",
      publishedAt: comment.publishedAt,
      likeCount: comment.likeCount ?? 0,
      rawMetadata: comment.rawMetadata ? JSON.stringify(comment.rawMetadata) : null,
    },
    update: {
      likeCount: comment.likeCount ?? 0,
    },
  });

  return audienceMemberId;
}

async function recomputeAudienceMemberRollup(audienceMemberId: string) {
  const stats = await db.interaction.aggregate({
    where: { audienceMemberId },
    _count: { _all: true },
    _min: { publishedAt: true },
    _max: { publishedAt: true },
  });
  await db.audienceMember.update({
    where: { id: audienceMemberId },
    data: {
      interactionCount: stats._count._all,
      firstInteractionAt: stats._min.publishedAt,
      lastInteractionAt: stats._max.publishedAt,
    },
  });
}
