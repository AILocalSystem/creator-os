import Link from "next/link";
import { CalendarDays, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WorkspaceScopeBanner } from "@/components/workspace-scope-banner";
import { StudioLandingClient } from "@/components/studio/studio-landing-client";
import { getServerDataScope } from "@/lib/accounts/server-scope";
import { listStudioContent } from "@/lib/studio/generate-content";

export const dynamic = "force-dynamic";

export default async function StudioPage() {
  const scope = await getServerDataScope();
  const items = await listStudioContent(scope.scopedAccountIds);

  const accountUsernames: Record<string, string> = {};
  for (const account of scope.scopedAccounts) {
    accountUsernames[account.id] = account.username;
  }

  return (
    <div className="flex flex-col gap-6 max-w-6xl">
      <WorkspaceScopeBanner />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1 max-w-2xl">
          <h1 className="text-2xl font-semibold">Content Studio</h1>
          <p className="text-sm text-muted-foreground">
            Turn audience demand recommendations or manual topics into structured, time-stamped Talking-Head Reel scripts and publishing assets with human-in-the-loop review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/studio/calendar">
            <Button size="sm" variant="outline">
              <CalendarDays />
              Content Calendar
            </Button>
          </Link>
          <Link href="/opportunities">
            <Button size="sm" variant="outline">
              <Sparkles />
              Explore Recommendations
            </Button>
          </Link>
          <Link href="/studio/new?mode=manual">
            <Button size="sm">
              <Plus />
              New Manual Topic
            </Button>
          </Link>
        </div>
      </div>

      <StudioLandingClient
        items={items}
        accountUsernames={accountUsernames}
        hasAccountsInScope={scope.scopedAccountIds.length > 0}
        mode={scope.mode}
      />
    </div>
  );
}
