"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { setDataModeAction } from "@/app/actions/data-mode";
import type { DataMode } from "@/lib/accounts/account-mode";

export function DataModeSwitcher({
  mode,
  hasRealAccounts,
  hasDemoAccounts,
  realUsernames,
}: {
  mode: DataMode;
  hasRealAccounts: boolean;
  hasDemoAccounts: boolean;
  realUsernames: string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function switchMode(nextMode: DataMode) {
    startTransition(async () => {
      await setDataModeAction(nextMode);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs mb-6 bg-muted/30">
      <div className="flex flex-wrap items-center gap-2">
        {mode === "demo" ? (
          <>
            <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300">
              Demo Mode
            </Badge>
            <span className="text-muted-foreground">
              Viewing seeded sample dataset. Real creator metrics remain isolated.
            </span>
          </>
        ) : (
          <>
            <Badge variant="secondary">Real Account View</Badge>
            <span className="text-muted-foreground">
              {realUsernames.length > 0
                ? `Scoped to ${realUsernames.map((u) => `@${u}`).join(", ")}. Seeded demo data is excluded.`
                : "No real account connected yet."}
            </span>
          </>
        )}
      </div>

      {(hasRealAccounts || hasDemoAccounts) && (
        <div className="flex items-center gap-1.5">
          {hasRealAccounts && (
            <Button
              size="xs"
              variant={mode === "real" ? "default" : "outline"}
              disabled={pending || mode === "real"}
              onClick={() => switchMode("real")}
            >
              Real Account
            </Button>
          )}
          {hasDemoAccounts && (
            <Button
              size="xs"
              variant={mode === "demo" ? "default" : "outline"}
              disabled={pending || mode === "demo"}
              onClick={() => switchMode("demo")}
            >
              Demo Dataset
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
