import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ANALYTICS_METRIC_DEFINITIONS,
  classifyPerformanceTier,
  computeAverage,
  computeBaselineDeltaPct,
  computeCommentRateByReach,
  computeEngagementRateByReach,
  computeMedianBaseline,
  computeRateByReach,
  computeSaveRateByReach,
  computeShareRateByReach,
  computeTotalInteractions,
  getTotalInteractionsDetails,
  parseMetricStatusJson,
} from "./metrics";

test("metrics.ts is strictly client-safe with no server or database imports", () => {
  const filePath = path.join(process.cwd(), "src", "lib", "analytics", "metrics.ts");
  const content = fs.readFileSync(filePath, "utf8");
  const forbiddenPatterns = [
    { label: "@/lib/db", regex: /from\s+["']@\/lib\/db["']/ },
    { label: "@/lib/env", regex: /from\s+["']@\/lib\/env["']/ },
    { label: "@prisma/client", regex: /from\s+["']@prisma\/client["']/ },
    { label: "node:", regex: /from\s+["']node:/ },
  ];
  for (const { label, regex } of forbiddenPatterns) {
    assert.equal(regex.test(content), false, `metrics.ts must not import ${label}`);
  }
});

test("computeTotalInteractions prefers official totalInteractions and preserves explicit zeros", () => {
  assert.deepEqual(
    getTotalInteractionsDetails({ totalInteractions: 120, likes: 50, comments: 10, shares: 5, saves: 10 }),
    { value: 120, source: "official" }
  );
  assert.deepEqual(
    getTotalInteractionsDetails({ totalInteractions: 0, likes: 0, comments: 0 }),
    { value: 0, source: "official" }
  );
  assert.deepEqual(
    getTotalInteractionsDetails({ totalInteractions: null, likes: 12, comments: 3, shares: 2, saves: 8 }),
    { value: 25, source: "calculated" }
  );
  assert.deepEqual(
    getTotalInteractionsDetails({ totalInteractions: null, likes: null, comments: null, shares: null, saves: null }),
    { value: null, source: null }
  );
  assert.equal(computeTotalInteractions(null), null);
});

test("computeRateByReach handles zero, null, and valid denominators honestly", () => {
  assert.equal(computeRateByReach(50, 1000), 5);
  assert.equal(computeRateByReach(0, 1000), 0);
  assert.equal(computeRateByReach(50, 0), null);
  assert.equal(computeRateByReach(50, -10), null);
  assert.equal(computeRateByReach(50, null), null);
  assert.equal(computeRateByReach(null, 1000), null);
  assert.equal(computeRateByReach(Number.NaN, 1000), null);

  const snap = { totalInteractions: 80, likes: 50, comments: 10, shares: 5, saves: 15, reach: 2000 };
  assert.equal(computeEngagementRateByReach(snap), 4);
  assert.equal(computeSaveRateByReach(snap), 0.75);
  assert.equal(computeShareRateByReach(snap), 0.25);
  assert.equal(computeCommentRateByReach(snap), 0.5);
});

test("computeMedianBaseline enforces minSample and computes odd/even medians", () => {
  assert.deepEqual(computeMedianBaseline([100, 200, 300, 400], 5), { median: null, sampleCount: 4 });
  assert.deepEqual(computeMedianBaseline([500, 100, 300, 200, 400], 5), { median: 300, sampleCount: 5 });
  assert.deepEqual(computeMedianBaseline([100, null, 400, 200, undefined, 300, 500, 600], 5), {
    median: 350,
    sampleCount: 6,
  });
});

test("computeBaselineDeltaPct and classifyPerformanceTier guard missing or zero baselines", () => {
  assert.equal(computeBaselineDeltaPct(1500, 1000), 50);
  assert.equal(computeBaselineDeltaPct(750, 1000), -25);
  assert.equal(computeBaselineDeltaPct(1500, 0), null);
  assert.equal(computeBaselineDeltaPct(null, 1000), null);
  assert.equal(computeBaselineDeltaPct(1500, null), null);

  assert.equal(classifyPerformanceTier(50), "outperforming");
  assert.equal(classifyPerformanceTier(5), "baseline");
  assert.equal(classifyPerformanceTier(-25), "underperforming");
  assert.equal(classifyPerformanceTier(null), "insufficient_baseline");
});

test("computeAverage and parseMetricStatusJson handle nulls and malformed JSON safely", () => {
  assert.deepEqual(computeAverage([null, undefined]), { average: null, sampleCount: 0 });
  assert.deepEqual(computeAverage([10, null, 20, 30]), { average: 20, sampleCount: 3 });

  assert.deepEqual(parseMetricStatusJson(null), {});
  assert.deepEqual(parseMetricStatusJson("not-json"), {});
  assert.deepEqual(parseMetricStatusJson('{"views":"ok","avgWatchTimeMs":"unsupported"}'), {
    views: "ok",
    avgWatchTimeMs: "unsupported",
  });
  assert.equal(ANALYTICS_METRIC_DEFINITIONS.engagementRateByReach.denominator, "reach");
  assert.equal(ANALYTICS_METRIC_DEFINITIONS.views.sourceKind, "official");
});
