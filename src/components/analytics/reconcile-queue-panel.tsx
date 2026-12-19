"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CheckCircle2, Info, Link2, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { setContentStandaloneAction } from "@/app/analytics/actions";
import {
  formatContentFormatLabel,
  formatIstTimestamp,
  formatNullableInteger,
} from "@/components/analytics/analytics-badges";
import {
  PIPELINE_STATUS_LABELS,
  type ContentPipelineStatus,
} from "@/lib/studio/constants";
import type { ContentPerformanceRow } from "@/lib/analytics/queries";

export function ReconcileQueuePanel({
  rows,
  onOpenReconcile,
  dateRange = "all",
  onShowAllTime,
}: {
  rows: ContentPerformanceRow[];
  onOpenReconcile: (contentId: string) => void;
  dateRange?: string;
  onShowAllTime?: () => void;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const unlinkedRows = rows.filter((r) => !r.masterContent && !r.isStandalone);
  const linkedRows = rows.filter((r) => Boolean(r.masterContent));
  const standaloneRows = rows.filter((r) => !r.masterContent && r.isStandalone);

  async function handleSetStandalone(contentId: string, isStandalone: boolean) {
    setBusyId(contentId);
    setActionError(null);
    try {
      const res = await setContentStandaloneAction({ contentId, isStandalone });
      if (!res.ok) {
        setActionError(res.error);
        return;
      }
      router.refresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not update standalone status."
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-xl border border-border bg-card px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start gap-2">
          <Info className="size-4 shrink-0 mt-0.5 text-muted-foreground" />
          <span className="text-muted-foreground leading-relaxed">
            <strong className="font-medium text-foreground">
              Just published a Reel on Instagram?
            </strong>{" "}
            If it isn&apos;t listed here yet, sync your latest Instagram posts first, then come back to link it to its Studio Script.
          </span>
        </div>
        <Link
          href="/accounts"
          className="font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground shrink-0"
        >
          Go to Instagram Sync →
        </Link>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-xs text-destructive"
        >
          {actionError}
        </div>
      )}

      {/* Section 1: Unlinked Published Posts */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Unlinked Published Posts ({unlinkedRows.length})</CardTitle>
              <CardDescription>
                Connect synced Instagram posts back to their Studio Script, or mark spontaneous uploads as Spontaneous Posts.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {unlinkedRows.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-success-text shrink-0" />
                <span>
                  {dateRange !== "all"
                    ? "No unlinked posts in the selected date window — older posts may still be unlinked."
                    : "All synced posts in this view are either linked to a Studio Script or marked as a Spontaneous Post."}
                </span>
              </div>
              {dateRange !== "all" && onShowAllTime && (
                <Button type="button" size="sm" variant="outline" onClick={onShowAllTime}>
                  Show all time
                </Button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {unlinkedRows.map((row) => {
                const isBusy = busyId === row.id;
                const snippet = row.caption?.trim() || row.title?.trim() || "Untitled post";
                return (
                  <div
                    key={row.id}
                    className="rounded-lg border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <Badge variant="outline">
                          {formatContentFormatLabel(row.mediaProductType, row.contentType)}
                        </Badge>
                        <Badge variant="secondary">@{row.accountUsername}</Badge>
                        <span className="text-muted-foreground font-mono">
                          {formatIstTimestamp(row.publishedAt)}
                        </span>
                        <span className="text-muted-foreground font-mono">
                          · Views: {formatNullableInteger(row.views)}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-foreground line-clamp-2 break-words">
                        {snippet}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => onOpenReconcile(row.id)}
                      >
                        <Link2 className="size-3.5" />
                        Link to Studio Script
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleSetStandalone(row.id, true)}
                      >
                        {isBusy ? <Loader2 className="animate-spin" /> : null}
                        Mark Spontaneous Post
                      </Button>
                      <Link href={`/analytics/${row.id}`}>
                        <Button type="button" size="sm" variant="ghost">
                          Details
                          <ArrowUpRight className="size-3.5" />
                        </Button>
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 2: Linked Posts */}
      <Card>
        <CardHeader>
          <CardTitle>Linked Posts ({linkedRows.length})</CardTitle>
          <CardDescription>
            Published posts connected to a Studio Script. Unlinking never deletes metrics, enquiries, or scripts.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {linkedRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No linked posts in this view yet.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {linkedRows.map((row) => {
                const snippet = row.caption?.trim() || row.title?.trim() || "Untitled post";
                const master = row.masterContent!;
                const statusLabel =
                  master.status in PIPELINE_STATUS_LABELS
                    ? PIPELINE_STATUS_LABELS[master.status as ContentPipelineStatus]
                    : master.status;
                return (
                  <div
                    key={row.id}
                    className="rounded-lg border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <Badge variant="outline">
                          {formatContentFormatLabel(row.mediaProductType, row.contentType)}
                        </Badge>
                        <span className="font-mono text-muted-foreground">
                          {formatIstTimestamp(row.publishedAt)}
                        </span>
                        <Badge variant="secondary">{statusLabel}</Badge>
                        {master.contentPillar && (
                          <Badge variant="outline">{master.contentPillar}</Badge>
                        )}
                      </div>
                      <div className="text-sm font-medium text-foreground">
                        Studio Script:{" "}
                        <Link
                          href={`/studio/${master.id}`}
                          className="underline underline-offset-2 hover:text-muted-foreground"
                        >
                          {master.title}
                        </Link>
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-1 break-words">
                        IG: {snippet}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenReconcile(row.id)}
                      >
                        Change / Unlink
                      </Button>
                      <Link href={`/analytics/${row.id}`}>
                        <Button type="button" size="sm" variant="ghost">
                          Details
                          <ArrowUpRight className="size-3.5" />
                        </Button>
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 3: Spontaneous Posts */}
      <Card>
        <CardHeader>
          <CardTitle>Spontaneous Posts ({standaloneRows.length})</CardTitle>
          <CardDescription>
            Posts intentionally published without a Studio Script. Stats and enquiry tracking still work normally.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {standaloneRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No posts marked as Spontaneous Post in this view.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {standaloneRows.map((row) => {
                const isBusy = busyId === row.id;
                const snippet = row.caption?.trim() || row.title?.trim() || "Untitled post";
                return (
                  <div
                    key={row.id}
                    className="rounded-lg border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <Badge variant="outline">Spontaneous Post</Badge>
                        <Badge variant="outline">
                          {formatContentFormatLabel(row.mediaProductType, row.contentType)}
                        </Badge>
                        <span className="font-mono text-muted-foreground">
                          {formatIstTimestamp(row.publishedAt)}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-foreground line-clamp-2 break-words">
                        {snippet}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => onOpenReconcile(row.id)}
                      >
                        Link to Studio Script
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => void handleSetStandalone(row.id, false)}
                      >
                        {isBusy ? <Loader2 className="animate-spin" /> : null}
                        Unmark Spontaneous Post
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
