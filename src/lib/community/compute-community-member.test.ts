import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import { classifyCommunityState, computeCommunityMembers, type CommunitySignals } from "./compute-community-member";

const BASE: CommunitySignals = {
  interactionCount: 0,
  postsEngaged: 0,
  topicsSpan: 0,
  weeksActive: 0,
  meaningfulQuestions: 0,
  technicalCorrections: 0,
  hasCollaborationIntent: false,
};

test("never classifies from a single interaction", () => {
  assert.equal(classifyCommunityState({ ...BASE, interactionCount: 1, postsEngaged: 1 }), null);
});

test("no signal at all → null, not a default state", () => {
  assert.equal(classifyCommunityState(BASE), null);
});

test("superfan requires frequency, breadth, and duration together", () => {
  assert.equal(
    classifyCommunityState({ ...BASE, interactionCount: 8, postsEngaged: 5, weeksActive: 3 }),
    "superfan"
  );
  // Meets frequency but not breadth — should not qualify as superfan.
  assert.notEqual(
    classifyCommunityState({ ...BASE, interactionCount: 8, postsEngaged: 1, weeksActive: 3 }),
    "superfan"
  );
});

test("expert_or_peer needs meaningful questions plus a correction", () => {
  assert.equal(
    classifyCommunityState({ ...BASE, interactionCount: 4, meaningfulQuestions: 3, technicalCorrections: 1 }),
    "expert_or_peer"
  );
});

test("collaboration intent is a direct signal regardless of volume", () => {
  assert.equal(classifyCommunityState({ ...BASE, interactionCount: 2, hasCollaborationIntent: true }), "potential_collaborator");
});

test("returning_engager is the lightest-weight recognized state", () => {
  assert.equal(classifyCommunityState({ ...BASE, interactionCount: 3, postsEngaged: 2 }), "returning_engager");
});

async function markCollaboration(interactionId: string) {
  await db.commentAnalysis.create({
    data: {
      interactionId,
      primaryCategory: "COLLABORATION",
      sentiment: "positive",
      leadIntent: "COLLABORATION",
      requiresReply: true,
      requiresHumanReview: false,
      confidence: 0.9,
      inputHash: "test-hash",
    },
  });
}

test("account-scoped run only classifies members from the given account's own interaction history", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  try {
    const a1 = await fixtureA.createInteraction("Want to collaborate on a project?");
    const a2 = await fixtureA.createInteraction("Following up on that collab idea");
    await markCollaboration(a1.id);
    await markCollaboration(a2.id);

    const b1 = await fixtureB.createInteraction("Want to collaborate too?");
    const b2 = await fixtureB.createInteraction("Following up on my collab idea");
    await markCollaboration(b1.id);
    await markCollaboration(b2.id);

    const scopedToA = await computeCommunityMembers({ accountId: fixtureA.account.id });
    const memberIdsInScopedResult = scopedToA.map((r) => r.audienceMemberId);

    assert.ok(
      memberIdsInScopedResult.includes(fixtureA.audienceMember.id),
      "account A's own qualifying member must be classified"
    );
    assert.equal(
      memberIdsInScopedResult.includes(fixtureB.audienceMember.id),
      false,
      "account B's member must not appear in an account-A-scoped run"
    );

    const aRow = scopedToA.find((r) => r.audienceMemberId === fixtureA.audienceMember.id);
    assert.equal(aRow?.state, "potential_collaborator");
  } finally {
    await db.communityMember.deleteMany({ where: { audienceMemberId: { in: [fixtureA.audienceMember.id, fixtureB.audienceMember.id] } } });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});

test("creator never becomes a community member even with mismatched Instagram Login IDs and case-different username", async () => {
  const fixture = await createFixture();
  await db.account.update({
    where: { id: fixture.account.id },
    data: { platformAccountId: `20000000000000001-${fixture.tag}`, username: `Example_Creator_${fixture.tag}` },
  });

  const post2 = await db.content.create({
    data: {
      accountId: fixture.account.id,
      platform: "instagram",
      platformContentId: `post-2-${fixture.tag}`,
      contentType: "reel",
      title: "Second post",
    },
  });

  // Creator AudienceMember has Meta comment from.id != Account.platformAccountId,
  // and username differs in casing + leading @.
  const creatorAudience = await db.audienceMember.create({
    data: {
      platform: "instagram",
      platformUserId: `17841400000000001-${fixture.tag}`,
      username: `@example_creator_${fixture.tag}`,
      interactionCount: 4,
    },
  });

  const genuineMember = await db.audienceMember.create({
    data: {
      platform: "instagram",
      platformUserId: `genuine-fan-${fixture.tag}`,
      username: `fan_${fixture.tag}`,
      interactionCount: 3,
    },
  });

  const creatorIntIds: string[] = [];
  const genuineIntIds: string[] = [];

  try {
    for (let i = 0; i < 4; i++) {
      const row = await db.interaction.create({
        data: {
          platform: "instagram",
          accountId: fixture.account.id,
          contentId: i % 2 === 0 ? fixture.content.id : post2.id,
          audienceMemberId: creatorAudience.id,
          externalId: `creator-int-${fixture.tag}-${i}`,
          authorExternalId: creatorAudience.platformUserId,
          authorUsername: `example_creator_${fixture.tag}`,
          text: `Creator reply ${i}`,
          interactionType: "comment",
          publishedAt: new Date(Date.now() - i * 86400000),
        },
      });
      creatorIntIds.push(row.id);
    }

    for (let i = 0; i < 3; i++) {
      const row = await db.interaction.create({
        data: {
          platform: "instagram",
          accountId: fixture.account.id,
          contentId: i % 2 === 0 ? fixture.content.id : post2.id,
          audienceMemberId: genuineMember.id,
          externalId: `fan-int-${fixture.tag}-${i}`,
          authorExternalId: genuineMember.platformUserId,
          authorUsername: genuineMember.username,
          text: `Fan comment ${i}`,
          interactionType: "comment",
          publishedAt: new Date(Date.now() - i * 86400000),
        },
      });
      genuineIntIds.push(row.id);
    }

    const scopedResults = await computeCommunityMembers({ accountId: fixture.account.id });
    assert.equal(
      scopedResults.some((r) => r.audienceMemberId === creatorAudience.id),
      false,
      "creator must never appear in scoped computeCommunityMembers results"
    );
    assert.equal(
      await db.communityMember.findUnique({ where: { audienceMemberId: creatorAudience.id } }),
      null,
      "no CommunityMember row may be created for creator"
    );
    assert.ok(
      scopedResults.some((r) => r.audienceMemberId === genuineMember.id && r.state === "returning_engager"),
      "genuine audience member must still be classified accurately"
    );

    // Also verify unscoped computeCommunityMembers() excludes creator identities on each platform.
    await db.communityMember.deleteMany({ where: { audienceMemberId: genuineMember.id } });
    const unscopedResults = await computeCommunityMembers();
    assert.equal(
      unscopedResults.some((r) => r.audienceMemberId === creatorAudience.id),
      false,
      "creator must never appear in unscoped computeCommunityMembers results"
    );
    assert.ok(
      unscopedResults.some((r) => r.audienceMemberId === genuineMember.id),
      "genuine member must still be classified in unscoped run"
    );
  } finally {
    await db.communityMember.deleteMany({
      where: { audienceMemberId: { in: [creatorAudience.id, genuineMember.id] } },
    });
    await db.interaction.deleteMany({ where: { id: { in: [...creatorIntIds, ...genuineIntIds] } } });
    await db.audienceMember.deleteMany({ where: { id: { in: [creatorAudience.id, genuineMember.id] } } });
    await db.content.delete({ where: { id: post2.id } }).catch(() => {});
    await fixture.cleanup();
  }
});

test("stale CommunityMember for creator is removed safely while AudienceMember, Interaction, and CommentAnalysis stay intact", async () => {
  const fixture = await createFixture();
  const creatorAudience = await db.audienceMember.create({
    data: {
      platform: "instagram",
      platformUserId: `creator-alt-id-${fixture.tag}`,
      username: fixture.account.username.toUpperCase(),
      interactionCount: 3,
    },
  });
  const staleCommunity = await db.communityMember.create({
    data: {
      audienceMemberId: creatorAudience.id,
      state: "superfan",
      signals: JSON.stringify({ interactionCount: 10, postsEngaged: 5, weeksActive: 4 }),
    },
  });
  const interaction = await db.interaction.create({
    data: {
      platform: "instagram",
      accountId: fixture.account.id,
      contentId: fixture.content.id,
      audienceMemberId: creatorAudience.id,
      externalId: `stale-int-${fixture.tag}`,
      authorExternalId: creatorAudience.platformUserId,
      authorUsername: fixture.account.username,
      text: "Creator comment",
      interactionType: "comment",
      publishedAt: new Date(),
    },
  });
  const analysis = await db.commentAnalysis.create({
    data: {
      interactionId: interaction.id,
      primaryCategory: "POSITIVE_FEEDBACK",
      confidence: 0.9,
      inputHash: `stale-hash-${fixture.tag}`,
    },
  });

  try {
    await computeCommunityMembers({ accountId: fixture.account.id });

    assert.equal(
      await db.communityMember.findUnique({ where: { id: staleCommunity.id } }),
      null,
      "stale derived CommunityMember record for creator must be deleted"
    );
    assert.ok(
      await db.audienceMember.findUnique({ where: { id: creatorAudience.id } }),
      "AudienceMember row must remain intact"
    );
    assert.ok(
      await db.interaction.findUnique({ where: { id: interaction.id } }),
      "Interaction row must remain intact"
    );
    assert.ok(
      await db.commentAnalysis.findUnique({ where: { interactionId: analysis.interactionId } }),
      "CommentAnalysis row must remain intact"
    );
  } finally {
    await db.communityMember.deleteMany({ where: { id: staleCommunity.id } });
    await db.commentAnalysis.deleteMany({ where: { interactionId: interaction.id } });
    await db.interaction.deleteMany({ where: { id: interaction.id } });
    await db.audienceMember.deleteMany({ where: { id: creatorAudience.id } });
    await fixture.cleanup();
  }
});

test("account-scoped run does not delete a CommunityMember whose interactions belong solely to another account", async () => {
  const fixtureA = await createFixture();
  const fixtureB = await createFixture();
  const sharedIdentityMember = await db.audienceMember.create({
    data: {
      platform: "instagram",
      platformUserId: `b-only-user-${fixtureA.tag}`,
      username: fixtureA.account.username,
      interactionCount: 3,
    },
  });
  const accountBOnlyCommunity = await db.communityMember.create({
    data: {
      audienceMemberId: sharedIdentityMember.id,
      state: "returning_engager",
      signals: JSON.stringify({ interactionCount: 3, postsEngaged: 2, weeksActive: 2 }),
    },
  });
  const bInteraction = await db.interaction.create({
    data: {
      platform: "instagram",
      accountId: fixtureB.account.id,
      contentId: fixtureB.content.id,
      audienceMemberId: sharedIdentityMember.id,
      externalId: `b-only-int-${fixtureA.tag}`,
      authorExternalId: sharedIdentityMember.platformUserId,
      authorUsername: fixtureA.account.username,
      text: "Comment only on account B",
      interactionType: "comment",
      publishedAt: new Date(),
    },
  });

  try {
    await computeCommunityMembers({ accountId: fixtureA.account.id });

    const stillPresent = await db.communityMember.findUnique({
      where: { id: accountBOnlyCommunity.id },
    });
    assert.ok(
      stillPresent,
      "account-A-scoped run must not delete a CommunityMember whose interactions belong solely to account B"
    );
  } finally {
    await db.communityMember.deleteMany({ where: { id: accountBOnlyCommunity.id } });
    await db.interaction.deleteMany({ where: { id: bInteraction.id } });
    await db.audienceMember.deleteMany({ where: { id: sharedIdentityMember.id } });
    await fixtureA.cleanup();
    await fixtureB.cleanup();
  }
});
