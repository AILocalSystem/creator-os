"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AnalyzeCommentsTrigger } from "@/components/analyze-comments-modal";
import { syncInstagram, disconnectInstagram, type SyncOutcome } from "@/app/accounts/actions";
import { formatIstTimestamp } from "@/lib/display";
import type {
  ConnectionIssue,
  EffectiveAccountStatus,
  InsightsReadinessIssue,
} from "@/lib/instagram/sync-status";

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
  isDemo: boolean;
  storedStatus: string;
  effectiveStatus: EffectiveAccountStatus;
  issue: ConnectionIssue;
  hasToken: boolean;
  canSync: boolean;
  needsReconnect: boolean;
  hasInsightsPermission: boolean;
  canSyncInsights: boolean;
  insightsIssue: InsightsReadinessIssue;
  tokenExpiresAt: string | null;
  daysUntilExpiry: number | null;
  unanalyzedCount: number;
  lastSyncRun: SerializedSyncRun | null;
  lastAnalysisRun: SerializedSyncRun | null;
  lastInsightsRun: SerializedSyncRun | null;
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

function renderStatusNotice(account: SerializedInstagramAccount) {
  if (account.isDemo) {
    return (
      <div className="text-xs rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-300">
        Sample demo profile for exploring Creator OS workflows. Live Instagram sync and AI analysis runs are disabled on demo profiles.
      </div>
    );
  }

  const expiryText = formatIstTimestamp(account.tokenExpiresAt);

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
  if (status === "partial") {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400"
      >
        Partial
      </Badge>
    );
  }
  if (status === "error") return <Badge variant="destructive">Failed</Badge>;
  return <Badge variant="outline">Running</Badge>;
}

function NextStepLinks() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-xs">
      <Link href="/today" className="underline underline-offset-2 text-foreground font-medium">
        Review Enquiries &amp; Attention in Today →
      </Link>
      <Link
        href="/analytics?tab=reconcile&range=all"
        className="underline underline-offset-2 text-foreground font-medium"
      >
        Link Newly Published Posts in Analytics →
      </Link>
      <Link href="/opportunities" className="underline underline-offset-2 text-foreground font-medium">
        See Next Content Ideas →
      </Link>
    </div>
  );
}

export function InstagramAccountCard({ account }: { account: SerializedInstagramAccount }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SyncOutcome | null>(null);
  const [analysisCompleted, setAnalysisCompleted] = useState<{
    analyzed: number;
    leadsCreated: number;
  } | null>(null);
  const badge = STATUS_BADGE_CONFIG[account.effectiveStatus];

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <CardTitle>@{account.username}</CardTitle>
            {account.isDemo ? (
              <Badge variant="outline">Demo Profile</Badge>
            ) : (
              <Badge variant="outline">Connected Profile</Badge>
            )}
          </div>
          {account.displayName && (
            <span className="text-xs text-muted-foreground">{account.displayName}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {!account.isDemo && (
            <Badge variant={badge.variant} className={badge.className}>
              {badge.label}
            </Badge>
          )}
          {!account.isDemo && (
            account.hasInsightsPermission ? (
              <Badge
                variant="outline"
                className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                Insights Enabled
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300 max-w-full whitespace-normal text-left h-auto py-0.5"
              >
                Insights Permission Missing — Reconnect Instagram
              </Badge>
            )
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="text-sm text-muted-foreground flex flex-col gap-0.5">
          <span>Profile type: {account.accountType ?? "Creator"}</span>
          <span>Instagram ID: {account.platformAccountId}</span>
          {!account.isDemo && account.tokenExpiresAt && account.effectiveStatus === "connected" && (
            <span>Connection valid until: {formatIstTimestamp(account.tokenExpiresAt)}</span>
          )}
        </div>

        {renderStatusNotice(account)}

        {!account.isDemo && !account.hasInsightsPermission && account.effectiveStatus === "connected" && (
          <div className="text-xs rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-300">
            Instagram Insights permission isn&apos;t enabled yet. Reconnect Instagram to fetch live views, reach, shares, saves, and watch time.
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="rounded-md border bg-muted/30 p-2.5 text-xs flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">Sync History</span>
              {account.lastSyncRun ? renderSyncRunBadge(account.lastSyncRun.status) : null}
            </div>
            {account.lastSyncRun ? (
              <>
                <span className="text-muted-foreground">
                  {formatIstTimestamp(account.lastSyncRun.finishedAt ?? account.lastSyncRun.startedAt)}
                </span>
                {account.lastSyncRun.status === "success" && (
                  <span className="text-muted-foreground">
                    {account.lastSyncRun.objectsFetched} item
                    {account.lastSyncRun.objectsFetched === 1 ? "" : "s"} synced
                  </span>
                )}
                {account.lastSyncRun.status === "error" && account.lastSyncRun.errorMessage && (
                  <span className="text-destructive">{account.lastSyncRun.errorMessage}</span>
                )}
              </>
            ) : (
              <span className="text-muted-foreground">No sync history yet.</span>
            )}
          </div>

          <div className="rounded-md border bg-muted/30 p-2.5 text-xs flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">Last Comment Analysis</span>
              {account.lastAnalysisRun ? renderSyncRunBadge(account.lastAnalysisRun.status) : null}
            </div>
            {account.lastAnalysisRun ? (
              <>
                <span className="text-muted-foreground">
                  {formatIstTimestamp(
                    account.lastAnalysisRun.finishedAt ?? account.lastAnalysisRun.startedAt
                  )}
                </span>
                <span className="text-muted-foreground">
                  {account.lastAnalysisRun.objectsFetched} comment
                  {account.lastAnalysisRun.objectsFetched === 1 ? "" : "s"} analyzed
                </span>
                {account.lastAnalysisRun.errorMessage && (
                  <span
                    className={
                      account.lastAnalysisRun.status === "partial"
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-destructive"
                    }
                  >
                    {account.lastAnalysisRun.errorMessage}
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted-foreground">
                {account.unanalyzedCount > 0
                  ? `${account.unanalyzedCount} unanalyzed comments waiting.`
                  : "No comment analysis runs recorded yet."}
              </span>
            )}
          </div>

          <div className="rounded-md border bg-muted/30 p-2.5 text-xs flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">Last Insights</span>
              {account.lastInsightsRun ? renderSyncRunBadge(account.lastInsightsRun.status) : null}
            </div>
            {account.lastInsightsRun ? (
              <>
                <span className="text-muted-foreground">
                  {formatIstTimestamp(
                    account.lastInsightsRun.finishedAt ?? account.lastInsightsRun.startedAt
                  )}
                </span>
                <span className="text-muted-foreground">
                  {account.lastInsightsRun.syncType === "insights_account"
                    ? `${account.lastInsightsRun.objectsFetched} daily insight${account.lastInsightsRun.objectsFetched === 1 ? "" : "s"} synced`
                    : `${account.lastInsightsRun.objectsFetched} post${account.lastInsightsRun.objectsFetched === 1 ? "" : "s"} synced`}
                </span>
                {account.lastInsightsRun.status === "error" &&
                  account.lastInsightsRun.errorMessage && (
                    <span className="text-destructive">
                      {account.lastInsightsRun.errorMessage}
                    </span>
                  )}
              </>
            ) : (
              <span className="text-muted-foreground">
                {account.isDemo
                  ? "Sample historical insights."
                  : account.hasInsightsPermission
                    ? "No Insights refresh run yet."
                    : "Reconnect Instagram to enable."}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={pending || !account.canSync}
            onClick={() => startTransition(async () => setResult(await syncInstagram(account.id)))}
          >
            {pending ? "Syncing..." : "Sync Instagram"}
          </Button>
          {!account.isDemo && (
            <AnalyzeCommentsTrigger
              accountId={account.id}
              username={account.username}
              initialUnanalyzedCount={account.unanalyzedCount}
              onAnalysisComplete={(summary) => setAnalysisCompleted(summary)}
            />
          )}
          {(account.needsReconnect || (!account.isDemo && !account.hasInsightsPermission)) && (
            <a href="/api/instagram/connect">
              <Button
                size="sm"
                variant={
                  account.effectiveStatus === "expired" ||
                  account.effectiveStatus === "disconnected" ||
                  !account.hasInsightsPermission
                    ? "default"
                    : "outline"
                }
              >
                Reconnect Instagram
              </Button>
            </a>
          )}
          {!account.isDemo && (
            <Button
              size="sm"
              variant="ghost"
              disabled={pending || (account.storedStatus === "disconnected" && !account.hasToken)}
              onClick={() =>
                startTransition(async () => {
                  setResult(null);
                  setAnalysisCompleted(null);
                  await disconnectInstagram(account.id);
                })
              }
            >
              Disconnect
            </Button>
          )}
        </div>

        {analysisCompleted && (
          <div className="text-sm rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 flex flex-col gap-1.5">
            <span>
              Analyzed {analysisCompleted.analyzed} comment
              {analysisCompleted.analyzed === 1 ? "" : "s"}
              {analysisCompleted.leadsCreated > 0
                ? ` and found ${analysisCompleted.leadsCreated} business enquir${analysisCompleted.leadsCreated === 1 ? "y" : "ies"}`
                : ""}
              .
            </span>
            <NextStepLinks />
          </div>
        )}

        {result && (
          <div className="text-sm rounded-md border p-3 flex flex-col gap-2">
            {result.status === "success" && (
              <div className="flex flex-col gap-1.5">
                <span>
                  Synced {result.contentSynced} posts/reels and {result.commentsSynced} comments across{" "}
                  {result.contentProcessed} content items.
                </span>
                <NextStepLinks />
              </div>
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
