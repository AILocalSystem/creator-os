"use client";

import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatNullableInteger, formatIstTimestamp } from "@/components/analytics/analytics-badges";
import type { AccountTrendPoint } from "@/lib/analytics/queries";

export function PerformanceTrendChart({
  points,
}: {
  points: AccountTrendPoint[];
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Daily Reach History (IST)</CardTitle>
          <CardDescription>
            Account-level daily time-series snapshots stored indefinitely in Creator OS.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No account-level daily snapshots recorded yet for this range. Click{" "}
            <span className="font-medium text-foreground">Refresh Account Insights</span>{" "}
            above after Insights permission is connected.
          </div>
        </CardContent>
      </Card>
    );
  }

  const hasDailyViews = points.some((p) => p.views !== null);
  const hasDailyEngaged = points.some((p) => p.accountsEngaged !== null);
  const hasDailyInteractions = points.some((p) => p.totalInteractions !== null);
  const hasDailyFollows = points.some((p) => p.follows !== null);

  const width = 720;
  const height = 220;
  const padLeft = 48;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const numericMax = Math.max(
    1,
    ...points.flatMap((p) => [p.views ?? 0, p.reach ?? 0])
  );
  const stepX = points.length > 0 ? plotW / points.length : plotW;
  const barWidth = Math.max(4, Math.min(22, stepX * 0.56));

  const reachCoords = points
    .map((p, idx) => {
      if (p.reach === null) return null;
      const x = padLeft + idx * stepX + stepX / 2;
      const y = padTop + plotH - (p.reach / numericMax) * plotH;
      return { x, y, idx };
    })
    .filter((c): c is { x: number; y: number; idx: number } => c !== null);

  const reachPath = reachCoords
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(" ");

  const activePoint =
    activeIdx !== null && points[activeIdx]
      ? points[activeIdx]
      : points[points.length - 1];

  const yTicks = [0, 0.5, 1].map((ratio) => ({
    ratio,
    value: Math.round(numericMax * ratio),
    y: padTop + plotH - ratio * plotH,
  }));

  const labelStep = Math.max(1, Math.ceil(points.length / 6));

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>
              {hasDailyViews ? "Daily Views & Reach (IST)" : "Daily Reach History (IST)"}
            </CardTitle>
            <CardDescription>
              {hasDailyViews
                ? "Official Meta daily Account Insights (metric_type=time_series)."
                : "Official Meta daily Account Insights (metric_type=time_series). Daily Views are only shown when Meta returns daily time-series values."}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {hasDailyViews && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-xs bg-foreground/20 border border-foreground/40" />
                Daily Views
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-foreground" />
              Daily Reach
            </span>
          </div>
        </div>

        {activePoint && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-muted/30 px-3 py-1.5 text-xs">
            <span className="font-mono font-medium text-foreground">
              {activePoint.periodDateKey} (IST)
            </span>
            {hasDailyViews && (
              <span>
                Daily Views:{" "}
                <strong className="font-mono tabular-nums">
                  {formatNullableInteger(activePoint.views, { context: "account" })}
                </strong>
              </span>
            )}
            <span>
              Daily Reach:{" "}
              <strong className="font-mono tabular-nums">
                {formatNullableInteger(activePoint.reach, { context: "account" })}
              </strong>
            </span>
            {hasDailyFollows && (
              <span>
                Follows:{" "}
                <strong className="font-mono tabular-nums">
                  {formatNullableInteger(activePoint.follows, { context: "account" })}
                </strong>
              </span>
            )}
            {hasDailyEngaged && (
              <span>
                Engaged Accounts:{" "}
                <strong className="font-mono tabular-nums">
                  {formatNullableInteger(activePoint.accountsEngaged, { context: "account" })}
                </strong>
              </span>
            )}
            {hasDailyInteractions && (
              <span>
                Interactions:{" "}
                <strong className="font-mono tabular-nums">
                  {formatNullableInteger(activePoint.totalInteractions, { context: "account" })}
                </strong>
              </span>
            )}
          </div>
        )}
      </CardHeader>

      <CardContent>
        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Daily Instagram Views and Unique Reach trend chart"
            className="w-full h-auto select-none"
          >
            {yTicks.map((tick) => (
              <g key={tick.ratio}>
                <line
                  x1={padLeft}
                  y1={tick.y}
                  x2={width - padRight}
                  y2={tick.y}
                  stroke="currentColor"
                  strokeOpacity={0.1}
                  strokeDasharray={tick.ratio === 0 ? undefined : "3 3"}
                />
                <text
                  x={padLeft - 8}
                  y={tick.y + 3}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px] font-mono"
                >
                  {tick.value >= 1000
                    ? `${(tick.value / 1000).toFixed(tick.value >= 10000 ? 0 : 1)}k`
                    : tick.value}
                </text>
              </g>
            ))}

            {points.map((point, idx) => {
              const cx = padLeft + idx * stepX + stepX / 2;
              const barH =
                point.views !== null ? (point.views / numericMax) * plotH : 0;
              const barY = padTop + plotH - barH;
              const isSelected = activeIdx === idx;

              return (
                <g
                  key={point.periodDateKey}
                  tabIndex={0}
                  role="button"
                  aria-label={`${point.periodDateKey}: Views ${formatNullableInteger(point.views)}, Reach ${formatNullableInteger(point.reach)}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onFocus={() => setActiveIdx(idx)}
                  onMouseLeave={() => setActiveIdx(null)}
                  className="outline-none cursor-pointer"
                >
                  <rect
                    x={padLeft + idx * stepX}
                    y={padTop}
                    width={stepX}
                    height={plotH}
                    fill="transparent"
                  />
                  {point.views !== null && (
                    <rect
                      x={cx - barWidth / 2}
                      y={barY}
                      width={barWidth}
                      height={Math.max(1, barH)}
                      rx={2}
                      className={
                        isSelected
                          ? "fill-foreground/35 stroke-foreground/60"
                          : "fill-foreground/15 stroke-foreground/30"
                      }
                      strokeWidth={1}
                    />
                  )}
                  {(idx % labelStep === 0 || idx === points.length - 1) && (
                    <text
                      x={cx}
                      y={height - 10}
                      textAnchor="middle"
                      className="fill-muted-foreground text-[10px] font-mono"
                    >
                      {point.periodDateKey.slice(5)}
                    </text>
                  )}
                </g>
              );
            })}

            {reachCoords.length > 1 && (
              <path
                d={reachPath}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                className="text-foreground pointer-events-none"
              />
            )}

            {reachCoords.map((pt) => (
              <circle
                key={pt.idx}
                cx={pt.x}
                cy={pt.y}
                r={activeIdx === pt.idx ? 4 : 2.5}
                className="fill-background stroke-foreground pointer-events-none"
                strokeWidth={1.75}
              />
            ))}
          </svg>
        </div>
      </CardContent>
    </Card>
  );
}

export interface SnapshotTimelinePoint {
  id: string;
  capturedAt: string;
  snapshotDateKey: string;
  status: string;
  views: number | null;
  reach: number | null;
}

export function SnapshotProgressionChart({
  snapshots,
}: {
  snapshots: SnapshotTimelinePoint[];
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (snapshots.length === 0) {
    return null;
  }

  const width = 640;
  const height = 170;
  const padLeft = 46;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...snapshots.flatMap((s) => [s.views ?? 0, s.reach ?? 0])
  );
  const stepX = snapshots.length > 1 ? plotW / (snapshots.length - 1) : 0;

  const pointsFor = (key: "views" | "reach") =>
    snapshots
      .map((s, idx) => {
        const val = s[key];
        if (val === null) return null;
        const x =
          snapshots.length === 1 ? padLeft + plotW / 2 : padLeft + idx * stepX;
        const y = padTop + plotH - (val / maxVal) * plotH;
        return { x, y, idx, val };
      })
      .filter(
        (p): p is { x: number; y: number; idx: number; val: number } => p !== null
      );

  const viewPts = pointsFor("views");
  const reachPts = pointsFor("reach");

  const toPath = (pts: Array<{ x: number; y: number }>) =>
    pts
      .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(" ");

  const active =
    activeIdx !== null && snapshots[activeIdx]
      ? snapshots[activeIdx]
      : snapshots[snapshots.length - 1];

  return (
    <div className="flex flex-col gap-3">
      {active && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-muted/30 px-3 py-1.5 text-xs">
          <span className="font-mono text-foreground">
            {formatIstTimestamp(active.capturedAt)}
          </span>
          <span>
            Views:{" "}
            <strong className="font-mono tabular-nums">
              {formatNullableInteger(active.views)}
            </strong>
          </span>
          <span>
            Reach:{" "}
            <strong className="font-mono tabular-nums">
              {formatNullableInteger(active.reach)}
            </strong>
          </span>
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Post snapshot progression over time"
        className="w-full h-auto select-none"
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + plotH - ratio * plotH;
          const val = Math.round(maxVal * ratio);
          return (
            <g key={ratio}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="currentColor"
                strokeOpacity={0.1}
                strokeDasharray={ratio === 0 ? undefined : "3 3"}
              />
              <text
                x={padLeft - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-muted-foreground text-[10px] font-mono"
              >
                {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
              </text>
            </g>
          );
        })}

        {viewPts.length > 1 && (
          <path
            d={toPath(viewPts)}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            className="text-foreground"
          />
        )}
        {reachPts.length > 1 && (
          <path
            d={toPath(reachPts)}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeDasharray="4 3"
            className="text-muted-foreground"
          />
        )}

        {viewPts.map((pt) => (
          <circle
            key={`v-${pt.idx}`}
            cx={pt.x}
            cy={pt.y}
            r={activeIdx === pt.idx ? 4.5 : 3}
            className="fill-foreground stroke-background cursor-pointer"
            strokeWidth={1.5}
            onMouseEnter={() => setActiveIdx(pt.idx)}
            onMouseLeave={() => setActiveIdx(null)}
          />
        ))}
        {reachPts.map((pt) => (
          <circle
            key={`r-${pt.idx}`}
            cx={pt.x}
            cy={pt.y}
            r={activeIdx === pt.idx ? 4 : 2.5}
            className="fill-background stroke-muted-foreground cursor-pointer"
            strokeWidth={1.5}
            onMouseEnter={() => setActiveIdx(pt.idx)}
            onMouseLeave={() => setActiveIdx(null)}
          />
        ))}

        {snapshots.map((s, idx) => {
          const x =
            snapshots.length === 1 ? padLeft + plotW / 2 : padLeft + idx * stepX;
          return (
            <text
              key={s.id}
              x={x}
              y={height - 8}
              textAnchor="middle"
              className="fill-muted-foreground text-[10px] font-mono"
            >
              {s.snapshotDateKey.slice(5)}
            </text>
          );
        })}
      </svg>

      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 bg-foreground" />
          Views (solid)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 border-t-2 border-dashed border-muted-foreground" />
          Unique Reach (dashed)
        </span>
      </div>
    </div>
  );
}
