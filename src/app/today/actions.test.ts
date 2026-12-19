import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createFixture } from "@/test-utils/fixture";
import {
  dismissLead,
  generateReplyDraft,
  markLeadContacted,
  reopenLead,
} from "./actions";

test("today enquiry actions enforce Real vs Demo scope and update in-scope leads cleanly", async () => {
  const realFixture = await createFixture();
  const tag = randomUUID().slice(0, 8);
  const demoAccount = await db.account.create({
    data: {
      platform: "instagram",
      platformAccountId: `mock-instagram-${tag}`,
      username: `mock-${tag}`,
      status: "connected",
    },
  });
  const demoContent = await db.content.create({
    data: {
      accountId: demoAccount.id,
      platform: "instagram",
      platformContentId: `mock-post-${tag}`,
      contentType: "reel",
      caption: "Demo caption",
    },
  });
  const demoInteraction = await db.interaction.create({
    data: {
      platform: "instagram",
      accountId: demoAccount.id,
      contentId: demoContent.id,
      externalId: `mock-inter-${tag}`,
      text: "Interested in demo service",
      interactionType: "comment",
    },
  });
  const demoLead = await db.lead.create({
    data: {
      interactionId: demoInteraction.id,
      contentId: demoContent.id,
      platform: "instagram",
      intent: "SERVICE",
      stage: "high_intent",
      status: "new",
      score: 90,
      scoreFactors: JSON.stringify(["Demo inquiry"]),
    },
  });

  const realInteraction = await realFixture.createInteraction(
    "Can you build a WhatsApp agent for my clinic?"
  );
  const realLead = await db.lead.create({
    data: {
      interactionId: realInteraction.id,
      contentId: realFixture.content.id,
      platform: "instagram",
      intent: "AI_AGENT_BUILD",
      stage: "high_intent",
      status: "new",
      score: 92,
      scoreFactors: JSON.stringify(["Explicit clinic ask"]),
    },
  });

  try {
    // Active real account puts getServerDataScope() in "real" mode -> Demo lead actions must reject
    await assert.rejects(
      () => markLeadContacted(demoLead.id),
      /not found in the active account scope/
    );
    await assert.rejects(
      () => dismissLead(demoLead.id),
      /not found in the active account scope/
    );
    await assert.rejects(
      () => reopenLead(demoLead.id),
      /not found in the active account scope/
    );
    await assert.rejects(
      () => generateReplyDraft(demoLead.id),
      /not found in the active account scope/
    );

    const demoStillNew = await db.lead.findUnique({ where: { id: demoLead.id } });
    assert.equal(demoStillNew?.status, "new");

    // In-scope Real lead actions succeed
    const draft = await generateReplyDraft(realLead.id);
    assert.ok(draft.length > 0);

    await markLeadContacted(realLead.id);
    assert.equal(
      (await db.lead.findUnique({ where: { id: realLead.id } }))?.status,
      "contacted"
    );

    await dismissLead(realLead.id);
    assert.equal(
      (await db.lead.findUnique({ where: { id: realLead.id } }))?.status,
      "not_relevant"
    );

    await reopenLead(realLead.id);
    assert.equal(
      (await db.lead.findUnique({ where: { id: realLead.id } }))?.status,
      "new"
    );
  } finally {
    await db.lead.deleteMany({ where: { id: { in: [demoLead.id, realLead.id] } } });
    await db.interaction.deleteMany({ where: { id: demoInteraction.id } });
    await db.content.deleteMany({ where: { id: demoContent.id } });
    await db.account.deleteMany({ where: { id: demoAccount.id } });
    await realFixture.cleanup();
  }
});
