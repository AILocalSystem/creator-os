import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { StudioCreationForm } from "@/components/studio/studio-creation-form";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { getStudioContentById } from "@/lib/studio/generate-content";

export const dynamic = "force-dynamic";

export default async function StudioNewPage(props: PageProps<"/studio/new">) {
  const [searchParams, scope] = await Promise.all([
    props.searchParams,
    getServerDataScope(),
  ]);

  const draftId =
    typeof searchParams.draftId === "string" && searchParams.draftId.trim()
      ? searchParams.draftId.trim()
      : null;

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
        missingRequestedDraft={Boolean(draftId && !existingDraft)}
      />
    </div>
  );
}
