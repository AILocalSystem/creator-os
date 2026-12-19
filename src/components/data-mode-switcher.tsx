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
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-2.5 text-xs mb-6">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        {mode === "demo" ? (
          <>
            <Badge variant="warning">Demo Mode</Badge>
            <span className="text-muted-foreground">
              Viewing seeded sample dataset. Real creator metrics remain isolated.
            </span>
          </>
        ) : (
          <>
            <Badge variant="success">Real Account</Badge>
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
