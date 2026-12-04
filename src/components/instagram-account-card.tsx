"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { syncInstagram, disconnectInstagram, type SyncOutcome } from "@/app/accounts/actions";

interface Account {
  id: string;
  username: string;
  accountType: string | null;
  platformAccountId: string;
  status: string;
}

export function InstagramAccountCard({ account }: { account: Account }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SyncOutcome | null>(null);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>@{account.username}</CardTitle>
        <Badge variant={account.status === "connected" ? "secondary" : "destructive"}>{account.status}</Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="text-sm text-muted-foreground flex flex-col gap-0.5">
          <span>Account type: {account.accountType ?? "unknown"}</span>
          <span>Account ID: {account.platformAccountId}</span>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={pending || account.status !== "connected"}
            onClick={() => startTransition(async () => setResult(await syncInstagram(account.id)))}
          >
            Sync Instagram
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => startTransition(() => disconnectInstagram(account.id))}>
            Disconnect
          </Button>
        </div>
        {result && (
          <div className="text-sm rounded-md border p-2">
            {result.status === "success" && (
              <span>
                Synced {result.contentSynced} posts/reels and {result.commentsSynced} comments across {result.contentProcessed} content
                items.
              </span>
            )}
            {result.status === "auth_failed" && (
              <span className="text-destructive">Instagram authorization expired. Please disconnect and reconnect.</span>
            )}
            {result.status === "rate_limited" && <span className="text-destructive">Instagram API rate limit reached: {result.message}</span>}
            {result.status === "error" && <span className="text-destructive">Instagram API error: {result.message}</span>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
