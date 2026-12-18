"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Link2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatNullableInteger,
  formatNullablePercent,
} from "@/components/analytics/analytics-badges";
import { ReconcileContentDialog } from "@/components/analytics/reconcile-content-dialog";
import type { MetricStatusCode } from "@/lib/analytics/metrics";

export interface ContentLibraryRow {
  id: string;
  platform: string;
  contentType: string;
  titleLabel: string;
  publishedDate: string | null;
  commentsCount: number;
  isStandalone: boolean;
  masterContent: {
    id: string;
    title: string;
    status: string;
    contentPillar: string | null;
  } | null;
  latestViews: number | null;
  latestErByReach: number | null;
  snapshotStatus: string | null;
  viewsStatus?: MetricStatusCode;
}

export function ContentLibraryTable({ rows }: { rows: ContentLibraryRow[] }) {
  const [reconcileContentId, setReconcileContentId] = useState<string | null>(null);

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Platform</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Title</TableHead>
            <TableHead>Linked Studio Project</TableHead>
            <TableHead className="text-right">Views / ER</TableHead>
            <TableHead>Published</TableHead>
            <TableHead className="text-right">Comments</TableHead>
            <TableHead className="text-right">Analytics</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((c) => (
            <TableRow key={c.id}>
              <TableCell>
                <Badge variant="outline">{c.platform}</Badge>
              </TableCell>
              <TableCell className="text-muted-foreground">{c.contentType}</TableCell>
              <TableCell className="max-w-xs truncate">{c.titleLabel}</TableCell>
              <TableCell>
                {c.masterContent ? (
                  <div className="flex items-center gap-1.5">
                    <Link href={`/studio/${c.masterContent.id}`}>
                      <Badge variant="secondary" className="max-w-44 truncate">
                        {c.masterContent.title}
                      </Badge>
                    </Link>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setReconcileContentId(c.id)}
                    >
                      Change
                    </Button>
                  </div>
                ) : c.isStandalone ? (
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">Standalone</Badge>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setReconcileContentId(c.id)}
                    >
                      Link
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setReconcileContentId(c.id)}
                  >
                    <Link2 className="size-3" />
                    Link Draft
                  </Button>
                )}
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums text-xs">
                {c.latestViews !== null || c.latestErByReach !== null ? (
                  <span>
                    {formatNullableInteger(c.latestViews, {
                      metricStatus: c.viewsStatus,
                      snapshotStatus: c.snapshotStatus,
                    })}{" "}
                    <span className="text-muted-foreground">
                      · {formatNullablePercent(c.latestErByReach)}
                    </span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="text-muted-foreground font-mono text-xs">
                {c.publishedDate ?? "—"}
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {c.commentsCount}
              </TableCell>
              <TableCell className="text-right">
                <Link href={`/analytics/${c.id}`}>
                  <Button type="button" size="xs" variant="outline">
                    Analytics
                    <ArrowUpRight className="size-3" />
                  </Button>
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <ReconcileContentDialog
        open={reconcileContentId !== null}
        onOpenChange={(open) => {
          if (!open) setReconcileContentId(null);
        }}
        contentId={reconcileContentId}
      />
    </>
  );
}
