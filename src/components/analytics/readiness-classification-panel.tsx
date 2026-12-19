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
import { Button, buttonVariants } from "@/components/ui/button";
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
  const [showSyncDetails, setShowSyncDetails] = useState(false);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return readiness.posts.filter((post) => {
      if (filterMode === "incomplete" && post.effective.isCoreComplete) return false;
      if (
        filterMode === "ai_pending" &&
        !(post.stagedAiSuggestion && !post.effective.manuallyVerified)
      ) {
        return false;
      }
      if (
        filterMode === "verified" &&
        !(
          post.effective.effectiveSource === "manual" ||
          (post.effective.effectiveSource === "ai_inferred" &&
            post.effective.manuallyVerified)
        )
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
          err instanceof Error
            ? err.message
            : "Failed to fetch missing post insights.",
      });
    } finally {
      setRunningBackfill(false);
    }
  }

  const { summary } = readiness;

  return (
    <div className="flex flex-col gap-6">
      {/* Post Insights Sync & Setup */}
      <Card>
        <CardHeader className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <CardTitle>Post Insights Sync &amp; Setup</CardTitle>
            <CardDescription>
              Fetch missing stats post-by-post before checking what&apos;s working.
              Posts still count even when Instagram doesn&apos;t return a specific
              metric like Reel watch time.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Select value={batchLimit} onValueChange={(v) => v && setBatchLimit(v)}>
              <SelectTrigger className="w-36" size="sm" aria-label="Posts per sync batch">
                <SelectValue>
                  {(v: string | null) => `Up to ${v ?? "5"} posts`}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="3">Up to 3 posts</SelectItem>
                <SelectItem value="5">Up to 5 posts</SelectItem>
                <SelectItem value="10">Up to 10 posts</SelectItem>
              </SelectContent>
            </Select>

            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground border rounded-md px-2.5 py-1.5 bg-background cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnsynced}
                onChange={(e) => setOnlyUnsynced(e.target.checked)}
                className="accent-foreground"
              />
              <span>New / unrefreshed posts first</span>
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
              Fetch Missing Post Insights
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {isDemoWorkspace && (
            <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              Demo Dataset active: live Instagram sync is paused here, while you can
              still organize demo posts without touching your real account data.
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
                    ? `Sync finished (${backfillOutcome.mediaProcessed ?? 0} checked, ${backfillOutcome.snapshotsCreated ?? 0} updated, ${backfillOutcome.mediaFailed ?? 0} failed).`
                    : "Sync status updated.")}
              </span>
            </div>
          )}

          {/* Clean 3-stat creator summary bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <ReadinessStatBox
              label="Posts Synced"
              value={`${summary.evaluatedTotalCount}/${summary.totalSyncedPosts}`}
              hint={`${summary.notYetRefreshedCount} not synced yet · ${summary.evaluatedOkCount} complete`}
            />
            <ReadinessStatBox
              label="Ready for Pattern Learning"
              value={`${summary.coreCompleteCount}/${summary.totalSyncedPosts}`}
              hint={`${summary.coreIncompleteCount} need topic, opening, or action`}
            />
            <ReadinessStatBox
              label="AI Suggestions to Review"
              value={String(summary.aiPendingReviewCount)}
              hint={`${summary.manuallyVerifiedCount} confirmed · ${summary.masterLinkedCount} from Studio`}
            />
          </div>

          {/* Collapsible 10-box diagnostic telemetry grid */}
          <div className="rounded-lg border bg-muted/10">
            <button
              type="button"
              aria-expanded={showSyncDetails}
              onClick={() => setShowSyncDetails((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <span>Sync &amp; metric details</span>
              {showSyncDetails ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </button>

            {showSyncDetails && (
              <div className="border-t p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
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
                  hint="No saved performance stats yet"
                />
                <ReadinessStatBox
                  label="Full 5-Field Coverage"
                  value={`${summary.classificationCompleteCount}/${summary.totalSyncedPosts}`}
                  hint={`${summary.classificationIncompleteCount} missing optional fields · ${summary.masterLinkedCount} Studio-linked`}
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
                  hint={`${summary.manuallyVerifiedCount} confirmed manually`}
                />
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Organize Past Posts */}
      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle>Organize Past Posts</CardTitle>
              <CardDescription>
                Tag past posts so analytics can spot what works. You only need{" "}
                <strong className="font-medium text-foreground">Main Topic</strong>,{" "}
                <strong className="font-medium text-foreground">Opening Style</strong>, and{" "}
                <strong className="font-medium text-foreground">Viewer Action</strong> —{" "}
                Video Style and Spoken Language are optional when not verified. Linked
                Studio drafts always take priority.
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
                  [
                    "incomplete",
                    `Needs Topic / Opening / Action (${summary.coreIncompleteCount})`,
                  ],
                  ["ai_pending", `AI Review (${summary.aiPendingReviewCount})`],
                  ["verified", `Verified (${summary.manuallyVerifiedCount})`],
                  ["master_linked", `Studio Draft (${summary.masterLinkedCount})`],
                  ["all", `All (${summary.totalSyncedPosts})`],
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
              placeholder="Search caption, topic, or opening line…"
              aria-label="Search past posts"
              className="w-full sm:w-64 h-8 text-xs"
            />
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {filteredPosts.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No past posts match this filter.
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
  const [showMoreDetails, setShowMoreDetails] = useState(false);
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
          ? "Suggestion staged from your caption (your existing confirmed tags were kept)."
          : "Suggestion staged from your caption — review and confirm below.",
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
      text: "Suggestion copied into the form — review any unchecked fields before saving.",
    });
  }

  async function handleSave(mode: "manual_save" | "confirm_ai") {
    setSaving(true);
    setFeedback(null);
    const s = stagedSuggestion;
    const payload =
      mode === "confirm_ai" && s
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
            mode: "confirm_ai" as const,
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
      if (mode === "confirm_ai" && s) {
        setPillar(s.pillar ?? "");
        setEditorialFormat(s.editorialFormat ?? NONE_SENTINEL);
        setLanguage(s.language ?? NONE_SENTINEL);
        setTone(s.tone);
        setHookPattern(s.hookPattern);
        setHookText(s.hookText ?? "");
        setHookTextOrigin("caption_excerpt");
        setCtaType(s.ctaType);
        setCtaText(s.ctaText ?? "");
      }
      setOverwriteManual(false);
      setStagedSuggestion(null);
      setFeedback({
        kind: "ok",
        text:
          mode === "confirm_ai"
            ? "Confirmed suggestion — Main Topic, Opening Style, and Viewer Action are now verified."
            : "Saved your confirmed tags.",
      });
      onSaved();
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          err instanceof Error ? err.message : "Failed to save post tags.",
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
              <Badge variant="secondary">From Studio Draft</Badge>
            ) : post.effective.effectiveSource === "manual" ||
              post.effective.manuallyVerified ? (
              <Badge
                variant="outline"
                className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                Confirmed
              </Badge>
            ) : post.effective.effectiveSource === "ai_inferred" &&
              (post.classification?.pillar || post.classification?.hookPattern) ? (
              <Badge
                variant="outline"
                className="border-indigo-300 bg-indigo-50/70 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200"
              >
                AI Suggestion (Unconfirmed)
                {post.effective.aiConfidence !== null
                  ? ` (${Math.round(post.effective.aiConfidence * 100)}%)`
                  : ""}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground">
                Needs Organizing
              </Badge>
            )}
            {stagedSuggestion && !post.effective.manuallyVerified && (
              <Badge
                variant="outline"
                className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
              >
                AI Suggestion Ready
              </Badge>
            )}
          </div>

          <p className="text-xs sm:text-sm font-medium text-foreground line-clamp-2 break-words">
            {snippet}
          </p>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <span>
              Main Topic:{" "}
              <strong className="text-foreground">
                {post.effective.pillar ?? "Not set"}
              </strong>
            </span>
            <span>·</span>
            <span>
              Video Style:{" "}
              <strong className="text-foreground">
                {post.effective.editorialFormat
                  ? EDITORIAL_FORMAT_LABELS[
                      post.effective.editorialFormat as EditorialFormat
                    ] ?? post.effective.editorialFormat
                  : "Optional"}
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
              Length:{" "}
              <strong className="font-mono text-foreground">
                {post.durationSec !== null ? `${post.durationSec}s` : "Not shared by IG"}
              </strong>
            </span>
            {post.unsupportedMetricKeys.length > 0 && (
              <>
                <span>·</span>
                <span>
                  Not supported by IG:{" "}
                  {post.unsupportedMetricKeys
                    .map((k) =>
                      k
                        .replace(/([A-Z])/g, " $1")
                        .replace(/_/g, " ")
                        .trim()
                        .replace(/\b\w/g, (c) => c.toUpperCase())
                    )
                    .join(", ")}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <Link
            href={`/analytics/${post.id}`}
            className={buttonVariants({ size: "xs", variant: "ghost" })}
          >
            Post Stats
          </Link>
          {!expanded && !post.effective.manuallyVerified && stagedSuggestion && (
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={saving || suggesting}
              onClick={() => void handleSave("confirm_ai")}
            >
              {saving ? <Loader2 className="animate-spin" /> : null}
              Confirm Suggestion
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant={expanded ? "secondary" : "outline"}
            onClick={onToggleExpand}
          >
            <Tag className="size-3" />
            {expanded ? "Hide" : "Organize / Review"}
            {expanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
          </Button>
        </div>
      </div>

      {!expanded && !post.effective.manuallyVerified && stagedSuggestion && (
        <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/40 dark:border-indigo-900/70 dark:bg-indigo-950/20 px-2.5 py-1.5 text-[11px] flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span className="font-medium text-foreground shrink-0">
            AI Suggestion Preview:
          </span>
          <span className="text-muted-foreground">
            Main Topic:{" "}
            <strong className="text-foreground">
              {stagedSuggestion.pillar ?? "Needs Review"}
            </strong>
          </span>
          <span className="text-muted-foreground">·</span>
          <span className="text-muted-foreground">
            Opening Style:{" "}
            <strong className="text-foreground">
              {HOOK_PATTERN_LABELS[stagedSuggestion.hookPattern]}
            </strong>
          </span>
          <span className="text-muted-foreground">·</span>
          <span className="text-muted-foreground">
            Viewer Action:{" "}
            <strong className="text-foreground">
              {CTA_TYPE_LABELS[stagedSuggestion.ctaType]}
            </strong>
          </span>
          {stagedSuggestion.hookText && (
            <>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground min-w-0 max-w-full truncate">
                Opening Line (Caption excerpt):{" "}
                <span className="italic text-foreground">
                  &ldquo;
                  {stagedSuggestion.hookText.length > 64
                    ? `${stagedSuggestion.hookText.slice(0, 64).trimEnd()}…`
                    : stagedSuggestion.hookText}
                  &rdquo;
                </span>
              </span>
            </>
          )}
          {!stagedSuggestion.editorialFormat && !stagedSuggestion.language ? (
            <>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">
                Video Style &amp; Spoken Language left blank
              </span>
            </>
          ) : !stagedSuggestion.editorialFormat ? (
            <>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">Video Style left blank</span>
            </>
          ) : !stagedSuggestion.language ? (
            <>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">Spoken Language left blank</span>
            </>
          ) : null}
        </div>
      )}

      {!expanded && feedback && (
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

      {expanded && (
        <div className="border-t pt-3 flex flex-col gap-3">
          {post.masterContent && (
            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              Linked to Studio draft{" "}
              <Link
                href={`/studio/${post.masterContent.id}`}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {post.masterContent.title}
              </Link>
              . Studio draft details take priority automatically; saving tags here
              adds opening &amp; action details without changing your Studio draft.
            </div>
          )}

          <div className="rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              Instagram sync provides your caption only (no spoken audio). AI
              suggestions read the caption and never overwrite anything you have
              confirmed.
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
                  <span>AI Suggestion (From Caption)</span>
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
                    onClick={() => void handleSave("confirm_ai")}
                  >
                    Confirm Suggestion
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
                <div>
                  <span className="text-muted-foreground">Main Topic: </span>
                  <strong className="text-foreground">
                    {stagedSuggestion.pillar ?? "Needs Review"}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Video Style: </span>
                  <strong className="text-foreground">
                    {stagedSuggestion.editorialFormat
                      ? EDITORIAL_FORMAT_LABELS[stagedSuggestion.editorialFormat]
                      : "Not checked yet"}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Spoken Language: </span>
                  <strong className="text-foreground">
                    {stagedSuggestion.language
                      ? STUDIO_LANGUAGE_LABELS[stagedSuggestion.language]
                      : "Not checked yet"}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Tone: </span>
                  <strong className="text-foreground">
                    {STUDIO_TONE_LABELS[stagedSuggestion.tone]}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Opening Style: </span>
                  <strong className="text-foreground">
                    {HOOK_PATTERN_LABELS[stagedSuggestion.hookPattern]}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Viewer Action: </span>
                  <strong className="text-foreground">
                    {CTA_TYPE_LABELS[stagedSuggestion.ctaType]}
                  </strong>
                </div>
              </div>

              {stagedSuggestion.hookText && (
                <div>
                  <span className="text-muted-foreground">Opening Line (from caption): </span>
                  <span className="italic">&ldquo;{stagedSuggestion.hookText}&rdquo;</span>
                </div>
              )}
              {stagedSuggestion.ctaText && (
                <div>
                  <span className="text-muted-foreground">Action Prompt: </span>
                  <span>&ldquo;{stagedSuggestion.ctaText}&rdquo;</span>
                </div>
              )}
              <div className="text-[11px] text-muted-foreground">
                Evidence Note: {stagedSuggestion.evidenceNote}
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
                    Replace my existing confirmed tags when clicking Confirm Suggestion
                  </span>
                </label>
              )}
            </div>
          )}

          {/* Tier 1: Primary fields (always visible) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                Main Topic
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
                Opening Style
              </label>
              <Select
                value={hookPattern}
                onValueChange={(v) => v && setHookPattern(v)}
              >
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      !v || v === NONE_SENTINEL
                        ? "Select opening style"
                        : HOOK_PATTERN_LABELS[v as HookPattern] ?? v
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>Not set</SelectItem>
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
                Viewer Action
              </label>
              <Select value={ctaType} onValueChange={(v) => v && setCtaType(v)}>
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      !v || v === NONE_SENTINEL
                        ? "Select viewer action"
                        : CTA_TYPE_LABELS[v as CtaType] ?? v
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>Not set</SelectItem>
                  {CTA_TYPES.map((ct) => (
                    <SelectItem key={ct} value={ct}>
                      {CTA_TYPE_LABELS[ct]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                Video Style (optional — leave blank if unsure)
              </label>
              <Select
                value={editorialFormat}
                onValueChange={(v) => v && setEditorialFormat(v)}
              >
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      !v || v === NONE_SENTINEL
                        ? "Not checked / Optional"
                        : EDITORIAL_FORMAT_LABELS[v as EditorialFormat] ?? v
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>
                    Not checked / Optional
                  </SelectItem>
                  {EDITORIAL_FORMATS.map((fmt) => (
                    <SelectItem key={fmt} value={fmt}>
                      {EDITORIAL_FORMAT_LABELS[fmt]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                Spoken Language (optional — leave blank if unsure)
              </label>
              <Select value={language} onValueChange={(v) => v && setLanguage(v)}>
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue>
                    {(v: string | null) =>
                      !v || v === NONE_SENTINEL
                        ? "Not checked / Optional"
                        : STUDIO_LANGUAGE_LABELS[v as StudioLanguage] ?? v
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>
                    Not checked / Optional
                  </SelectItem>
                  {STUDIO_LANGUAGES.map((lang) => (
                    <SelectItem key={lang} value={lang}>
                      {STUDIO_LANGUAGE_LABELS[lang]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Tier 2: Expandable More details (optional) — collapsed by default */}
          <div className="rounded-lg border bg-muted/10">
            <button
              type="button"
              aria-expanded={showMoreDetails}
              onClick={() => setShowMoreDetails((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <span>More details (optional)</span>
              {showMoreDetails ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </button>

            {showMoreDetails && (
              <div className="border-t p-3 flex flex-col gap-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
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
                        <SelectItem value={NONE_SENTINEL}>Not set</SelectItem>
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
                      Opening Source
                    </label>
                    <Select
                      value={hookTextOrigin}
                      onValueChange={(v) => setHookTextOrigin(v as HookTextOrigin)}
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
                    <label className="font-medium text-muted-foreground">
                      Action Prompt
                    </label>
                    <Input
                      value={ctaText}
                      onChange={(e) => setCtaText(e.target.value)}
                      placeholder='e.g. Comment "AGENT"'
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="font-medium text-muted-foreground">
                      Opening Line ({HOOK_TEXT_ORIGIN_LABELS[hookTextOrigin]})
                    </label>
                    <Textarea
                      value={hookText}
                      onChange={(e) => setHookText(e.target.value)}
                      rows={2}
                      placeholder="Enter spoken opening hook or caption excerpt…"
                      className="text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="font-medium text-muted-foreground">
                      Notes
                    </label>
                    <Textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={2}
                      placeholder="Optional note about camera angle, pacing, or context…"
                      className="text-xs"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              disabled={saving || suggesting}
              onClick={() => void handleSave("manual_save")}
            >
              {saving ? <Loader2 className="animate-spin" /> : null}
              Save Tags
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
