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
