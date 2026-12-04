import { randomUUID } from "node:crypto";
import path from "node:path";
import { db } from "@/lib/db";
import { resolveDatabaseUrl } from "@/lib/env";

// Shared by the Phase 4 test files that need real rows (upsert-lead,
// generate-opportunities, analyze-comment). Runs against the isolated test
// database (prisma/test.db via `npm test` / `scripts/run-tests.ts`), never
// `prisma/dev.db`. Every row is still tagged with a random run id and removed
// in cleanup() so test files don't interfere with one another.
export async function createFixture() {
  const resolvedDb = resolveDatabaseUrl();
  if (path.basename(resolvedDb.replace(/^file:/, "")).toLowerCase() === "dev.db") {
    throw new Error(`Refusing to run test fixture against dev.db (${resolvedDb}). Run tests via npm test.`);
  }

  const tag = randomUUID().slice(0, 8);

  const account = await db.account.create({
    data: { platform: "instagram", platformAccountId: `test-${tag}`, username: `test-${tag}` },
  });
  const content = await db.content.create({
    data: {
      accountId: account.id,
      platform: "instagram",
      platformContentId: `test-content-${tag}`,
      contentType: "reel",
      title: `Test content ${tag}`,
    },
  });
  const audienceMember = await db.audienceMember.create({
    data: { platform: "instagram", platformUserId: `test-user-${tag}`, interactionCount: 1 },
  });

  const interactionIds: string[] = [];
  async function createInteraction(
    text: string,
    overrides: Partial<{
      likeCount: number;
      publishedAt: Date;
      authorExternalId: string;
      authorUsername: string;
      interactionType: string;
    }> = {}
  ) {
    const interaction = await db.interaction.create({
      data: {
        platform: "instagram",
        accountId: account.id,
        contentId: content.id,
        audienceMemberId: audienceMember.id,
        externalId: `test-${tag}-${interactionIds.length}`,
        text,
        interactionType: overrides.interactionType ?? "comment",
        authorExternalId: overrides.authorExternalId,
        authorUsername: overrides.authorUsername,
        likeCount: overrides.likeCount ?? 0,
        publishedAt: overrides.publishedAt ?? new Date(),
      },
    });
    interactionIds.push(interaction.id);
    return interaction;
  }

  async function cleanup() {
    await db.notification.deleteMany({ where: { entityId: { in: interactionIds } } });
    await db.clusterMember.deleteMany({ where: { interactionId: { in: interactionIds } } });
    await db.lead.deleteMany({ where: { interactionId: { in: interactionIds } } });
    await db.commentAnalysis.deleteMany({ where: { interactionId: { in: interactionIds } } });
    await db.interaction.deleteMany({ where: { id: { in: interactionIds } } });
    await db.audienceMember.delete({ where: { id: audienceMember.id } });
    await db.content.delete({ where: { id: content.id } });
    await db.account.delete({ where: { id: account.id } });
  }

  return { tag, account, content, audienceMember, createInteraction, cleanup };
}
