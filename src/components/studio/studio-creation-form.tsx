"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronDown, ChevronUp, Info, Loader2, Save, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PinnedEvidencePanel } from "@/components/studio/pinned-evidence-panel";
import { StudioErrorBanner } from "@/components/studio/studio-status-badges";
import {
  createManualStudioContentAction,
  generateFullScriptAction,
  saveStudioDraftAction,
} from "@/app/studio/actions";
import {
  PLANNER_CONTENT_FORMATS,
  PLANNER_FORMAT_LABELS,
  STUDIO_DURATION_PRESETS,
  STUDIO_DURATION_PRESET_CONFIG,
  STUDIO_DURATION_PRESET_LABELS,
  STUDIO_LANGUAGES,
  STUDIO_LANGUAGE_LABELS,
  STUDIO_TONES,
  STUDIO_TONE_LABELS,
  createDefaultStudioBrief,
  type PlannerContentFormat,
  type StudioDurationPreset,
  type StudioFormat,
  type StudioLanguage,
  type StudioTone,
} from "@/lib/studio/constants";
import type { StudioAccountLearningContext } from "@/lib/studio/account-learning-context";
import type {
  SourceRecommendationContext,
  StudioBrief,
  StudioContentItem,
  StudioErrorCode,
} from "@/lib/studio/schema";

export interface ScopedInstagramAccountOption {
  id: string;
  username: string;
  displayName: string | null;
}

export function StudioCreationForm({
  scopedAccounts,
  existingDraft,
  initialPrefill,
  learningByAccount,
  missingRequestedDraft,
}: {
  scopedAccounts: ScopedInstagramAccountOption[];
  existingDraft: StudioContentItem | null;
  initialPrefill?: {
    topic?: string;
    pillar?: string;
    objective?: string;
    accountId?: string;
    experimentId?: string;
    sourcePostId?: string;
    experimentSourceContext?: SourceRecommendationContext | null;
  };
  learningByAccount?: Record<string, StudioAccountLearningContext>;
  missingRequestedDraft?: boolean;
}) {
  const router = useRouter();
  const defaults = createDefaultStudioBrief(existingDraft?.brief);

  const prefilledAccountId =
    initialPrefill?.accountId &&
    scopedAccounts.some((a) => a.id === initialPrefill.accountId)
      ? initialPrefill.accountId
      : undefined;

  const hasPrefillValues = Boolean(
    !existingDraft &&
      (initialPrefill?.topic?.trim() ||
        initialPrefill?.pillar?.trim() ||
        initialPrefill?.objective?.trim() ||
        prefilledAccountId)
  );

  const [accountId, setAccountId] = useState<string>(
    existingDraft?.accountId ??
      prefilledAccountId ??
      scopedAccounts[0]?.id ??
      ""
  );
  const [topic, setTopic] = useState<string>(
    existingDraft?.topic ??
      existingDraft?.title ??
      initialPrefill?.topic?.trim().slice(0, 160) ??
      ""
  );
  const [title, setTitle] = useState<string>(
    existingDraft ? existingDraft.title : ""
  );
  const [contentPillar, setContentPillar] = useState<string>(
    existingDraft?.contentPillar ??
      initialPrefill?.pillar?.trim().slice(0, 80) ??
      ""
  );
  const [seriesOrCampaign, setSeriesOrCampaign] = useState<string>(
    existingDraft?.seriesOrCampaign ?? ""
  );
  const [audience, setAudience] = useState<string>(defaults.audience);
  const [objective, setObjective] = useState<string>(
    existingDraft
      ? defaults.objective
      : initialPrefill?.objective?.trim().slice(0, 300) || defaults.objective
  );
  const [language, setLanguage] = useState<StudioLanguage>(defaults.language);
  const [tone, setTone] = useState<StudioTone>(defaults.tone);
  const [durationPreset, setDurationPreset] = useState<StudioDurationPreset>(
    defaults.durationPreset
  );
  const [format] = useState<StudioFormat>(defaults.format);
  const [plannerFormat, setPlannerFormat] = useState<PlannerContentFormat>(
    existingDraft?.format ?? "talking_head_reel"
  );
  const [includeAccountLearning, setIncludeAccountLearning] = useState<boolean>(
    existingDraft?.brief.includeAccountLearning ?? false
  );
  const [showLearningPreview, setShowLearningPreview] = useState<boolean>(false);

  const [submittingMode, setSubmittingMode] = useState<"generate" | "save_only" | null>(null);
  const [errorState, setErrorState] = useState<{
    message: string;
    code?: StudioErrorCode;
  } | null>(null);
  const [createdDraftId, setCreatedDraftId] = useState<string | null>(
    existingDraft?.id ?? null
  );
  const [lastSavedUpdatedAt, setLastSavedUpdatedAt] = useState<string | null>(
    existingDraft?.updatedAt ?? null
  );

  const isBusy = submittingMode !== null;

  function buildBrief(): StudioBrief {
    return {
      audience: audience.trim() || defaults.audience,
      objective: objective.trim() || defaults.objective,
      language,
      tone,
      durationPreset,
      targetDurationSec: STUDIO_DURATION_PRESET_CONFIG[durationPreset].targetSec,
      format,
      includeAccountLearning,
    };
  }

  function validateForm(): string | null {
    if (!accountId) {
      return "Select an Instagram account in the active workspace scope first.";
    }
    if (!topic.trim()) {
      return "Topic is required so Creator OS knows what this Reel is about.";
    }
    if (!audience.trim()) {
      return "Intended audience is required.";
    }
    if (!objective.trim()) {
      return "Main objective is required.";
    }
    return null;
  }

  async function handleGenerateFullScript(e: React.FormEvent) {
    e.preventDefault();
    const validationError = validateForm();
    if (validationError) {
      setErrorState({ message: validationError, code: "validation_error" });
      return;
    }

    setErrorState(null);
    setSubmittingMode("generate");

    const brief = buildBrief();
    const trimmedTopic = topic.trim();
    const resolvedTitle = title.trim() || trimmedTopic;
    const trimmedPillar = contentPillar.trim() || null;
    const trimmedSeries = seriesOrCampaign.trim() || null;

    try {
      if (createdDraftId) {
        // Persist any creator tweaks made on the prefill/retry form before generating.
        const saved = await saveStudioDraftAction({
          masterContentId: createdDraftId,
          expectedUpdatedAt: lastSavedUpdatedAt,
          patch: {
            title: resolvedTitle,
            topic: trimmedTopic,
            contentPillar: trimmedPillar,
            seriesOrCampaign: trimmedSeries,
            format: plannerFormat,
            brief,
          },
        });
        if (!saved.ok) {
          setErrorState({ message: saved.error, code: saved.code });
          setSubmittingMode(null);
          return;
        }
        setLastSavedUpdatedAt(saved.item.updatedAt);

        const generated = await generateFullScriptAction({
          masterContentId: createdDraftId,
          briefOverride: brief,
        });
        if (!generated.ok) {
          setErrorState({ message: generated.error, code: generated.code });
          setSubmittingMode(null);
          return;
        }

        router.push(`/studio/${generated.id}`);
        return;
      }

      const res = await createManualStudioContentAction({
        accountId,
        title: resolvedTitle,
        topic: trimmedTopic,
        contentPillar: trimmedPillar,
        seriesOrCampaign: trimmedSeries,
        format: plannerFormat,
        coreIdea: objective.trim() || null,
        experimentId: initialPrefill?.experimentId,
        sourcePostId: initialPrefill?.sourcePostId,
        brief,
        generateNow: true,
      });

      if (!res.ok) {
        if (res.id) {
          setCreatedDraftId(res.id);
        }
        setErrorState({ message: res.error, code: res.code });
        setSubmittingMode(null);
        return;
      }

      router.push(`/studio/${res.id}`);
    } catch (err) {
      setErrorState({
        message: err instanceof Error ? err.message : "Failed to generate script",
        code: "generation_failed",
      });
      setSubmittingMode(null);
    }
  }

  async function handleSaveIdeaOnly() {
    const validationError = validateForm();
    if (validationError) {
      setErrorState({ message: validationError, code: "validation_error" });
      return;
    }

    setErrorState(null);
    setSubmittingMode("save_only");

    const brief = buildBrief();
    const trimmedTopic = topic.trim();
    const resolvedTitle = title.trim() || trimmedTopic;
    const trimmedPillar = contentPillar.trim() || null;
    const trimmedSeries = seriesOrCampaign.trim() || null;

    try {
      if (createdDraftId) {
        const saved = await saveStudioDraftAction({
          masterContentId: createdDraftId,
          expectedUpdatedAt: lastSavedUpdatedAt,
          patch: {
            title: resolvedTitle,
            topic: trimmedTopic,
            contentPillar: trimmedPillar,
            seriesOrCampaign: trimmedSeries,
            format: plannerFormat,
            brief,
          },
        });
        if (!saved.ok) {
          setErrorState({ message: saved.error, code: saved.code });
          setSubmittingMode(null);
          return;
        }
        router.push(`/studio/${saved.id}`);
        return;
      }

      const res = await createManualStudioContentAction({
        accountId,
        title: resolvedTitle,
        topic: trimmedTopic,
        contentPillar: trimmedPillar,
        seriesOrCampaign: trimmedSeries,
        format: plannerFormat,
        coreIdea: objective.trim() || null,
        experimentId: initialPrefill?.experimentId,
        sourcePostId: initialPrefill?.sourcePostId,
        brief,
        generateNow: false,
      });

      if (!res.ok) {
        setErrorState({ message: res.error, code: res.code });
        setSubmittingMode(null);
        return;
      }

      router.push(`/studio/${res.id}`);
    } catch (err) {
      setErrorState({
        message: err instanceof Error ? err.message : "Failed to save idea draft",
        code: "generation_failed",
      });
      setSubmittingMode(null);
    }
  }

  if (scopedAccounts.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No Instagram account available in this workspace view</CardTitle>
          <CardDescription>
            Connect an Instagram account (or switch to Demo Dataset if available) before creating a Content Studio draft.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Link href="/accounts">
            <Button size="sm">Go to Accounts</Button>
          </Link>
          <Link href="/studio">
            <Button size="sm" variant="outline">
              <ArrowLeft />
              Back to Content Studio
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const activeAccount = scopedAccounts.find((a) => a.id === accountId) ?? scopedAccounts[0];
  const activeLearning = activeAccount
    ? (learningByAccount?.[activeAccount.id] ?? null)
    : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/studio"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to Content Studio
        </Link>
      </div>

      {missingRequestedDraft && (
        <StudioErrorBanner
          error="The requested recommendation draft could not be found in the active workspace view. You can start a manual topic below."
          code="not_found"
        />
      )}

      {existingDraft?.scriptPackage && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 text-sm">
          <span>
            This draft already has a generated script ({existingDraft.scriptPackage.totalDurationSec}s).
          </span>
          <Link href={`/studio/${existingDraft.id}`}>
            <Button size="sm" variant="outline">
              Open Existing Script in Studio
            </Button>
          </Link>
        </div>
      )}

      {errorState && (
        <StudioErrorBanner
          error={errorState.message}
          code={errorState.code}
          onDismiss={() => setErrorState(null)}
          extraAction={
            createdDraftId ? (
              <Link href={`/studio/${createdDraftId}`}>
                <Button size="xs" variant="outline">
                  Open Saved Idea in Studio
                </Button>
              </Link>
            ) : undefined
          }
        />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <form
          onSubmit={handleGenerateFullScript}
          className="lg:col-span-7 flex flex-col gap-5"
        >
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>
                  {existingDraft
                    ? "Recommendation Brief & Voice"
                    : "New Manual Reel Topic"}
                </CardTitle>
                {activeAccount && (
                  <Badge variant="outline" className="font-mono">
                    @{activeAccount.username}
                  </Badge>
                )}
              </div>
              <CardDescription>
                {existingDraft
                  ? "Adjust language, tone, target duration, or objective before generating the 6-section script and publishing assets."
                  : "Define your topic, intended audience, and voice defaults. Generates a 6-beat Reel script, captions, CTAs, and hashtags in one step."}
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              {hasPrefillValues && (
                <div
                  role="note"
                  className="flex items-start gap-2 rounded-lg border border-border bg-surface-low px-3 py-2 text-xs text-muted-foreground"
                >
                  <Info className="size-4 shrink-0 mt-0.5 text-foreground/70" />
                  <span>
                    Idea &amp; creative brief pre-filled from your post
                    learnings — review before generating or saving a draft.
                  </span>
                </div>
              )}

              {!existingDraft && scopedAccounts.length > 1 && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Instagram Account
                  </label>
                  <Select
                    value={accountId}
                    onValueChange={(v) => {
                      if (v) setAccountId(v);
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {(v: string | null) => {
                          const found = scopedAccounts.find((a) => a.id === v);
                          return found ? `@${found.username}` : "Select account";
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {scopedAccounts.map((acct) => (
                        <SelectItem key={acct.id} value={acct.id}>
                          @{acct.username}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="studio-topic" className="text-xs font-medium text-muted-foreground">
                  Topic <span className="text-destructive">*</span>
                </label>
                <Input
                  id="studio-topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g., How to prevent duplicate WhatsApp webhook replies in n8n"
                  maxLength={160}
                  disabled={isBusy}
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="studio-title" className="text-xs font-medium text-muted-foreground">
                    Working Title (optional)
                  </label>
                  <Input
                    id="studio-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Defaults to topic if left blank"
                    maxLength={160}
                    disabled={isBusy}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="studio-pillar" className="text-xs font-medium text-muted-foreground">
                    Main Topic (optional)
                  </label>
                  <Input
                    id="studio-pillar"
                    value={contentPillar}
                    onChange={(e) => setContentPillar(e.target.value)}
                    placeholder="e.g., WhatsApp AI Agents"
                    maxLength={80}
                    disabled={isBusy}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="studio-series" className="text-xs font-medium text-muted-foreground">
                  Series / Campaign (optional)
                </label>
                <Input
                  id="studio-series"
                  value={seriesOrCampaign}
                  onChange={(e) => setSeriesOrCampaign(e.target.value)}
                  placeholder="e.g., Weekly Automation Breakdown"
                  maxLength={120}
                  disabled={isBusy}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="studio-audience" className="text-xs font-medium text-muted-foreground">
                  Intended Audience <span className="text-destructive">*</span>
                </label>
                <Textarea
                  id="studio-audience"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                  rows={2}
                  maxLength={300}
                  disabled={isBusy}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="studio-objective" className="text-xs font-medium text-muted-foreground">
                  Main Objective <span className="text-destructive">*</span>
                </label>
                <Textarea
                  id="studio-objective"
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  rows={2}
                  maxLength={300}
                  disabled={isBusy}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Language
                  </label>
                  <Select
                    value={language}
                    onValueChange={(v) => {
                      if (v && v in STUDIO_LANGUAGE_LABELS) {
                        setLanguage(v as StudioLanguage);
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
                    value={tone}
                    onValueChange={(v) => {
                      if (v && v in STUDIO_TONE_LABELS) {
                        setTone(v as StudioTone);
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
                    value={durationPreset}
                    onValueChange={(v) => {
                      if (v && v in STUDIO_DURATION_PRESET_LABELS) {
                        setDurationPreset(v as StudioDurationPreset);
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
                    value={plannerFormat}
                    onValueChange={(v) => {
                      if (v && v in PLANNER_FORMAT_LABELS) {
                        setPlannerFormat(v as PlannerContentFormat);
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

              <div className="rounded-lg border border-border bg-surface-low p-3.5 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <label
                    htmlFor="studio-include-learning"
                    className="flex items-start gap-2.5 cursor-pointer min-w-0 flex-1"
                  >
                    <input
                      id="studio-include-learning"
                      type="checkbox"
                      checked={includeAccountLearning}
                      onChange={(e) => setIncludeAccountLearning(e.target.checked)}
                      disabled={isBusy}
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
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {activeLearning
                        ? `${activeLearning.verifiedPostCount} verified post${activeLearning.verifiedPostCount === 1 ? "" : "s"}`
                        : "0 verified posts"}
                    </Badge>
                    {activeLearning && (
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

                {activeLearning && !activeLearning.hasEnoughHistory && (
                  <p className="text-[11px] text-muted-foreground">
                    Early account history ({activeLearning.verifiedPostCount} verified{" "}
                    {activeLearning.verifiedPostCount === 1 ? "post" : "posts"}). You can still enable this to include any verified patterns or recurring audience questions once available.
                  </p>
                )}

                {activeLearning && showLearningPreview && (
                  <div className="border-t pt-2.5 flex flex-col gap-2.5 text-[11px]">
                    {activeLearning.summaryLines.length > 0 && (
                      <ul className="flex flex-col gap-1 text-foreground/90 list-disc pl-4">
                        {activeLearning.summaryLines.map((line) => (
                          <li key={line} className="leading-relaxed">
                            {line}
                          </li>
                        ))}
                      </ul>
                    )}

                    {activeLearning.topVerifiedTopics.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <span className="font-medium text-muted-foreground">
                          Verified Topics
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {activeLearning.topVerifiedTopics.map((topicItem) => (
                            <Badge
                              key={topicItem.label}
                              variant="secondary"
                              className="h-auto py-0.5 px-2 text-[10px] font-normal whitespace-normal text-left"
                            >
                              {topicItem.label} · {topicItem.reelCount} posts
                              {topicItem.totalEnquiries > 0
                                ? ` · ${topicItem.totalEnquiries} ${topicItem.totalEnquiries === 1 ? "enquiry" : "enquiries"}`
                                : ""}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeLearning.topOpeningStyles.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <span className="font-medium text-muted-foreground">
                          Opening Styles
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {activeLearning.topOpeningStyles.map((styleItem) => (
                            <Badge
                              key={styleItem.label}
                              variant="outline"
                              className="h-auto py-0.5 px-2 text-[10px] font-normal whitespace-normal text-left"
                            >
                              {styleItem.label} · {styleItem.reelCount} posts
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeLearning.topViewerActions.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <span className="font-medium text-muted-foreground">
                          Viewer Actions
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {activeLearning.topViewerActions.map((actionItem) => (
                            <Badge
                              key={actionItem.label}
                              variant="outline"
                              className="h-auto py-0.5 px-2 text-[10px] font-normal whitespace-normal text-left"
                            >
                              {actionItem.label} · {actionItem.reelCount} posts
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeLearning.relevantDemands.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <span className="font-medium text-muted-foreground">
                          {activeLearning.relevantDemands.some((d) => d.isTopicMatch)
                            ? "Matching Audience Questions"
                            : "Recurring Audience Questions"}
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {activeLearning.relevantDemands.map((demand) => (
                            <Badge
                              key={demand.label}
                              variant="outline"
                              className="h-auto py-0.5 px-2 text-[10px] font-normal whitespace-normal text-left"
                            >
                              {demand.label} ({demand.supportingCommentCount} comments)
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    <p className="text-muted-foreground leading-relaxed">
                      {activeLearning.limitationsNote}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button type="submit" disabled={isBusy}>
                  {submittingMode === "generate" ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Generating Full Script &amp; Assets…
                    </>
                  ) : (
                    <>
                      <Sparkles />
                      Generate Full Script &amp; Assets
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  disabled={isBusy}
                  onClick={handleSaveIdeaOnly}
                >
                  {submittingMode === "save_only" ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Saving Idea…
                    </>
                  ) : (
                    <>
                      <Save />
                      Save Idea Only
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>

        <div className="lg:col-span-5">
          <PinnedEvidencePanel
            sourceKind={existingDraft?.sourceKind ?? "manual"}
            sourceContext={
              existingDraft?.sourceContext ??
              initialPrefill?.experimentSourceContext ??
              null
            }
            compact
          />
        </div>
      </div>
    </div>
  );
}
