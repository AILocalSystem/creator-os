// Runs the full Phase 4 pipeline over interaction data via the shared batch
// service (src/lib/ai/run-analysis-batch.ts): analyze comments →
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
import { buildEvaluationReport } from "../src/lib/ai/evaluation-report";
import { activeAnalysisModelName, runAnalysisBatch } from "../src/lib/ai/run-analysis-batch";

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
  const modelName = activeAnalysisModelName();
  console.log(
    `Provider: ${env.AI_PROVIDER} | Model: ${modelName} | Limit: ${limit ?? "none (full dataset)"} | Account: ${account ? `${account.platform}:${account.username}` : "all (full dataset)"}`
  );

  const result = await runAnalysisBatch({
    provider,
    modelName,
    accountId: account?.id,
    limit,
    onlyUnanalyzed: false,
    excludeCreatorAuthoredInQuery: false,
    order: "asc",
    finalizeAggregations: true,
  });

  if (result.quotaExhausted) {
    console.error("Gemini quota/rate limit reached.");
  }

  const report = buildEvaluationReport(result.records);
  console.log(JSON.stringify(report, null, 2));
  if (result.quotaExhausted) {
    console.log(`Stopped early: quota/rate limit reached after ${result.records.length} of ${result.totalEligible} interactions.`);
  }
  console.log(`Leads created/updated: ${result.leadsCreated}`);
  console.log(`Content opportunities: ${result.opportunitiesCount}`);
  console.log(`Community members classified: ${result.communityMembersCount}`);
  console.log(`Notifications created/updated: ${result.notificationsCreated}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
