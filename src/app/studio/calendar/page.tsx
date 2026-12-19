import { Suspense } from "react";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { CalendarWorkspace } from "@/components/calendar/calendar-workspace";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import {
  getCalendarWorkspaceData,
  type CalendarAccountOption,
  type CalendarViewMode,
} from "@/lib/calendar/queries";

export const dynamic = "force-dynamic";

function readSingleParam(val: string | string[] | undefined): string | null {
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function parseViewParam(val: string | null): CalendarViewMode {
  if (val === "week" || val === "agenda") return val;
  return "month";
}

export default async function StudioCalendarPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [searchParams, scope] = await Promise.all([
    props.searchParams,
    getServerDataScope(),
  ]);

  const view = parseViewParam(readSingleParam(searchParams.view));
  const anchorDate = readSingleParam(searchParams.date);
  const status = readSingleParam(searchParams.status);
  const format = readSingleParam(searchParams.format);
  const contentPillar = readSingleParam(searchParams.pillar);
  const accountId = readSingleParam(searchParams.accountId);
  const search = readSingleParam(searchParams.q);
  const archivedRaw = readSingleParam(searchParams.archived);
  const includeRejected =
    archivedRaw === "1" || archivedRaw === "true" || status === "rejected";

  const instagramAccounts: CalendarAccountOption[] = scope.scopedAccounts
    .filter((a) => a.platform === "instagram")
    .map((a) => ({
      id: a.id,
      platform: a.platform,
      username: a.username,
      displayName: a.displayName,
    }));

  const scopedAccountOptions: CalendarAccountOption[] = scope.scopedAccounts.map((a) => ({
    id: a.id,
    platform: a.platform,
    username: a.username,
    displayName: a.displayName,
  }));

  const data = await getCalendarWorkspaceData(scopedAccountOptions, {
    view,
    anchorDate,
    status,
    format,
    contentPillar,
    accountId,
    search,
    includeRejected,
  });

  return (
    <div className="flex flex-col gap-6 max-w-7xl">
      <WorkspaceScopeBanner />

      <Suspense
        fallback={
          <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground animate-pulse">
            Loading Content Calendar…
          </div>
        }
      >
        <CalendarWorkspace initialData={data} scopedAccounts={instagramAccounts} />
      </Suspense>
    </div>
  );
}
