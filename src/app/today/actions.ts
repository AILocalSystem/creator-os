"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getAuthorDisplay } from "@/lib/display";
import { TemplateReplyGenerator, type ReplyKind } from "@/lib/replies/reply-generator";

export async function markLeadContacted(leadId: string) {
  await db.lead.update({ where: { id: leadId }, data: { status: "contacted" } });
  revalidatePath("/today");
  revalidatePath("/leads");
  revalidatePath("/");
}

export async function dismissLead(leadId: string) {
  await db.lead.update({ where: { id: leadId }, data: { status: "not_relevant" } });
  revalidatePath("/today");
  revalidatePath("/leads");
  revalidatePath("/");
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
  const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId }, include: { interaction: true } });
  const generator = new TemplateReplyGenerator();
  return generator.generate(replyKindFromIntent(lead.intent), {
    authorName: getAuthorDisplay(lead.interaction, "") || null,
    commentText: lead.interaction?.text ?? "",
    extractedRequest: lead.suggestedResponse,
  });
}
