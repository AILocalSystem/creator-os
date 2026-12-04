"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { syncInstagram, disconnectInstagram, type SyncOutcome } from "@/app/accounts/actions";
import type { ConnectionIssue, EffectiveAccountStatus } from "@/lib/instagram/sync-status";

export interface SerializedSyncRun {
  id: string;
  syncType: string;
  status: string;
  objectsFetched: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface SerializedInstagramAccount {
  id: string;
  username: string;
  displayName: string | null;
  accountType: string | null;
  platformAccountId: string;
  storedStatus: string;
  effectiveStatus: EffectiveAccountStatus;
  issue: ConnectionIssue;
  hasToken: boolean;
  canSync: boolean;
  needsReconnect: boolean;
  tokenExpiresAt: string | null;
  daysUntilExpiry: number | null;
  lastSyncRun: SerializedSyncRun | null;
}

const STATUS_BADGE_CONFIG: Record<
  EffectiveAccountStatus,
  { label: string; variant: "secondary" | "destructive" | "outline"; className?: string }
> = {
  connected: { label: "Connected", variant: "secondary" },
  expiring_soon: {
    label: "Expiring soon",
    variant: "outline",
    className: "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  expired: { label: "Expired", variant: "destructive" },
  disconnected: { label: "Disconnected", variant: "outline" },
  error: { label: "Error", variant: "destructive" },
};

function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(date) + " UTC"
  );
}

function renderStatusNotice(account: SerializedInstagramAccount) {
  const expiryText = account.tokenExpiresAt ? formatUtcTimestamp(account.tokenExpiresAt) : null;

  if (account.effectiveStatus === "expired") {
    return (
      <div className="text-xs rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-destructive">
        {expiryText
          ? `Access token expired on ${expiryText}. Reconnect Instagram to resume syncing.`
          : "Instagram authorization has expired. Reconnect Instagram to resume syncing."}
      </div>
    );
  }

  if (account.effectiveStatus === "expiring_soon") {
    const daysText =
      account.daysUntilExpiry === 1
        ? "in 1 day"
        : account.daysUntilExpiry !== null
          ? `in ${account.daysUntilExpiry} days`
          : "soon";
    return (
      <div className="text-xs rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-300">
        Access token expires {daysText}
        {expiryText ? ` (${expiryText})` : ""}. Reconnect soon to prevent sync interruption.
      </div>
    );
  }

  if (account.effectiveStatus === "disconnected") {
    return (
      <div className="text-xs rounded-md border p-2.5 text-muted-foreground">
        {account.issue === "missing_token"
          ? "No stored Instagram access token found. Connect Instagram to enable live syncing."
          : "This account is disconnected. Reconnect Instagram to resume syncing."}
      </div>
    );
  }

  if (account.effectiveStatus === "error") {
    return (
      <div className="text-xs rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-destructive">
        Account connection reported an error. Try syncing again or reconnect Instagram.
      </div>
    );
  }

  return null;
}

function renderSyncRunBadge(status: string) {
  if (status === "success") return <Badge variant="secondary">Success</Badge>;
  if (status === "error") return <Badge variant="destructive">Failed</Badge>;
  return <Badge variant="outline">Running</Badge>;
}

export function InstagramAccountCard({ account }: { account: SerializedInstagramAccount }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SyncOutcome | null>(null);
  const badge = STATUS_BADGE_CONFIG[account.effectiveStatus];

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div className="flex flex-col">
          <CardTitle>@{account.username}</CardTitle>
          {account.displayName && (
            <span className="text-xs text-muted-foreground">{account.displayName}</span>
          )}
        </div>
        <Badge variant={badge.variant} className={badge.className}>
          {badge.label}
        </Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="text-sm text-muted-foreground flex flex-col gap-0.5">
          <span>Account type: {account.accountType ?? "unknown"}</span>
          <span>Account ID: {account.platformAccountId}</span>
          {account.tokenExpiresAt && account.effectiveStatus === "connected" && (
            <span>Token valid until: {formatUtcTimestamp(account.tokenExpiresAt)}</span>
          )}
        </div>

        {renderStatusNotice(account)}

        <div className="rounded-md border bg-muted/30 p-2.5 text-xs flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">Last sync</span>
            {account.lastSyncRun ? renderSyncRunBadge(account.lastSyncRun.status) : null}
          </div>
          {account.lastSyncRun ? (
            <>
              <span className="text-muted-foreground">
                {formatUtcTimestamp(account.lastSyncRun.finishedAt ?? account.lastSyncRun.startedAt)}
              </span>
              {account.lastSyncRun.status === "success" && (
                <span className="text-muted-foreground">
                  {account.lastSyncRun.objectsFetched} object
                  {account.lastSyncRun.objectsFetched === 1 ? "" : "s"} fetched
                </span>
              )}
              {account.lastSyncRun.status === "error" && account.lastSyncRun.errorMessage && (
                <span className="text-destructive">{account.lastSyncRun.errorMessage}</span>
              )}
            </>
          ) : (
            <span className="text-muted-foreground">No sync runs recorded yet.</span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={pending || !account.canSync}
            onClick={() => startTransition(async () => setResult(await syncInstagram(account.id)))}
          >
            {pending ? "Syncing..." : "Sync Instagram"}
          </Button>
          {account.needsReconnect && (
            <a href="/api/instagram/connect">
              <Button
                size="sm"
                variant={
                  account.effectiveStatus === "expired" || account.effectiveStatus === "disconnected"
                    ? "default"
                    : "outline"
                }
              >
                Reconnect Instagram
              </Button>
            </a>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={pending || (account.storedStatus === "disconnected" && !account.hasToken)}
            onClick={() =>
              startTransition(async () => {
                setResult(null);
                await disconnectInstagram(account.id);
              })
            }
          >
            Disconnect
          </Button>
        </div>

        {result && (
          <div className="text-sm rounded-md border p-2.5 flex flex-col gap-2">
            {result.status === "success" && (
              <span>
                Synced {result.contentSynced} posts/reels and {result.commentsSynced} comments across{" "}
                {result.contentProcessed} content items.
              </span>
            )}
            {result.status === "auth_failed" && (
              <div className="flex flex-col gap-2 text-destructive">
                <span>
                  {result.reason === "expired" &&
                    "Instagram access token expired — sync did not run. Please reconnect Instagram."}
                  {result.reason === "missing_token" &&
                    "No stored Instagram access token found. Please reconnect Instagram."}
                  {result.reason === "api_auth_error" &&
                    `Instagram authorization failed (${result.message}). Please reconnect Instagram.`}
                </span>
                <div>
                  <a href="/api/instagram/connect">
                    <Button size="xs" variant="outline">
                      Reconnect Instagram
                    </Button>
                  </a>
                </div>
              </div>
            )}
            {result.status === "rate_limited" && (
              <span className="text-destructive">
                Instagram API rate limit reached: {result.message}. Your account stays connected; try again shortly.
              </span>
            )}
            {result.status === "error" && (
              <span className="text-destructive">Sync error: {result.message}</span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
