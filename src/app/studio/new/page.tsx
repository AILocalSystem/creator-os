import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { StudioCreationForm } from "@/components/studio/studio-creation-form";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { resolveExperimentStudioContext } from "@/lib/intelligence/experiment-studio-context";
import {
  loadStudioAccountLearningContext,
  type StudioAccountLearningContext,
} from "@/lib/studio/account-learning-context";
import { getStudioContentById } from "@/lib/studio/generate-content";

export const dynamic = "force-dynamic";

function readSingleParam(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  return trimmed || undefined;
}

export default async function StudioNewPage(props: PageProps<"/studio/new">) {
  const [searchParams, scope] = await Promise.all([
    props.searchParams,
    getServerDataScope(),
  ]);

  const draftId = readSingleParam(searchParams.draftId) ?? null;

  const existingDraft = draftId
    ? await getStudioContentById(draftId, scope.scopedAccountIds)
    : null;

  const instagramAccounts = scope.scopedAccounts
    .filter((a) => a.platform === "instagram")
    .map((a) => ({
      id: a.id,
      username: a.username,
      displayName: a.displayName,
    }));

  const prefillTopic = readSingleParam(searchParams.topic);
  const prefillPillar = readSingleParam(searchParams.pillar);
  const prefillObjective = readSingleParam(searchParams.objective);
  const prefillExperimentId = readSingleParam(searchParams.experimentId);
  const prefillSourcePostId = readSingleParam(searchParams.sourcePostId);
  const rawPrefillAccountId = readSingleParam(searchParams.accountId);
  const prefillAccountId =
    rawPrefillAccountId &&
    instagramAccounts.some((a) => a.id === rawPrefillAccountId)
      ? rawPrefillAccountId
      : undefined;

  const previewAccountId =
    prefillAccountId ??
    (instagramAccounts.length === 1 ? instagramAccounts[0].id : undefined);

  const experimentSourceContext =
    !existingDraft &&
    previewAccountId &&
    (prefillExperimentId || prefillSourcePostId)
      ? await resolveExperimentStudioContext(previewAccountId, {
          experimentId: prefillExperimentId,
          sourcePostId: prefillSourcePostId,
        })
      : null;

  const initialPrefill =
    !existingDraft &&
    (prefillTopic ||
      prefillPillar ||
      prefillObjective ||
      prefillAccountId ||
      prefillExperimentId ||
      prefillSourcePostId)
      ? {
          topic: prefillTopic,
          pillar: prefillPillar,
          objective: prefillObjective,
          accountId: prefillAccountId,
          experimentId: prefillExperimentId,
          sourcePostId: prefillSourcePostId,
          experimentSourceContext,
        }
      : undefined;

  const learningEntries = await Promise.all(
    instagramAccounts.map(async (acc) => {
      const ctx = await loadStudioAccountLearningContext(acc.id, {
        pillar: prefillPillar ?? existingDraft?.contentPillar ?? null,
        topic: prefillTopic ?? existingDraft?.topic ?? null,
      });
      return [acc.id, ctx] as const;
    })
  );
  const learningByAccount: Record<string, StudioAccountLearningContext> =
    Object.fromEntries(learningEntries);

  return (
    <div className="flex flex-col gap-6 max-w-6xl">
      <WorkspaceScopeBanner />

      <div className="flex flex-col gap-1 max-w-2xl">
        <h1 className="text-2xl font-semibold">
          {existingDraft ? "Script from Recommendation" : "New Studio Topic"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {existingDraft
            ? "Review the carried-over audience demand evidence, customize voice & target duration, then generate your Reel script package."
            : "Create a manual Reel idea or immediately generate a 6-section Talking-Head Reel script and publishing assets."}
        </p>
      </div>

      <StudioCreationForm
        scopedAccounts={instagramAccounts}
        existingDraft={existingDraft}
        initialPrefill={initialPrefill}
        learningByAccount={learningByAccount}
        missingRequestedDraft={Boolean(draftId && !existingDraft)}
      />
    </div>
  );
}
