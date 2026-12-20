"use server";

import { requireOwnerSession } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { getAuthorDisplay } from "@/lib/display";
import { TemplateReplyGenerator, type ReplyKind } from "@/lib/replies/reply-generator";

async function assertScopedLead(leadId: string) {
  const scope = await getServerDataScope();
  const lead = await db.lead.findFirst({
    where: {
      id: leadId,
      OR: [
        { interaction: { accountId: { in: scope.scopedAccountIds } } },
        { content: { accountId: { in: scope.scopedAccountIds } } },
      ],
    },
    include: { interaction: true },
  });
  if (!lead) {
    throw new Error("Enquiry not found in the active account scope.");
  }
  return lead;
}

function safeRevalidateTodayPaths() {
  try {
    revalidatePath("/today");
  } catch {
    // No Next.js request store when called directly in unit tests.
  }
}

export async function markLeadContacted(leadId: string) {
  await requireOwnerSession();
  await assertScopedLead(leadId);
  await db.lead.update({ where: { id: leadId }, data: { status: "contacted" } });
  safeRevalidateTodayPaths();
}

export async function dismissLead(leadId: string) {
  await requireOwnerSession();
  await assertScopedLead(leadId);
  await db.lead.update({ where: { id: leadId }, data: { status: "not_relevant" } });
  safeRevalidateTodayPaths();
}

export async function reopenLead(leadId: string) {
  await requireOwnerSession();
  await assertScopedLead(leadId);
  await db.lead.update({ where: { id: leadId }, data: { status: "new" } });
  safeRevalidateTodayPaths();
}

function replyKindFromIntent(intent: string | null): ReplyKind {
  if (intent === "TEACHING" || intent === "TRAINING" || intent === "COURSE") return "teaching";
  if (intent === "WEBINAR") return "webinar";
  if (intent === "RESOURCE") return "resource";
  if (intent === "COLLABORATION" || intent === "SPEAKING") return "collaboration";
  return "lead";
}

// Draft only — never sends anything (spec §18 of Phase 4.5).
export async function generateReplyDraft(leadId: string): Promise<string> {
  await requireOwnerSession();
  const lead = await assertScopedLead(leadId);
  const generator = new TemplateReplyGenerator();
  return generator.generate(replyKindFromIntent(lead.intent), {
    authorName: getAuthorDisplay(lead.interaction, "") || null,
    commentText: lead.interaction?.text ?? "",
    extractedRequest: lead.suggestedResponse,
  });
}
