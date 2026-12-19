import { notFound } from "next/navigation";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { StudioEditorWorkspace } from "@/components/studio/studio-editor-workspace";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { getLinkedPostsForMasterContent } from "@/lib/analytics/queries";
import { loadStudioAccountLearningContext } from "@/lib/studio/account-learning-context";
import { getStudioContentById } from "@/lib/studio/generate-content";

export const dynamic = "force-dynamic";

export default async function StudioDetailPage(props: PageProps<"/studio/[id]">) {
  const [{ id }, scope] = await Promise.all([
    props.params,
    getServerDataScope(),
  ]);

  const [item, linkedPosts] = await Promise.all([
    getStudioContentById(id, scope.scopedAccountIds),
    getLinkedPostsForMasterContent(id, scope.scopedAccountIds),
  ]);
  if (!item) {
    notFound();
  }

  const accountLearning = await loadStudioAccountLearningContext(item.accountId, {
    pillar: item.contentPillar,
    topic: item.topic,
  });

  const accountUsername =
    scope.scopedAccounts.find((account) => account.id === item.accountId)?.username ?? null;

  return (
    <div className="flex flex-col gap-6 max-w-6xl">
      <WorkspaceScopeBanner />
      <StudioEditorWorkspace
        initialItem={item}
        accountUsername={accountUsername}
        linkedPosts={linkedPosts}
        accountLearning={accountLearning}
      />
    </div>
  );
}
