"use client";

import { AlertTriangle, Briefcase, MessageSquare, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  formatLeadIntentLabel,
  formatLeadStatusLabel,
} from "@/lib/display";
import type {
  AnalyticsWorkspaceData,
  DimensionBreakdownItem,
} from "@/lib/analytics/queries";

function BreakdownMiniList({
  title,
  items,
}: {
  title: string;
  items: DimensionBreakdownItem[];
}) {
  return (
    <div className="rounded-lg border p-3.5 flex flex-col gap-3">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">No posts in this filter range.</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {items.map((item) => (
            <div
              key={item.key}
              className="flex flex-col gap-1 border-b pb-2 last:border-b-0 last:pb-0 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground truncate">{item.label}</span>
                <Badge variant="outline" className="font-mono text-[11px] shrink-0">
                  {item.postCount} post{item.postCount === 1 ? "" : "s"}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                <span>
                  Avg Views:{" "}
                  <strong className="font-mono text-foreground">
                    {formatNullableInteger(item.avgViews)}
                  </strong>
                </span>
                <span>
                  Median Engagement Rate:{" "}
                  <strong className="font-mono text-foreground">
                    {formatNullablePercent(item.medianErByReach)}
                  </strong>
                </span>
                <span>
                  Save Rate:{" "}
                  <strong className="font-mono text-foreground">
                    {formatNullablePercent(item.medianSaveRateByReach, { decimals: 2 })}
                  </strong>
                </span>
                <span>
                  Enquiries:{" "}
                  <strong className="font-mono text-foreground">{item.leadCount}</strong>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AttributionInsightsPanel({
  data,
}: {
  data: AnalyticsWorkspaceData;
}) {
  const {
    pillarRollups,
    formatBreakdowns,
    durationBreakdowns,
    sourceKindBreakdowns,
    attributionSummary,
    rows,
  } = data;

  const hookRows = rows
    .filter((r) => r.masterContent?.hookPreview)
    .slice(0, 6);

  return (
    <div className="flex flex-col gap-6">
      {/* Pillar & Topic Breakdown Table */}
      <Card>
        <CardHeader>
          <CardTitle>Main Topic Performance</CardTitle>
          <CardDescription>
            Grouped by linked Studio project Main Topic. Unlinked posts appear under Unassigned / Unlinked until linked.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pillarRollups.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No published posts match the active filters.
            </p>
          ) : (
            <>
              {/* Mobile stacked cards */}
              <div className="flex flex-col gap-3 md:hidden">
                {pillarRollups.map((item) => (
                  <div
                    key={item.key}
                    className="rounded-lg border bg-muted/20 p-3 flex flex-col gap-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm text-foreground break-words">
                        {item.label}
                      </span>
                      <Badge variant="outline" className="font-mono text-[11px] shrink-0">
                        {item.postCount} post{item.postCount === 1 ? "" : "s"}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="text-muted-foreground">Avg Views</div>
                        <div className="font-mono font-semibold tabular-nums">
                          {formatNullableInteger(item.avgViews)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Median Engagement Rate</div>
                        <div className="font-mono font-semibold tabular-nums">
                          {formatNullablePercent(item.medianErByReach)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Median Save Rate</div>
                        <div className="font-mono font-semibold tabular-nums">
                          {formatNullablePercent(item.medianSaveRateByReach, { decimals: 2 })}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Enquiries / Requests</div>
                        <div className="font-mono font-semibold tabular-nums">
                          {item.leadCount} / {item.analyzedRequestCount}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Main Topic</TableHead>
                      <TableHead className="text-right">Posts</TableHead>
                      <TableHead className="text-right">Avg Views</TableHead>
                      <TableHead className="text-right">Median Engagement Rate</TableHead>
                      <TableHead className="text-right">Median Save Rate</TableHead>
                      <TableHead className="text-right">Enquiries</TableHead>
                      <TableHead className="text-right">Request Comments</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pillarRollups.map((item) => (
                      <TableRow key={item.key}>
                        <TableCell className="font-medium">{item.label}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {item.postCount}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullableInteger(item.avgViews)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullablePercent(item.medianErByReach)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatNullablePercent(item.medianSaveRateByReach, { decimals: 2 })}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {item.leadCount}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {item.analyzedRequestCount}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Format, Duration, SourceKind Descriptive Comparison */}
      <Card>
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Format, Duration &amp; Source Comparisons</CardTitle>
            <Badge variant="outline">Descriptive Only</Badge>
          </div>
          <div
            role="note"
            className="flex items-start gap-2 rounded-lg border border-amber-400/60 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            <span>
              Descriptive comparison only — small sample size. Correlation does not prove causation.
            </span>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <BreakdownMiniList title="By Format" items={formatBreakdowns} />
            <BreakdownMiniList title="By Target Duration" items={durationBreakdowns} />
            <BreakdownMiniList
              title="By Ideation Source (Recommendation vs Manual)"
              items={sourceKindBreakdowns}
            />
          </div>

          {hookRows.length > 0 && (
            <div className="rounded-lg border p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <Sparkles className="size-3.5" />
                <span>Linked Opening Lines &amp; Post Results</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {hookRows.map((row) => (
                  <div
                    key={row.id}
                    className="rounded-md border bg-muted/20 p-2.5 text-xs flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground truncate">
                        {row.masterContent?.title}
                      </span>
                      <Badge variant="outline" className="font-mono shrink-0">
                        {formatNullableInteger(row.views)} views
                      </Badge>
                    </div>
                    <p className="text-muted-foreground line-clamp-2">
                      &ldquo;{row.masterContent?.hookPreview}&rdquo;
                    </p>
                    <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground font-mono">
                      <span>Engagement Rate: {formatNullablePercent(row.engagementRateByReach)}</span>
                      <span>·</span>
                      <span>
                        Save Rate: {formatNullablePercent(row.saveRateByReach, { decimals: 2 })}
                      </span>
                      <span>·</span>
                      <span>Enquiries: {row.leadCount}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Business Attribution Summary */}
      <Card>
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Briefcase className="size-4" />
              <span>Enquiries Summary</span>
            </CardTitle>
            <Badge variant="outline">From Comments</Badge>
          </div>
          <div
            role="note"
            className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          >
            Enquiries from real post comments — not verified revenue.
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-lg border p-3.5">
              <div className="text-xs text-muted-foreground">
                Posts with comment enquiries
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums font-mono">
                {attributionSummary.postsWithLeadsCount}
              </div>
            </div>
            <div className="rounded-lg border p-3.5">
              <div className="text-xs text-muted-foreground">
                Total Enquiries
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums font-mono">
                {attributionSummary.totalLeadsCount}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-lg border p-3.5 flex flex-col gap-2">
              <div className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <MessageSquare className="size-3.5" />
                <span>Enquiries by Intent</span>
              </div>
              {attributionSummary.leadsByIntent.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No comment enquiries in this filter range.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {attributionSummary.leadsByIntent.map((item) => (
                    <Badge key={item.intent} variant="secondary">
                      {formatLeadIntentLabel(item.intent)} · {item.count}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border p-3.5 flex flex-col gap-2">
              <div className="text-xs font-medium text-muted-foreground">
                Enquiries by Status
              </div>
              {attributionSummary.leadsByStatus.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No enquiry status records in this filter range.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {attributionSummary.leadsByStatus.map((item) => (
                    <Badge key={item.status} variant="outline">
                      {formatLeadStatusLabel(item.status)} · {item.count}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
