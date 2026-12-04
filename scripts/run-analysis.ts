// Runs the full Phase 4 pipeline over interaction data: analyze comments →
// deterministic lead scoring → urgency/priority → deterministic
// content-opportunity aggregation → lightweight community classification →
// idempotent notification decisions. Prints an evaluation report (spec §4 of
// Phase 4.5).
// Usage: npm run db:analyze [limit] [account]
//   limit   - max interactions to process (or ANALYZE_LIMIT=25 env var)
//   account - Account.id, or a platform account's username, to scope the run
//             to (or ANALYZE_ACCOUNT env var). Omit to process every account
//             (original full-dataset behavior, e.g. mock data).
import { db } from "../src/lib/db";
import { env } from "../src/lib/env";
import { getConfiguredProvider } from "../src/lib/ai/get-provider";
import { analyzeInteraction } from "../src/lib/ai/analyze-comment";
import { buildEvaluationReport, type AnalysisRecord } from "../src/lib/ai/evaluation-report";
import { QuotaExceededError } from "../src/lib/ai/provider";
import { upsertLeadFromAnalysis } from "../src/lib/leads/upsert-lead";
import { generateContentOpportunities } from "../src/lib/topics/generate-opportunities";
import { KeywordTopicEngine } from "../src/lib/topics/keyword-topic-engine";
import { computeCommunityMembers } from "../src/lib/community/compute-community-member";
import { decideNotification, decideOpportunityNotification } from "../src/lib/notifications/priority-rules";
import { createNotification } from "../src/lib/notifications/notify";
import { computeUrgency } from "../src/lib/notifications/urgency";
import { computeNotificationPriority } from "../src/lib/notifications/priority";

function activeModelName(): string {
  return env.AI_PROVIDER === "google" ? env.GEMINI_MODEL : "claude-sonnet-4-5";
}

async function main() {
  const argLimit = process.argv[2] ? Number(process.argv[2]) : undefined;
  const envLimit = process.env.ANALYZE_LIMIT ? Number(process.env.ANALYZE_LIMIT) : undefined;
  const limit = argLimit ?? envLimit;

  const accountArg = process.argv[3] ?? process.env.ANALYZE_ACCOUNT;
  const account = accountArg
    ? await db.account.findFirst({ where: { OR: [{ id: accountArg }, { username: accountArg }] } })
    : null;
  if (accountArg && !account) throw new Error(`No account found matching id or username: ${accountArg}`);

  const provider = getConfiguredProvider();
  const modelName = activeModelName();
  console.log(
    `Provider: ${env.AI_PROVIDER} | Model: ${modelName} | Limit: ${limit ?? "none (full dataset)"} | Account: ${account ? `${account.platform}:${account.username}` : "all (full dataset)"}`
  );

  const interactions = await db.interaction.findMany({
    where: account ? { accountId: account.id } : undefined,
    select: { id: true, publishedAt: true },
    take: limit,
    orderBy: { createdAt: "asc" },
  });

  const records: AnalysisRecord[] = [];
  let leadsCreated = 0;
  let notificationsCreated = 0;

  let quotaExhausted = false;

  for (const { id, publishedAt } of interactions) {
    const startedAt = Date.now();
    let result;
    try {
      result = await analyzeInteraction(id, provider);
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        console.error("Gemini quota/rate limit reached.");
        quotaExhausted = true;
        break;
      }
      throw err;
    }
    const durationMs = Date.now() - startedAt;

    if (result.status === "analyzed") {
      records.push({
        interactionId: id,
        status: "analyzed",
        model: modelName,
        timestamp: new Date().toISOString(),
        durationMs,
        primaryCategory: result.output.primaryCategory,
        leadIntent: result.output.leadIntent,
      });

      const lead = await upsertLeadFromAnalysis(id, result.output);
      if (lead) leadsCreated++;

      const ageHours = publishedAt ? (Date.now() - publishedAt.getTime()) / (1000 * 60 * 60) : 0;
      const urgency = computeUrgency({
        leadStage: result.output.leadStage,
        primaryCategory: result.output.primaryCategory,
        requiresHumanReview: result.output.requiresHumanReview,
        ageHours,
      });

      // ponytail: community-based notifications ("high_value_community_interaction")
      // need CommunityMember state, which is only computed in the batch pass
      // below — skipped here rather than recomputing per-comment. Fine for
      // Phase 4; revisit once community computation runs incrementally.
      const decision = decideNotification({ output: result.output, leadScore: lead?.score });
      if (decision) {
        const priority = computeNotificationPriority({ type: decision.type, leadScore: lead?.score, urgency });
        await createNotification(decision, lead ? { type: "lead", id: lead.id } : { type: "interaction", id }, priority);
        notificationsCreated++;
      }
    } else if (result.status === "failed") {
      records.push({ interactionId: id, status: "failed", timestamp: new Date().toISOString(), durationMs, error: result.error });
    } else {
      records.push({ interactionId: id, status: result.status, timestamp: new Date().toISOString(), durationMs });
    }
  }

  const opportunities = await generateContentOpportunities(new KeywordTopicEngine(), { accountId: account?.id });
  for (const { opportunity } of opportunities) {
    const decision = decideOpportunityNotification(opportunity);
    if (decision) {
      const priority = computeNotificationPriority({ type: decision.type });
      await createNotification(decision, { type: "content_opportunity", id: opportunity.id }, priority);
      notificationsCreated++;
    }
  }

  const communityMembers = await computeCommunityMembers({ accountId: account?.id });

  const report = buildEvaluationReport(records);
  console.log(JSON.stringify(report, null, 2));
  if (quotaExhausted) console.log(`Stopped early: quota/rate limit reached after ${records.length} of ${interactions.length} interactions.`);
  console.log(`Leads created/updated: ${leadsCreated}`);
  console.log(`Content opportunities: ${opportunities.length}`);
  console.log(`Community members classified: ${communityMembers.length}`);
  console.log(`Notifications created/updated: ${notificationsCreated}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
