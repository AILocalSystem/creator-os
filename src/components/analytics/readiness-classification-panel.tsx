"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  Sparkles,
  Tag,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  runControlledInsightsBackfillAction,
  saveContentClassificationAction,
  suggestContentClassificationAction,
} from "@/app/analytics/actions";
import {
  formatContentFormatLabel,
  formatIstShortDate,
  formatIstTimestamp,
  formatNullableInteger,
  SnapshotStatusBadge,
} from "@/components/analytics/analytics-badges";
import type { InsightsSyncOutcome } from "@/lib/analytics/sync-insights";
import {
  STUDIO_LANGUAGES,
  STUDIO_TONES,
  type StudioLanguage,
  type StudioTone,
} from "@/lib/enums";
import {
  CTA_TYPES,
  CTA_TYPE_LABELS,
  EDITORIAL_FORMATS,
  EDITORIAL_FORMAT_LABELS,
  HOOK_PATTERNS,
  HOOK_PATTERN_LABELS,
  HOOK_TEXT_ORIGINS,
  HOOK_TEXT_ORIGIN_LABELS,
  type CtaType,
  type EditorialFormat,
  type HookPattern,
  type HookTextOrigin,
  type StagedClassificationSuggestion,
} from "@/lib/intelligence/classification-constants";
import type {
  HistoricalPostReadinessRow,
  Phase7ReadinessWorkspaceData,
} from "@/lib/intelligence/readiness";
import {
  STUDIO_LANGUAGE_LABELS,
  STUDIO_TONE_LABELS,
} from "@/lib/studio/constants";

type ReadinessFilter =
  | "all"
  | "incomplete"
  | "ai_pending"
  | "verified"
  | "master_linked";

export interface ReadinessTargetAccount {
  id: string;
  username: string;
  isDemo: boolean;
  canSyncInsights: boolean;
}

const NONE_SENTINEL = "__none__";

export function ReadinessClassificationPanel({
  readiness,
  targetAccount,
  isDemoWorkspace,
}: {
  readiness: Phase7ReadinessWorkspaceData;
  targetAccount: ReadinessTargetAccount | null;
  isDemoWorkspace: boolean;
}) {
  const router = useRouter();
  const [batchLimit, setBatchLimit] = useState<string>("5");
  const [onlyUnsynced, setOnlyUnsynced] = useState<boolean>(true);
  const [runningBackfill, setRunningBackfill] = useState(false);
  const [backfillOutcome, setBackfillOutcome] =
    useState<InsightsSyncOutcome | null>(null);

  const [filterMode, setFilterMode] = useState<ReadinessFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return readiness.posts.filter((post) => {
      if (filterMode === "incomplete" && post.effective.isComplete) return false;
      if (
        filterMode === "ai_pending" &&
        !(post.stagedAiSuggestion && !post.effective.manuallyVerified)
      ) {
        return false;
      }
      if (
        filterMode === "verified" &&
        post.effective.effectiveSource !== "manual"
      ) {
        return false;
      }
      if (
        filterMode === "master_linked" &&
        post.effective.effectiveSource !== "master_synced"
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          post.caption ?? "",
          post.title ?? "",
          post.effective.pillar ?? "",
          post.effective.hookText ?? "",
          post.platformContentId,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [readiness.posts, filterMode, searchQuery]);

  async function handleRunBackfill() {
    if (!targetAccount) return;
    setRunningBackfill(true);
    setBackfillOutcome(null);
    try {
      const res = await runControlledInsightsBackfillAction({
        accountId: targetAccount.id,
        limit: Number(batchLimit) || 5,
        onlyUnsynced,
      });
      setBackfillOutcome(res);
      if (res.status === "success") {
        router.refresh();
      }
    } catch (err) {
      setBackfillOutcome({
        status: "error",
        message:
          err instanceof Error ? err.message : "Failed to run Insights backfill.",
      });
    } finally {
      setRunningBackfill(false);
    }
  }

  const { summary } = readiness;

  return (
    <div className="flex flex-col gap-6">
      {/* Insights Readiness & Controlled Backfill */}
      <Card>
        <CardHeader className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <CardTitle>Instagram Insights &amp; Data Readiness (Phase 7A)</CardTitle>
            <CardDescription>
              Honest post-by-post metric coverage before pattern discovery. Posts
              count as evaluated even when Meta marks format-specific metrics
              (such as Reels watch time or profile visits) unsupported.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Select value={batchLimit} onValueChange={(v) => v && setBatchLimit(v)}>
              <SelectTrigger className="w-32" size="sm" aria-label="Backfill batch size">
                <SelectValue>
                  {(v: string | null) => `Batch max ${v ?? "5"}`}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="3">Batch max 3</SelectItem>
                <SelectItem value="5">Batch max 5</SelectItem>
                <SelectItem value="10">Batch max 10</SelectItem>
              </SelectContent>
            </Select>

            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground border rounded-md px-2.5 py-1.5 bg-background cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnsynced}
                onChange={(e) => setOnlyUnsynced(e.target.checked)}
                className="accent-foreground"
              />
              <span>Unrefreshed first only</span>
            </label>

            <Button
              type="button"
              size="sm"
              disabled={
                !targetAccount ||
                isDemoWorkspace ||
                targetAccount.isDemo ||
                !targetAccount.canSyncInsights ||
                runningBackfill
              }
              onClick={() => void handleRunBackfill()}
            >
              {runningBackfill ? (
                <Loader2 className="animate-spin" />
              ) : (
                <RefreshCw />
              )}
              Run Controlled Backfill
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {isDemoWorkspace && (
            <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              Demo Dataset active: live Meta Insights backfill is disabled, while
              historical classification remains testable on Demo posts without
              touching Real account data.
            </div>
          )}

          {backfillOutcome && (
            <div
              role={backfillOutcome.status === "error" ? "alert" : "status"}
              className={
                backfillOutcome.status === "success"
                  ? "flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
                  : backfillOutcome.status === "cooldown_active" ||
                      backfillOutcome.status === "rate_limited" ||
                      backfillOutcome.status === "permission_missing"
                    ? "flex items-start gap-2 rounded-lg border border-amber-400/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                    : "flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/5 px-3 py-2 text-xs text-destructive"
              }
            >
              {backfillOutcome.status === "success" ? (
                <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              )}
              <span>
                {backfillOutcome.message ??
                  (backfillOutcome.status === "success"
                    ? `Backfill finished (${backfillOutcome.mediaProcessed ?? 0} processed, ${backfillOutcome.snapshotsCreated ?? 0} created, ${backfillOutcome.mediaFailed ?? 0} failed).`
                    : "Backfill status updated.")}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <ReadinessStatBox
              label="Total Synced Posts"
              value={String(summary.totalSyncedPosts)}
              hint={`${summary.evaluatedTotalCount} evaluated`}
            />
            <ReadinessStatBox
              label="Refreshed (Complete)"
              value={String(summary.evaluatedOkCount)}
              hint="All requested metrics ok"
            />
            <ReadinessStatBox
              label="Partial Metrics"
              value={String(summary.evaluatedPartialCount)}
              hint="Evaluated with unsupported/pending slots"
            />
            <ReadinessStatBox
              label="Not Yet Refreshed"
              value={String(summary.notYetRefreshedCount)}
              hint="Zero Insights snapshots"
            />
            <ReadinessStatBox
              label="Classification Coverage"
              value={`${summary.classificationCompleteCount}/${summary.totalSyncedPosts}`}
              hint={`${summary.classificationIncompleteCount} incomplete · ${summary.masterLinkedCount} Studio-linked`}
            />
            <ReadinessStatBox
              label="Unsupported Metric Slots"
              value={String(summary.unsupportedMetricSlotsCount)}
              hint={`Across ${summary.postsWithUnsupportedMetricsCount} evaluated post(s)`}
            />
            <ReadinessStatBox
              label="Pending (< 48h)"
              value={String(summary.pendingProcessingCount)}
              hint="Meta processing"
            />
            <ReadinessStatBox
              label="Retention Expired"
              value={String(summary.retentionExpiredCount)}
              hint="Meta retention window exceeded"
            />
            <ReadinessStatBox
              label="API / Permission Errors"
              value={String(summary.errorOrPermissionCount)}
              hint="Needs retry or scope"
            />
            <ReadinessStatBox
              label="AI Suggestions Pending"
              value={String(summary.aiPendingReviewCount)}
              hint={`${summary.manuallyVerifiedCount} verified manual`}
            />
          </div>
        </CardContent>
      </Card>

      {/* Historical Content Classification Explorer */}
      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle>Historical Content Classification</CardTitle>
              <CardDescription>
                Categorize standalone historical posts (Pillar, Editorial Format,
                Language, Hook Pattern, CTA) without creating stub Studio drafts.
                Linked Studio drafts retain higher priority.
              </CardDescription>
            </div>
            <Badge variant="outline" className="font-mono text-xs w-fit">
              {filteredPosts.length} of {readiness.posts.length} posts
            </Badge>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", `All (${summary.totalSyncedPosts})`],
                  ["incomplete", `Incomplete (${summary.classificationIncompleteCount})`],
                  ["ai_pending", `AI Review (${summary.aiPendingReviewCount})`],
                  ["verified", `Manual (${summary.manuallyVerifiedCount})`],
                  ["master_linked", `Studio-Linked (${summary.masterLinkedCount})`],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  type="button"
                  size="xs"
                  variant={filterMode === key ? "default" : "outline"}
                  onClick={() => setFilterMode(key)}
                >
                  {label}
                </Button>
              ))}
            </div>

            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search caption, pillar, or hook…"
              aria-label="Search historical posts"
              className="w-full sm:w-64 h-8 text-xs"
            />
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {filteredPosts.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No historical posts match this filter.
            </div>
          ) : (
            filteredPosts.map((post) => (
              <HistoricalPostClassificationCard
                key={post.id}
                post={post}
                availablePillars={summary.availablePillars}
                expanded={expandedPostId === post.id}
                onToggleExpand={() =>
                  setExpandedPostId((prev) => (prev === post.id ? null : post.id))
                }
                onSaved={() => router.refresh()}
              />
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ReadinessStatBox({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-lg border bg-muted/20 p-3 min-w-0">
      <div className="text-[11px] text-muted-foreground truncate">{label}</div>
      <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
        {value}
      </div>
      <div className="mt-0.5 text-[11px] text-muted-foreground leading-tight break-words">
        {hint}
      </div>
    </div>
  );
}

function HistoricalPostClassificationCard({
  post,
  availablePillars,
  expanded,
  onToggleExpand,
  onSaved,
}: {
  post: HistoricalPostReadinessRow;
  availablePillars: string[];
  expanded: boolean;
  onToggleExpand: () => void;
  onSaved: () => void;
}) {
  const initialSource = post.classification;
  const [pillar, setPillar] = useState(
    initialSource?.pillar ?? post.effective.pillar ?? ""
  );
  const [editorialFormat, setEditorialFormat] = useState<string>(
    initialSource?.editorialFormat ??
      post.effective.editorialFormat ??
      NONE_SENTINEL
  );
  const [language, setLanguage] = useState<string>(
    initialSource?.language ?? post.effective.language ?? NONE_SENTINEL
  );
  const [tone, setTone] = useState<string>(
    initialSource?.tone ?? post.effective.tone ?? NONE_SENTINEL
  );
  const [hookPattern, setHookPattern] = useState<string>(
    initialSource?.hookPattern ?? NONE_SENTINEL
  );
  const [hookText, setHookText] = useState(
    initialSource?.hookText ?? post.effective.hookText ?? ""
  );
  const [hookTextOrigin, setHookTextOrigin] = useState<HookTextOrigin>(
    (initialSource?.hookTextOrigin as HookTextOrigin | null) ?? "manual_verified"
  );
  const [ctaType, setCtaType] = useState<string>(
    initialSource?.ctaType ?? NONE_SENTINEL
  );
  const [ctaText, setCtaText] = useState(
    initialSource?.ctaText ?? post.effective.ctaText ?? ""
  );
  const [notes, setNotes] = useState(initialSource?.notes ?? "");
  const [overwriteManual, setOverwriteManual] = useState(false);

  const [stagedSuggestion, setStagedSuggestion] =
    useState<StagedClassificationSuggestion | null>(post.stagedAiSuggestion);
  const [suggesting, setSuggesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const snippet =
    post.caption?.trim() || post.title?.trim() || "No Instagram caption synced";

  async function handleSuggestAi() {
    setSuggesting(true);
    setFeedback(null);
    try {
      const res = await suggestContentClassificationAction({ contentId: post.id });
      if (!res.ok) {
        setFeedback({ kind: "error", text: res.error });
        return;
      }
      setStagedSuggestion(res.suggestion);
      setFeedback({
        kind: "ok",
        text: res.preservedExistingManual
          ? "Caption-derived AI suggestion staged for review (your verified manual metadata was preserved)."
          : "Caption-derived AI suggestion staged below — review carefully before accepting.",
      });
      onSaved();
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          err instanceof Error ? err.message : "Failed to generate AI suggestion.",
      });
    } finally {
      setSuggesting(false);
    }
  }

  function applySuggestionToForm(s: StagedClassificationSuggestion) {
    if (s.pillar) setPillar(s.pillar);
    setEditorialFormat(s.editorialFormat ?? NONE_SENTINEL);
    setLanguage(s.language ?? NONE_SENTINEL);
    setTone(s.tone);
    setHookPattern(s.hookPattern);
    if (s.hookText) {
      setHookText(s.hookText);
      setHookTextOrigin("caption_excerpt");
    }
    setCtaType(s.ctaType);
    if (s.ctaText) setCtaText(s.ctaText);
    setFeedback({
      kind: "ok",
      text: "AI suggestion copied into form fields for editing — verify any Needs Review fields before saving.",
    });
  }

  async function handleSave(mode: "manual_save" | "accept_ai") {
    setSaving(true);
    setFeedback(null);
    const s = stagedSuggestion;
    const payload =
      mode === "accept_ai" && s
        ? {
            contentId: post.id,
            accountId: post.accountId,
            pillar: s.pillar,
            editorialFormat: s.editorialFormat,
            language: s.language,
            tone: s.tone,
            hookPattern: s.hookPattern,
            hookText: s.hookText,
            hookTextOrigin: "caption_excerpt" as const,
            ctaType: s.ctaType,
            ctaText: s.ctaText,
            notes: notes.trim() || null,
            mode: "accept_ai" as const,
            overwriteManual,
          }
        : {
            contentId: post.id,
            accountId: post.accountId,
            pillar: pillar.trim() || null,
            editorialFormat:
              editorialFormat !== NONE_SENTINEL
                ? (editorialFormat as EditorialFormat)
                : null,
            language:
              language !== NONE_SENTINEL ? (language as StudioLanguage) : null,
            tone: tone !== NONE_SENTINEL ? (tone as StudioTone) : null,
            hookPattern:
              hookPattern !== NONE_SENTINEL
                ? (hookPattern as HookPattern)
                : null,
            hookText: hookText.trim() || null,
            hookTextOrigin: hookText.trim() ? hookTextOrigin : null,
            ctaType: ctaType !== NONE_SENTINEL ? (ctaType as CtaType) : null,
            ctaText: ctaText.trim() || null,
            notes: notes.trim() || null,
            mode: "manual_save" as const,
            overwriteManual: true,
          };

    try {
      const res = await saveContentClassificationAction(payload);
      if (!res.ok) {
        setFeedback({ kind: "error", text: res.error });
        return;
      }
      setStagedSuggestion(null);
      setFeedback({
        kind: "ok",
        text:
          mode === "accept_ai"
            ? "Accepted AI-inferred classification (caption-derived hook marked unverified)."
            : "Saved manually verified classification.",
      });
      onSaved();
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          err instanceof Error ? err.message : "Failed to save classification.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border bg-card p-3.5 flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge variant="outline">
              {formatContentFormatLabel(post.mediaProductType, post.contentType)}
            </Badge>
            <span className="font-mono text-muted-foreground">
              {formatIstShortDate(post.publishedAt)}
            </span>
            <SnapshotStatusBadge status={post.snapshotStatus} />
            {post.effective.effectiveSource === "master_synced" ? (
              <Badge variant="secondary">Studio-Linked Priority</Badge>
            ) : post.effective.effectiveSource === "manual" ? (
              <Badge
                variant="outline"
                className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                Verified Manual
              </Badge>
            ) : post.effective.effectiveSource === "ai_inferred" &&
              (post.classification?.pillar || post.classification?.hookPattern) ? (
              <Badge
                variant="outline"
                className="border-indigo-300 bg-indigo-50/70 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200"
              >
                AI Inferred
                {post.effective.aiConfidence !== null
                  ? ` (${Math.round(post.effective.aiConfidence * 100)}%)`
                  : ""}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground">
                Unclassified
              </Badge>
            )}
            {post.stagedAiSuggestion && !post.effective.manuallyVerified && (
              <Badge
                variant="outline"
                className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
              >
                AI Draft Ready for Review
              </Badge>
            )}
          </div>

          <p className="text-xs sm:text-sm font-medium text-foreground line-clamp-2 break-words">
            {snippet}
          </p>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <span>
              Pillar:{" "}
              <strong className="text-foreground">
                {post.effective.pillar ?? "Unassigned"}
              </strong>
            </span>
            <span>·</span>
            <span>
              Format:{" "}
              <strong className="text-foreground">
                {post.effective.editorialFormat
                  ? EDITORIAL_FORMAT_LABELS[
                      post.effective.editorialFormat as EditorialFormat
                    ] ?? post.effective.editorialFormat
                  : "Unassigned"}
              </strong>
            </span>
            <span>·</span>
            <span>
              Views:{" "}
              <strong className="font-mono text-foreground">
                {formatNullableInteger(post.views)}
              </strong>
            </span>
            <span>·</span>
            <span>
              Duration:{" "}
              <strong className="font-mono text-foreground">
                {post.durationSec !== null ? `${post.durationSec}s` : "Not in IG API"}
              </strong>
            </span>
            {post.unsupportedMetricKeys.length > 0 && (
              <>
                <span>·</span>
                <span>Unsupported: {post.unsupportedMetricKeys.join(", ")}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <Link href={`/analytics/${post.id}`}>
            <Button type="button" size="xs" variant="ghost">
              Metrics
            </Button>
          </Link>
          <Button
            type="button"
            size="xs"
            variant={expanded ? "secondary" : "outline"}
            onClick={onToggleExpand}
          >
            <Tag className="size-3" />
            {expanded ? "Hide" : "Classify / Review"}
            {expanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="border-t pt-3 flex flex-col gap-3">
          {post.masterContent && (
            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              Linked to Studio project{" "}
              <Link
                href={`/studio/${post.masterContent.id}`}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {post.masterContent.title}
              </Link>
              . Studio editorial metadata takes higher priority automatically;
              saving tags here fills missing hook/CTA categories without altering
              your Studio draft.
            </div>
          )}

          <div className="rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              Instagram sync provides captions only (no video transcript). AI
              suggestions are caption-derived and never overwrite manually verified
              fields automatically.
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={suggesting || saving}
              onClick={() => void handleSuggestAi()}
              className="shrink-0 w-full sm:w-auto"
            >
              {suggesting ? <Loader2 className="animate-spin" /> : <Sparkles />}
              Suggest from Caption (AI)
            </Button>
          </div>

          {feedback && (
            <div
              role={feedback.kind === "error" ? "alert" : "status"}
              className={
                feedback.kind === "error"
                  ? "rounded-md border border-destructive/50 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                  : "rounded-md border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
              }
            >
              {feedback.text}
            </div>
          )}

          {stagedSuggestion && (
            <div className="rounded-lg border border-indigo-300/80 bg-indigo-50/40 dark:border-indigo-900 dark:bg-indigo-950/20 p-3 flex flex-col gap-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium text-foreground flex flex-wrap items-center gap-2">
                  <span>Staged AI Suggestion (Caption-Derived)</span>
                  <Badge variant="outline" className="font-mono">
                    {Math.round(stagedSuggestion.confidence * 100)}% confidence
                  </Badge>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    {formatIstTimestamp(stagedSuggestion.generatedAt)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => applySuggestionToForm(stagedSuggestion)}
                  >
                    Copy to Form to Edit
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={
                      saving ||
                      (Boolean(post.classification?.manuallyVerified) &&
                        !overwriteManual)
                    }
                    onClick={() => void handleSave("accept_ai")}
                  >
                    Accept AI Suggestion
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
                <div>
                  <span className="text-muted-foreground">Pillar: </span>
                  <strong className="text-foreground">
                    {stagedSuggestion.pillar ?? "Needs Review"}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Format: </span>
                  <strong className="text-foreground">
                    {stagedSuggestion.editorialFormat
                      ? EDITORIAL_FORMAT_LABELS[stagedSuggestion.editorialFormat]
                      : "Needs Review (unverified)"}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Language: </span>
                  <strong className="text-foreground">
                    {stagedSuggestion.language
                      ? STUDIO_LANGUAGE_LABELS[stagedSuggestion.language]
                      : "Needs Review (spoken audio)"}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Tone: </span>
                  <strong className="text-foreground">
                    {STUDIO_TONE_LABELS[stagedSuggestion.tone]}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Hook Pattern: </span>
                  <strong className="text-foreground">
                    {HOOK_PATTERN_LABELS[stagedSuggestion.hookPattern]}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">CTA Type: </span>
                  <strong className="text-foreground">
                    {CTA_TYPE_LABELS[stagedSuggestion.ctaType]}
                  </strong>
                </div>
              </div>

              {stagedSuggestion.hookText && (
                <div>
                  <span className="text-muted-foreground">Caption Hook Excerpt: </span>
                  <span className="italic">&ldquo;{stagedSuggestion.hookText}&rdquo;</span>
                </div>
              )}
              {stagedSuggestion.ctaText && (
                <div>
                  <span className="text-muted-foreground">Caption CTA: </span>
                  <span>&ldquo;{stagedSuggestion.ctaText}&rdquo;</span>
                </div>
              )}
              <div className="text-[11px] text-muted-foreground">
                Note: {stagedSuggestion.evidenceNote}
              </div>

              {post.classification?.manuallyVerified && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-amber-900 dark:text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overwriteManual}
                    onChange={(e) => setOverwriteManual(e.target.checked)}
                    className="accent-foreground"
                  />
                  <span>
                    Allow overwriting my existing manually verified metadata when
                    clicking Accept AI Suggestion
                  </span>
                </label>
              )}
            </div>
          )}

          {/* Editable Form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                Content Pillar
              </label>
              <Input
                value={pillar}
                onChange={(e) => setPillar(e.target.value)}
                placeholder="e.g. WhatsApp AI Agents"
                className="h-8 text-xs"
              />
              {availablePillars.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {availablePillars.slice(0, 4).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPillar(p)}
                      className="text-[10px] px-1.5 py-0.5 rounded border bg-muted/40 hover:bg-accent"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                Editorial Format
              </label>
              <Select
                value={editorialFormat}
                onValueChange={(v) => v && setEditorialFormat(v)}
              >
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      !v || v === NONE_SENTINEL
                        ? "Select format"
                        : EDITORIAL_FORMAT_LABELS[v as EditorialFormat] ?? v
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>Unassigned</SelectItem>
                  {EDITORIAL_FORMATS.map((fmt) => (
                    <SelectItem key={fmt} value={fmt}>
                      {EDITORIAL_FORMAT_LABELS[fmt]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">Language</label>
              <Select value={language} onValueChange={(v) => v && setLanguage(v)}>
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      !v || v === NONE_SENTINEL
                        ? "Select language"
                        : STUDIO_LANGUAGE_LABELS[v as StudioLanguage] ?? v
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>Unassigned</SelectItem>
                  {STUDIO_LANGUAGES.map((lang) => (
                    <SelectItem key={lang} value={lang}>
                      {STUDIO_LANGUAGE_LABELS[lang]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">Tone</label>
              <Select value={tone} onValueChange={(v) => v && setTone(v)}>
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      !v || v === NONE_SENTINEL
                        ? "Select tone"
                        : STUDIO_TONE_LABELS[v as StudioTone] ?? v
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>Unassigned</SelectItem>
                  {STUDIO_TONES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {STUDIO_TONE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                Hook Pattern
              </label>
              <Select
                value={hookPattern}
                onValueChange={(v) => v && setHookPattern(v)}
              >
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      !v || v === NONE_SENTINEL
                        ? "Select hook pattern"
                        : HOOK_PATTERN_LABELS[v as HookPattern] ?? v
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>Unassigned</SelectItem>
                  {HOOK_PATTERNS.map((hp) => (
                    <SelectItem key={hp} value={hp}>
                      {HOOK_PATTERN_LABELS[hp]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                Hook Text Source
              </label>
              <Select
                value={hookTextOrigin}
                onValueChange={(v) => v && setHookTextOrigin(v as HookTextOrigin)}
              >
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      v && v in HOOK_TEXT_ORIGIN_LABELS
                        ? HOOK_TEXT_ORIGIN_LABELS[v as HookTextOrigin]
                        : "Select source"
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {HOOK_TEXT_ORIGINS.filter((o) => o !== "master_synced").map(
                    (orig) => (
                      <SelectItem key={orig} value={orig}>
                        {HOOK_TEXT_ORIGIN_LABELS[orig]}
                      </SelectItem>
                    )
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">CTA Type</label>
              <Select value={ctaType} onValueChange={(v) => v && setCtaType(v)}>
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      !v || v === NONE_SENTINEL
                        ? "Select CTA type"
                        : CTA_TYPE_LABELS[v as CtaType] ?? v
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>Unassigned</SelectItem>
                  {CTA_TYPES.map((ct) => (
                    <SelectItem key={ct} value={ct}>
                      {CTA_TYPE_LABELS[ct]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">CTA Text</label>
              <Input
                value={ctaText}
                onChange={(e) => setCtaText(e.target.value)}
                placeholder='e.g. Comment "AGENT"'
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                Hook Text ({HOOK_TEXT_ORIGIN_LABELS[hookTextOrigin]})
              </label>
              <Textarea
                value={hookText}
                onChange={(e) => setHookText(e.target.value)}
                rows={2}
                placeholder="Enter spoken opening hook (mark Manually verified) or caption excerpt…"
                className="text-xs"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                Editorial Notes (Optional)
              </label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Optional observation about visual angle, delivery, or context…"
                className="text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              disabled={saving || suggesting}
              onClick={() => void handleSave("manual_save")}
            >
              {saving ? <Loader2 className="animate-spin" /> : null}
              Save Classification
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
