"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { BeatSheetPreview } from "@/components/studio/beat-sheet-preview";
import { PinnedEvidencePanel } from "@/components/studio/pinned-evidence-panel";
import {
  PublishingAssetsPanel,
  parseCsvTags,
  type DraftPublishingAssetsState,
} from "@/components/studio/publishing-assets-panel";
import { ReviewAndSaveBar } from "@/components/studio/review-and-save-bar";
import { ScriptSectionCard } from "@/components/studio/script-section-card";
import { StudioErrorBanner } from "@/components/studio/studio-status-badges";
import type { PlanSlotSuccessPayload } from "@/components/calendar/plan-slot-dialog";
import { unscheduleMasterContentAction } from "@/app/studio/calendar/actions";
import {
  generateFullScriptAction,
  regenerateCaptionAction,
  regenerateSectionAction,
  saveStudioDraftAction,
  setStudioReviewAction,
} from "@/app/studio/actions";
import {
  PLANNER_CONTENT_FORMATS,
  PLANNER_FORMAT_LABELS,
  SCRIPT_SECTION_KEYS,
  SCRIPT_SECTION_LABELS,
  STUDIO_DURATION_PRESETS,
  STUDIO_DURATION_PRESET_CONFIG,
  STUDIO_DURATION_PRESET_LABELS,
  STUDIO_FORMATS,
  STUDIO_FORMAT_LABELS,
  STUDIO_LANGUAGES,
  STUDIO_LANGUAGE_LABELS,
  STUDIO_TONES,
  STUDIO_TONE_LABELS,
  type PlannerContentFormat,
  type ScriptSectionKey,
  type StudioDurationPreset,
  type StudioFormat,
  type StudioLanguage,
  type StudioTone,
} from "@/lib/studio/constants";
import { formatZonedDateTime } from "@/lib/calendar/timezone";
import {
  evaluateRecommendationOutcome,
  type OutcomeMetricVerdict,
} from "@/lib/intelligence/recommendation-outcome";
import type { LinkedMasterPostSummary } from "@/lib/analytics/queries";
import type { StudioAccountLearningContext } from "@/lib/studio/account-learning-context";
import type { PublishingAssets, StudioBrief, StudioContentItem, StudioErrorCode } from "@/lib/studio/schema";

interface DraftSectionForm {
  text: string;
  deliveryNotes: string;
}

interface DraftFormState {
  title: string;
  topic: string;
  contentPillar: string;
  seriesOrCampaign: string;
  plannerFormat: PlannerContentFormat;
  audience: string;
  objective: string;
  language: StudioLanguage;
  tone: StudioTone;
  durationPreset: StudioDurationPreset;
  format: StudioFormat;
  includeAccountLearning: boolean;
  sections: Record<ScriptSectionKey, DraftSectionForm>;
  assets: DraftPublishingAssetsState | null;
}

function getOutcomeBadgeClass(verdict: OutcomeMetricVerdict): string {
  switch (verdict) {
    case "improved":
      return "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200";
    case "declined":
      return "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200";
    case "similar":
      return "border-border bg-muted/50 text-foreground";
    case "inconclusive":
      return "border-dashed border-border text-muted-foreground";
  }
}

function toDraftAssets(assets: PublishingAssets | null): DraftPublishingAssetsState | null {
  if (!assets) return null;
  return {
    caption: assets.caption,
    alternativeCaption: assets.alternativeCaption,
    primaryCta: assets.primaryCta,
    keywordsCsv: assets.keywords.join(", "),
    hashtagsCsv: assets.hashtags.join(", "),
    pinnedComment: assets.pinnedComment,
  };
}

function buildFormStateFromItem(item: StudioContentItem): DraftFormState {
  const sections = {} as Record<ScriptSectionKey, DraftSectionForm>;
  for (const key of SCRIPT_SECTION_KEYS) {
    const found = item.scriptPackage?.sections.find((s) => s.key === key);
    sections[key] = {
      text: found?.text ?? "",
      deliveryNotes: found?.deliveryNotes ?? "",
    };
  }

  return {
    title: item.title,
    topic: item.topic ?? "",
    contentPillar: item.contentPillar ?? "",
    seriesOrCampaign: item.seriesOrCampaign ?? "",
    plannerFormat: item.format,
    audience: item.brief.audience,
    objective: item.brief.objective,
    language: item.brief.language,
    tone: item.brief.tone,
    durationPreset: item.brief.durationPreset,
    format: item.brief.format,
    includeAccountLearning: item.brief.includeAccountLearning ?? false,
    sections,
    assets: toDraftAssets(item.publishingAssets),
  };
}

export function StudioEditorWorkspace({
  initialItem,
  accountUsername,
  linkedPosts = [],
  accountLearning = null,
}: {
  initialItem: StudioContentItem;
  accountUsername: string | null;
  linkedPosts?: LinkedMasterPostSummary[];
  accountLearning?: StudioAccountLearningContext | null;
}) {
  const router = useRouter();
  const [savedItem, setSavedItem] = useState<StudioContentItem>(initialItem);
  const [draft, setDraft] = useState<DraftFormState>(() => buildFormStateFromItem(initialItem));
  const [activeRightTab, setActiveRightTab] = useState<string>(
    initialItem.publishingAssets ? "assets" : "evidence"
  );
  const [showBriefSettings, setShowBriefSettings] = useState(!initialItem.scriptPackage);
  const [showLearningPreview, setShowLearningPreview] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmFullRegen, setConfirmFullRegen] = useState(false);
  const [errorState, setErrorState] = useState<{
    message: string;
    code?: StudioErrorCode;
  } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const isMetaOrBriefDirty = useMemo(() => {
    return (
      draft.title !== savedItem.title ||
      draft.topic !== (savedItem.topic ?? "") ||
      draft.contentPillar !== (savedItem.contentPillar ?? "") ||
      draft.seriesOrCampaign !== (savedItem.seriesOrCampaign ?? "") ||
      draft.plannerFormat !== savedItem.format ||
      draft.audience !== savedItem.brief.audience ||
      draft.objective !== savedItem.brief.objective ||
      draft.language !== savedItem.brief.language ||
      draft.tone !== savedItem.brief.tone ||
      draft.durationPreset !== savedItem.brief.durationPreset ||
      draft.format !== savedItem.brief.format ||
      draft.includeAccountLearning !== Boolean(savedItem.brief.includeAccountLearning)
    );
  }, [draft, savedItem]);

  const dirtySectionKeys = useMemo(() => {
    if (!savedItem.scriptPackage) return [];
    const dirty: ScriptSectionKey[] = [];
    for (const section of savedItem.scriptPackage.sections) {
      const current = draft.sections[section.key];
      if (
        current.text !== section.text ||
        current.deliveryNotes !== (section.deliveryNotes ?? "")
      ) {
        dirty.push(section.key);
      }
    }
    return dirty;
  }, [draft.sections, savedItem.scriptPackage]);

  const isAssetsDirty = useMemo(() => {
    if (!savedItem.publishingAssets || !draft.assets) return false;
    const saved = savedItem.publishingAssets;
    return (
      draft.assets.caption !== saved.caption ||
      draft.assets.alternativeCaption !== saved.alternativeCaption ||
      draft.assets.primaryCta !== saved.primaryCta ||
      draft.assets.keywordsCsv !== saved.keywords.join(", ") ||
      draft.assets.hashtagsCsv !== saved.hashtags.join(", ") ||
      draft.assets.pinnedComment !== saved.pinnedComment
    );
  }, [draft.assets, savedItem.publishingAssets]);

  const hasUnsavedScriptOrBriefChanges = isMetaOrBriefDirty || dirtySectionKeys.length > 0;
  const isDirty = hasUnsavedScriptOrBriefChanges || isAssetsDirty;
  const isBusy = busyAction !== null;
  const isReadOnlyLocked =
    savedItem.status === "rejected" || savedItem.status === "published";

  const hasAnyEditedSection = useMemo(() => {
    if (!savedItem.scriptPackage) return false;
    return savedItem.scriptPackage.sections.some((s) => s.source === "edited");
  }, [savedItem.scriptPackage]);

  function buildBriefFromDraft(): StudioBrief {
    return {
      audience: draft.audience.trim() || savedItem.brief.audience,
      objective: draft.objective.trim() || savedItem.brief.objective,
      language: draft.language,
      tone: draft.tone,
      durationPreset: draft.durationPreset,
      targetDurationSec: STUDIO_DURATION_PRESET_CONFIG[draft.durationPreset].targetSec,
      format: draft.format,
      includeAccountLearning: draft.includeAccountLearning,
    };
  }

  function validateDraftForSave(): string | null {
    if (!draft.title.trim()) {
      return "Title cannot be empty.";
    }
    if (!draft.audience.trim()) {
      return "Intended audience cannot be empty.";
    }
    if (!draft.objective.trim()) {
      return "Main objective cannot be empty.";
    }
    if (savedItem.scriptPackage) {
      for (const key of SCRIPT_SECTION_KEYS) {
        if (!draft.sections[key].text.trim()) {
          return `${SCRIPT_SECTION_LABELS[key]} script text cannot be empty.`;
        }
      }
    }
    if (draft.assets && isAssetsDirty) {
      if (!draft.assets.caption.trim()) return "Instagram Caption cannot be empty.";
      if (!draft.assets.alternativeCaption.trim()) return "Alternative Caption cannot be empty.";
      if (!draft.assets.primaryCta.trim()) return "Primary CTA cannot be empty.";
      if (!draft.assets.pinnedComment.trim()) return "Pinned Comment cannot be empty.";
      const kws = parseCsvTags(draft.assets.keywordsCsv);
      const tags = parseCsvTags(draft.assets.hashtagsCsv);
      if (kws.length === 0 || kws.length > 15) return "Provide between 1 and 15 keywords.";
      if (tags.length === 0 || tags.length > 15) return "Provide between 1 and 15 hashtags.";
    }
    return null;
  }

  async function persistDraftChanges(currentSaved: StudioContentItem): Promise<StudioContentItem | null> {
    const validationError = validateDraftForSave();
    if (validationError) {
      setErrorState({ message: validationError, code: "validation_error" });
      return null;
    }

    const patch: Parameters<typeof saveStudioDraftAction>[0]["patch"] = {
      title: draft.title.trim(),
      topic: draft.topic.trim() || null,
      contentPillar: draft.contentPillar.trim() || null,
      seriesOrCampaign: draft.seriesOrCampaign.trim() || null,
      format: draft.plannerFormat,
      brief: buildBriefFromDraft(),
    };

    if (currentSaved.scriptPackage && dirtySectionKeys.length > 0) {
      patch.sections = dirtySectionKeys.map((key) => ({
        key,
        text: draft.sections[key].text.trim(),
        deliveryNotes: draft.sections[key].deliveryNotes.trim() || null,
      }));
    }

    if (draft.assets && isAssetsDirty) {
      patch.publishingAssets = {
        caption: draft.assets.caption.trim(),
        alternativeCaption: draft.assets.alternativeCaption.trim(),
        primaryCta: draft.assets.primaryCta.trim(),
        keywords: parseCsvTags(draft.assets.keywordsCsv),
        hashtags: parseCsvTags(draft.assets.hashtagsCsv),
        pinnedComment: draft.assets.pinnedComment.trim(),
      };
    }

    const res = await saveStudioDraftAction({
      masterContentId: currentSaved.id,
      expectedUpdatedAt: currentSaved.updatedAt,
      patch,
    });

    if (!res.ok) {
      setErrorState({ message: res.error, code: res.code });
      return null;
    }

    setSavedItem(res.item);
    return res.item;
  }

  async function handleSaveDraft() {
    setErrorState(null);
    setStatusNotice(null);
    setBusyAction("save");
    try {
      const updated = await persistDraftChanges(savedItem);
      if (updated) {
        setDraft(buildFormStateFromItem(updated));
        setStatusNotice("Draft saved.");
      }
    } finally {
      setBusyAction(null);
    }
  }

  function handleRestoreLastSaved() {
    setDraft(buildFormStateFromItem(savedItem));
    setConfirmFullRegen(false);
    setErrorState(null);
    setStatusNotice("Restored last saved version.");
  }

  async function executeFullGeneration() {
    setConfirmFullRegen(false);
    setErrorState(null);
    setStatusNotice(null);
    setBusyAction("full_gen");

    try {
      let latestItem = savedItem;
      if (isMetaOrBriefDirty) {
        if (!draft.title.trim()) {
          setErrorState({ message: "Title cannot be empty.", code: "validation_error" });
          return;
        }
        const savedMeta = await saveStudioDraftAction({
          masterContentId: savedItem.id,
          expectedUpdatedAt: savedItem.updatedAt,
          patch: {
            title: draft.title.trim(),
            topic: draft.topic.trim() || null,
            contentPillar: draft.contentPillar.trim() || null,
            seriesOrCampaign: draft.seriesOrCampaign.trim() || null,
            format: draft.plannerFormat,
            brief: buildBriefFromDraft(),
          },
        });
        if (!savedMeta.ok) {
          setErrorState({ message: savedMeta.error, code: savedMeta.code });
          return;
        }
        latestItem = savedMeta.item;
        setSavedItem(latestItem);
      }

      const res = await generateFullScriptAction({
        masterContentId: latestItem.id,
        briefOverride: buildBriefFromDraft(),
        includeAccountLearning: draft.includeAccountLearning,
      });

      if (!res.ok) {
        setErrorState({ message: res.error, code: res.code });
        return;
      }

      setSavedItem(res.item);
      setDraft(buildFormStateFromItem(res.item));
      setActiveRightTab("assets");
      setShowBriefSettings(false);
      setStatusNotice("Full Reel script and publishing assets generated.");
    } finally {
      setBusyAction(null);
    }
  }

  function handleFullGenerationClick() {
    const hasEditedPublishingAssets = savedItem.publishingAssets?.source === "edited";
    if (
      savedItem.scriptPackage &&
      (hasAnyEditedSection || hasEditedPublishingAssets || isDirty)
    ) {
      setConfirmFullRegen(true);
      return;
    }
    void executeFullGeneration();
  }

  async function handleRegenerateSection(
    sectionKey: ScriptSectionKey,
    instruction: string | undefined,
    opts: { saveFirst: boolean }
  ) {
    setErrorState(null);
    setStatusNotice(null);
    setBusyAction(`section:${sectionKey}`);

    try {
      let latestItem = savedItem;
      if (opts.saveFirst && isDirty) {
        const saved = await persistDraftChanges(savedItem);
        if (!saved) return;
        latestItem = saved;
      }

      const res = await regenerateSectionAction({
        masterContentId: latestItem.id,
        sectionKey,
        instruction,
        includeAccountLearning: draft.includeAccountLearning,
      });

      if (!res.ok) {
        setErrorState({ message: res.error, code: res.code });
        return;
      }

      setSavedItem(res.item);
      setDraft(buildFormStateFromItem(res.item));
      setStatusNotice(`Regenerated ${SCRIPT_SECTION_LABELS[sectionKey]} section.`);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRegenerateCaption(opts: { saveFirst: boolean }) {
    setErrorState(null);
    setStatusNotice(null);
    setBusyAction("caption");

    try {
      let latestItem = savedItem;
      if (opts.saveFirst && isDirty) {
        const saved = await persistDraftChanges(savedItem);
        if (!saved) return;
        latestItem = saved;
      }

      const res = await regenerateCaptionAction({
        masterContentId: latestItem.id,
        includeAccountLearning: draft.includeAccountLearning,
      });

      if (!res.ok) {
        setErrorState({ message: res.error, code: res.code });
        return;
      }

      setSavedItem(res.item);
      setDraft((prev) => {
        const nextAssets = toDraftAssets(res.item.publishingAssets);
        if (!nextAssets) return { ...prev, assets: null };
        return {
          ...prev,
          assets: prev.assets
            ? {
                ...prev.assets,
                caption: nextAssets.caption,
                alternativeCaption: nextAssets.alternativeCaption,
              }
            : nextAssets,
        };
      });
      setStatusNotice("Regenerated caption (CTA, keywords, hashtags & pinned comment preserved).");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSetReview(decision: "approve" | "request_changes") {
    setErrorState(null);
    setStatusNotice(null);
    setBusyAction(decision);
    try {
      const res = await setStudioReviewAction({
        masterContentId: savedItem.id,
        decision,
      });
      if (!res.ok) {
        setErrorState({ message: res.error, code: res.code });
        return;
      }
      setSavedItem(res.item);
      setDraft(buildFormStateFromItem(res.item));
      setStatusNotice(
        decision === "approve"
          ? res.item.status === "scheduled"
            ? "Script approved — status set to Scheduled for your planned IST slot."
            : "Script approved for manual production."
          : "Marked as changes requested."
      );
      router.refresh();
    } finally {
      setBusyAction(null);
    }
  }

  function handlePlanSuccess(result: PlanSlotSuccessPayload) {
    setErrorState(null);
    setSavedItem(result.item);
    setDraft(buildFormStateFromItem(result.item));
    const conflictNote =
      result.conflicts.length > 0
        ? ` (${result.conflicts.length} same-day/near-time overlap noted on the calendar)`
        : "";
    setStatusNotice(
      result.transition === "scheduled"
        ? `Planned slot saved — status is Scheduled.${conflictNote}`
        : result.transition === "rescheduled"
          ? `Planned slot updated.${conflictNote}`
          : `Tentative calendar slot saved.${conflictNote}`
    );
    router.refresh();
  }

  async function handleUnschedule() {
    setErrorState(null);
    setStatusNotice(null);
    setBusyAction("unschedule");
    try {
      const res = await unscheduleMasterContentAction({
        masterContentId: savedItem.id,
        expectedUpdatedAt: savedItem.updatedAt,
      });
      if (!res.ok) {
        setErrorState({
          message: res.error,
          code: res.code === "conflict" ? "conflict" : "validation_error",
        });
        return;
      }
      setSavedItem(res.item);
      setDraft(buildFormStateFromItem(res.item));
      setStatusNotice("Cleared planned calendar slot without deleting draft.");
      router.refresh();
    } finally {
      setBusyAction(null);
    }
  }

  const renderAccountLearningControl = (inputId: string) => (
    <div className="rounded-lg border bg-muted/25 p-3 flex flex-col gap-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <label
          htmlFor={inputId}
          className="flex items-start gap-2.5 cursor-pointer min-w-0 flex-1"
        >
          <input
            id={inputId}
            type="checkbox"
            checked={draft.includeAccountLearning}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                includeAccountLearning: e.target.checked,
              }))
            }
            disabled={isBusy || isReadOnlyLocked}
            className="mt-0.5 size-4 shrink-0 rounded border-input accent-foreground"
          />
          <span className="flex flex-col gap-0.5 min-w-0">
            <span className="text-xs font-medium text-foreground">
              Include what&apos;s worked on this account
            </span>
            <span className="text-[11px] text-muted-foreground leading-relaxed">
              You decide — when enabled, AI uses only your verified topics, opening styles, viewer actions, and matching audience questions.
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {accountLearning && (
            <Badge variant="outline" className="text-[10px] font-mono">
              {accountLearning.verifiedPostCount} verified post
              {accountLearning.verifiedPostCount === 1 ? "" : "s"}
            </Badge>
          )}
          {accountLearning && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-expanded={showLearningPreview}
              onClick={() => setShowLearningPreview((prev) => !prev)}
            >
              {showLearningPreview ? (
                <>
                  <ChevronUp className="size-3.5" />
                  Hide preview
                </>
              ) : (
                <>
                  <ChevronDown className="size-3.5" />
                  Preview
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {savedItem.generationMeta?.usedAccountLearning !== undefined && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge
            variant={savedItem.generationMeta.usedAccountLearning ? "secondary" : "outline"}
            className="text-[10px]"
          >
            {savedItem.generationMeta.usedAccountLearning
              ? "Last run used account learnings"
              : "Last run did not use account learnings"}
          </Badge>
        </div>
      )}

      {accountLearning && showLearningPreview && (
        <div className="border-t pt-2.5 flex flex-col gap-2 text-[11px]">
          {accountLearning.summaryLines.length > 0 && (
            <ul className="flex flex-col gap-1 list-disc pl-4 text-foreground/90">
              {accountLearning.summaryLines.map((line) => (
                <li key={line} className="leading-relaxed">
                  {line}
                </li>
              ))}
            </ul>
          )}

          {accountLearning.topVerifiedTopics.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground">Verified Topics</span>
              <div className="flex flex-wrap gap-1">
                {accountLearning.topVerifiedTopics.map((t) => (
                  <Badge
                    key={t.label}
                    variant="secondary"
                    className="h-auto py-0.5 px-2 text-[10px] font-normal whitespace-normal text-left"
                  >
                    {t.label} · {t.reelCount} posts
                    {t.totalEnquiries > 0
                      ? ` · ${t.totalEnquiries} ${t.totalEnquiries === 1 ? "enquiry" : "enquiries"}`
                      : ""}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {accountLearning.topOpeningStyles.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground">Opening Styles</span>
              <div className="flex flex-wrap gap-1">
                {accountLearning.topOpeningStyles.map((s) => (
                  <Badge
                    key={s.label}
                    variant="outline"
                    className="h-auto py-0.5 px-2 text-[10px] font-normal whitespace-normal text-left"
                  >
                    {s.label} · {s.reelCount} posts
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {accountLearning.topViewerActions.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground">Viewer Actions</span>
              <div className="flex flex-wrap gap-1">
                {accountLearning.topViewerActions.map((a) => (
                  <Badge
                    key={a.label}
                    variant="outline"
                    className="h-auto py-0.5 px-2 text-[10px] font-normal whitespace-normal text-left"
                  >
                    {a.label} · {a.reelCount} posts
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {accountLearning.relevantDemands.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground">
                {accountLearning.relevantDemands.some((d) => d.isTopicMatch)
                  ? "Matching Audience Questions"
                  : "Recurring Audience Questions"}
              </span>
              <div className="flex flex-wrap gap-1">
                {accountLearning.relevantDemands.map((d) => (
                  <Badge
                    key={d.label}
                    variant="outline"
                    className="h-auto py-0.5 px-2 text-[10px] font-normal whitespace-normal text-left"
                  >
                    {d.label} ({d.supportingCommentCount} comments)
                  </Badge>
                ))}
              </div>
            </div>
          )}

          <p className="text-muted-foreground leading-relaxed">
            {accountLearning.limitationsNote}
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-6 max-w-6xl">
      <ReviewAndSaveBar
        savedItem={savedItem}
        accountUsername={accountUsername}
        isDirty={isDirty}
        busyAction={busyAction}
        onSaveDraft={handleSaveDraft}
        onRestoreLastSaved={handleRestoreLastSaved}
        onSetReview={handleSetReview}
        onPlanSuccess={handlePlanSuccess}
        onUnschedule={handleUnschedule}
      />

      {isReadOnlyLocked && (
        <div
          role="note"
          className="rounded-lg border bg-muted/60 px-3.5 py-2.5 text-xs text-muted-foreground"
        >
          {savedItem.status === "rejected"
            ? "This item is Archived (rejected). Restore it from Content Studio or Content Calendar before editing or regenerating."
            : "Published content items are read-only inside Content Studio."}
        </div>
      )}

      {errorState && (
        <StudioErrorBanner
          error={errorState.message}
          code={errorState.code}
          onDismiss={() => setErrorState(null)}
          extraAction={
            errorState.code === "conflict" ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => router.refresh()}
              >
                Reload Latest
              </Button>
            ) : undefined
          }
        />
      )}

      {statusNotice && !errorState && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
          {statusNotice}
        </div>
      )}

      <div className="lg:hidden flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-full"
          onClick={() => {
            setActiveRightTab("assets");
            requestAnimationFrame(() => {
              document
                .getElementById("studio-publishing-assets")
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            });
          }}
        >
          Jump to Captions &amp; Hashtags
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left 7 columns: Title/Topic/Brief + Beat Sheet + 6 Script Sections */}
        <div className="lg:col-span-7 flex flex-col gap-5">
          <Card>
            <CardHeader className="gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Draft Brief &amp; Metadata</CardTitle>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Link href="/studio/calendar">
                    <Button type="button" size="xs" variant="outline">
                      <CalendarDays className="size-3.5" />
                      Plan on Calendar
                    </Button>
                  </Link>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setShowBriefSettings((prev) => !prev)}
                  >
                    {showBriefSettings ? <ChevronUp /> : <ChevronDown />}
                    {showBriefSettings ? "Hide Voice & Brief" : "Voice & Brief Settings"}
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <CardDescription>
                  {STUDIO_LANGUAGE_LABELS[draft.language]} · {STUDIO_TONE_LABELS[draft.tone]} ·{" "}
                  {STUDIO_DURATION_PRESET_LABELS[draft.durationPreset]}
                </CardDescription>
                {savedItem.generationMeta?.usedAccountLearning !== undefined && (
                  <Badge
                    variant={savedItem.generationMeta.usedAccountLearning ? "secondary" : "outline"}
                    className="text-[10px]"
                  >
                    {savedItem.generationMeta.usedAccountLearning
                      ? "Used account learnings"
                      : "Without account learnings"}
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="editor-title" className="text-xs font-medium text-muted-foreground">
                  Title
                </label>
                <Input
                  id="editor-title"
                  value={draft.title}
                  onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                  maxLength={160}
                  disabled={isBusy}
                  aria-invalid={draft.title.trim().length === 0}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="editor-topic" className="text-xs font-medium text-muted-foreground">
                    Topic
                  </label>
                  <Input
                    id="editor-topic"
                    value={draft.topic}
                    onChange={(e) => setDraft((prev) => ({ ...prev, topic: e.target.value }))}
                    maxLength={160}
                    disabled={isBusy}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="editor-pillar" className="text-xs font-medium text-muted-foreground">
                    Main Topic (optional)
                  </label>
                  <Input
                    id="editor-pillar"
                    value={draft.contentPillar}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, contentPillar: e.target.value }))
                    }
                    placeholder="e.g., AI Agents, n8n"
                    maxLength={80}
                    disabled={isBusy}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="editor-series" className="text-xs font-medium text-muted-foreground">
                    Series / Campaign
                  </label>
                  <Input
                    id="editor-series"
                    value={draft.seriesOrCampaign}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, seriesOrCampaign: e.target.value }))
                    }
                    placeholder="e.g., Weekly Automation Breakdown"
                    maxLength={120}
                    disabled={isBusy}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Content Format
                  </label>
                  <Select
                    value={draft.plannerFormat}
                    onValueChange={(v) => {
                      if (v && v in PLANNER_FORMAT_LABELS) {
                        setDraft((prev) => ({
                          ...prev,
                          plannerFormat: v as PlannerContentFormat,
                        }));
                      }
                    }}
                    disabled={isBusy}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {(v: string | null) =>
                          v && v in PLANNER_FORMAT_LABELS
                            ? PLANNER_FORMAT_LABELS[v as PlannerContentFormat]
                            : "Select format"
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {PLANNER_CONTENT_FORMATS.map((fmt) => (
                        <SelectItem key={fmt} value={fmt}>
                          {PLANNER_FORMAT_LABELS[fmt]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {showBriefSettings && (
                <div className="flex flex-col gap-4 border-t pt-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-muted-foreground">
                        Language
                      </label>
                      <Select
                        value={draft.language}
                        onValueChange={(v) => {
                          if (v && v in STUDIO_LANGUAGE_LABELS) {
                            setDraft((prev) => ({ ...prev, language: v as StudioLanguage }));
                          }
                        }}
                        disabled={isBusy}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue>
                            {(v: string | null) =>
                              v && v in STUDIO_LANGUAGE_LABELS
                                ? STUDIO_LANGUAGE_LABELS[v as StudioLanguage]
                                : "Select language"
                            }
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {STUDIO_LANGUAGES.map((lang) => (
                            <SelectItem key={lang} value={lang}>
                              {STUDIO_LANGUAGE_LABELS[lang]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-muted-foreground">
                        Tone
                      </label>
                      <Select
                        value={draft.tone}
                        onValueChange={(v) => {
                          if (v && v in STUDIO_TONE_LABELS) {
                            setDraft((prev) => ({ ...prev, tone: v as StudioTone }));
                          }
                        }}
                        disabled={isBusy}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue>
                            {(v: string | null) =>
                              v && v in STUDIO_TONE_LABELS
                                ? STUDIO_TONE_LABELS[v as StudioTone]
                                : "Select tone"
                            }
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {STUDIO_TONES.map((t) => (
                            <SelectItem key={t} value={t}>
                              {STUDIO_TONE_LABELS[t]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-muted-foreground">
                        Target Duration
                      </label>
                      <Select
                        value={draft.durationPreset}
                        onValueChange={(v) => {
                          if (v && v in STUDIO_DURATION_PRESET_LABELS) {
                            setDraft((prev) => ({
                              ...prev,
                              durationPreset: v as StudioDurationPreset,
                            }));
                          }
                        }}
                        disabled={isBusy}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue>
                            {(v: string | null) =>
                              v && v in STUDIO_DURATION_PRESET_LABELS
                                ? STUDIO_DURATION_PRESET_LABELS[v as StudioDurationPreset]
                                : "Select duration"
                            }
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {STUDIO_DURATION_PRESETS.map((preset) => (
                            <SelectItem key={preset} value={preset}>
                              {STUDIO_DURATION_PRESET_LABELS[preset]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-muted-foreground">
                        Format
                      </label>
                      <Select
                        value={draft.format}
                        onValueChange={(v) => {
                          if (v && v in STUDIO_FORMAT_LABELS) {
                            setDraft((prev) => ({ ...prev, format: v as StudioFormat }));
                          }
                        }}
                        disabled={isBusy}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue>
                            {(v: string | null) =>
                              v && v in STUDIO_FORMAT_LABELS
                                ? STUDIO_FORMAT_LABELS[v as StudioFormat]
                                : "Select format"
                            }
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {STUDIO_FORMATS.map((fmt) => (
                            <SelectItem key={fmt} value={fmt}>
                              {STUDIO_FORMAT_LABELS[fmt]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="editor-audience"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Intended Audience
                    </label>
                    <Textarea
                      id="editor-audience"
                      value={draft.audience}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, audience: e.target.value }))
                      }
                      rows={2}
                      maxLength={300}
                      disabled={isBusy}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="editor-objective"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Main Objective
                    </label>
                    <Textarea
                      id="editor-objective"
                      value={draft.objective}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, objective: e.target.value }))
                      }
                      rows={2}
                      maxLength={300}
                      disabled={isBusy}
                    />
                  </div>

                  {savedItem.scriptPackage &&
                    renderAccountLearningControl("editor-include-learning-brief")}
                </div>
              )}
            </CardContent>
          </Card>

          {!savedItem.scriptPackage ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Saved Idea — Ready to Script</CardTitle>
                <CardDescription>
                  No script package has been generated yet. Adjust your brief above if needed, then generate a timed 6-section Talking-Head Reel script and publishing assets.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {savedItem.coreIdea && (
                  <div className="rounded-md bg-muted p-3 text-xs whitespace-pre-wrap text-muted-foreground">
                    {savedItem.coreIdea}
                  </div>
                )}

                {renderAccountLearningControl("editor-include-learning-generate")}

                <div>
                  <Button
                    type="button"
                    disabled={isBusy || isReadOnlyLocked}
                    onClick={() => void executeFullGeneration()}
                  >
                    {busyAction === "full_gen" ? (
                      <>
                        <Loader2 className="animate-spin" />
                        Generating Reel Script &amp; Publishing Assets…
                      </>
                    ) : (
                      <>
                        <Sparkles />
                        Generate Reel Script &amp; Publishing Assets
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              <BeatSheetPreview
                scriptPackage={savedItem.scriptPackage}
                targetDurationSec={
                  STUDIO_DURATION_PRESET_CONFIG[draft.durationPreset].targetSec
                }
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">Structured Reel Script (6 Beats)</h2>
                  <p className="text-xs text-muted-foreground">
                    Edit any beat directly or regenerate an individual section without overwriting unrelated beats.
                  </p>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBusy || isReadOnlyLocked}
                  onClick={handleFullGenerationClick}
                >
                  {busyAction === "full_gen" ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Regenerating Script…
                    </>
                  ) : (
                    <>
                      <RefreshCw />
                      Regenerate Complete Script
                    </>
                  )}
                </Button>
              </div>

              {confirmFullRegen && (
                <div className="rounded-lg border border-amber-500/60 bg-amber-50/70 p-3 text-xs text-amber-950 flex flex-col gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  <div className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="size-4 shrink-0" />
                    <span>Overwrite current script &amp; assets with a fresh full generation?</span>
                  </div>
                  <p>
                    {hasAnyEditedSection || savedItem.publishingAssets?.source === "edited"
                      ? "Your manual edits to script sections or publishing assets will be replaced by the new AI generation."
                      : "You have unsaved draft changes that will be overwritten by the new AI script."}{" "}
                    Pinned audience evidence remains untouched.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="xs"
                      disabled={isBusy}
                      onClick={() => void executeFullGeneration()}
                    >
                      Confirm Regenerate Complete Script
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setConfirmFullRegen(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-4">
                {savedItem.scriptPackage.sections.map((section) => {
                  const sectionForm = draft.sections[section.key];
                  const isLocallyEdited =
                    sectionForm.text !== section.text ||
                    sectionForm.deliveryNotes !== (section.deliveryNotes ?? "");

                  return (
                    <ScriptSectionCard
                      key={section.key}
                      section={section}
                      text={sectionForm.text}
                      deliveryNotes={sectionForm.deliveryNotes}
                      isLocallyEdited={isLocallyEdited}
                      hasUnsavedChangesAcrossDraft={isDirty}
                      isRegenerating={busyAction === `section:${section.key}`}
                      isBusy={isBusy || isReadOnlyLocked}
                      onChangeText={(value) =>
                        setDraft((prev) => ({
                          ...prev,
                          sections: {
                            ...prev.sections,
                            [section.key]: {
                              ...prev.sections[section.key],
                              text: value,
                            },
                          },
                        }))
                      }
                      onChangeDeliveryNotes={(value) =>
                        setDraft((prev) => ({
                          ...prev,
                          sections: {
                            ...prev.sections,
                            [section.key]: {
                              ...prev.sections[section.key],
                              deliveryNotes: value,
                            },
                          },
                        }))
                      }
                      onRegenerateSection={handleRegenerateSection}
                    />
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Right 5 columns: Published Performance (if linked) + Sticky Publishing Assets & Pinned Audience Evidence Tabs */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 flex flex-col gap-4">
          {linkedPosts.length > 0 && (
            <Card size="sm">
              <CardHeader className="gap-1">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm flex items-center gap-1.5">
                    <BarChart3 className="size-4" />
                    <span>Linked Instagram Post Results</span>
                  </CardTitle>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {linkedPosts.length} post{linkedPosts.length === 1 ? "" : "s"}
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  Linked live post metrics &amp; comment-originated enquiries (evaluated individually per post).
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {linkedPosts.map((post) => {
                  const fmtInt = (v: number | null) =>
                    v === null ? "—" : new Intl.NumberFormat("en-US").format(Math.round(v));
                  const fmtEr = (v: number | null) =>
                    v === null ? "—" : `${v.toFixed(1)}%`;
                  let publishedLabel = "—";
                  if (post.publishedAt) {
                    try {
                      publishedLabel = formatZonedDateTime(post.publishedAt, "Asia/Kolkata");
                    } catch {
                      publishedLabel = post.publishedAt.slice(0, 10);
                    }
                  }
                  const outcome = evaluateRecommendationOutcome({
                    contentId: post.contentId,
                    actual: {
                      views: post.views,
                      reach: post.reach,
                      engagementRateByReach: post.engagementRateByReach,
                      saveRateByReach: post.saveRateByReach,
                      attributedLeadCount: post.leadCount,
                      snapshotStatus: post.snapshotStatus,
                    },
                    currentPeerBaseline: { medianViews: post.baselineMedianViews },
                    sourceContext: savedItem.sourceContext,
                  });

                  return (
                    <div
                      key={post.contentId}
                      className="rounded-lg border bg-muted/20 p-3 text-xs flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <Badge variant="outline" className="uppercase text-[10px]">
                          {post.mediaProductType ?? post.contentType}
                        </Badge>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {publishedLabel}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <div className="text-muted-foreground">Views</div>
                          <div className="font-mono font-semibold tabular-nums">
                            {fmtInt(post.views)}
                          </div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Reach</div>
                          <div className="font-mono font-semibold tabular-nums">
                            {fmtInt(post.reach)}
                          </div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Saves</div>
                          <div className="font-mono font-semibold tabular-nums">
                            {fmtInt(post.saves)}
                          </div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Engagement Rate</div>
                          <div className="font-mono font-semibold tabular-nums">
                            {fmtEr(post.engagementRateByReach)}
                          </div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Enquiries</div>
                          <div className="font-mono font-semibold tabular-nums">
                            {post.leadCount}
                          </div>
                        </div>
                      </div>

                      <div className="rounded-md border bg-background/70 p-2 flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {outcome.improvedCount > 0 && (
                            <Badge
                              variant="outline"
                              className={`h-4 px-1.5 text-[10px] ${getOutcomeBadgeClass("improved")}`}
                            >
                              {outcome.improvedCount} Improved
                            </Badge>
                          )}
                          {outcome.declinedCount > 0 && (
                            <Badge
                              variant="outline"
                              className={`h-4 px-1.5 text-[10px] ${getOutcomeBadgeClass("declined")}`}
                            >
                              {outcome.declinedCount} Declined
                            </Badge>
                          )}
                          {outcome.similarCount > 0 && (
                            <Badge
                              variant="outline"
                              className={`h-4 px-1.5 text-[10px] ${getOutcomeBadgeClass("similar")}`}
                            >
                              {outcome.similarCount} Similar
                            </Badge>
                          )}
                          {outcome.inconclusiveCount > 0 && (
                            <Badge
                              variant="outline"
                              className={`h-4 px-1.5 text-[10px] ${getOutcomeBadgeClass("inconclusive")}`}
                            >
                              {outcome.inconclusiveCount} Inconclusive
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground leading-snug">
                          {outcome.headline}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t">
                        {post.url ? (
                          <a
                            href={post.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground underline underline-offset-2"
                          >
                            Instagram
                            <ExternalLink className="size-3" />
                          </a>
                        ) : (
                          <span />
                        )}
                        <Link href={`/analytics/${post.contentId}`}>
                          <Button type="button" size="xs" variant="outline">
                            Open Full Analytics →
                          </Button>
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          <div id="studio-publishing-assets" className="scroll-mt-6">
            <Tabs value={activeRightTab} onValueChange={setActiveRightTab}>
            <TabsList className="w-full">
              <TabsTrigger value="assets" className="flex-1">
                Publishing Assets
              </TabsTrigger>
              <TabsTrigger value="evidence" className="flex-1">
                Audience Evidence
              </TabsTrigger>
            </TabsList>

            <TabsContent value="assets" className="mt-3">
              <PublishingAssetsPanel
                savedAssets={savedItem.publishingAssets}
                draftAssets={draft.assets}
                isAssetsDirty={isAssetsDirty}
                hasUnsavedScriptOrBriefChanges={hasUnsavedScriptOrBriefChanges}
                hasScriptPackage={Boolean(savedItem.scriptPackage)}
                isRegenerating={busyAction === "caption"}
                isBusy={isBusy || isReadOnlyLocked}
                onChangeAssets={(patch) =>
                  setDraft((prev) =>
                    prev.assets
                      ? { ...prev, assets: { ...prev.assets, ...patch } }
                      : prev
                  )
                }
                onRegenerateCaption={handleRegenerateCaption}
              />
            </TabsContent>

            <TabsContent value="evidence" className="mt-3">
              <PinnedEvidencePanel
                sourceKind={savedItem.sourceKind}
                sourceContext={savedItem.sourceContext}
              />
            </TabsContent>
          </Tabs>
          </div>
        </div>
      </div>
    </div>
  );
}
