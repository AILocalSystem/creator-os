import type { MasterContent } from "@prisma/client";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { QuotaExceededError } from "@/lib/ai/provider";
import {
  resolvePostApprovalEditPatch,
  resolveReviewDecisionPatch,
} from "@/lib/calendar/lifecycle";
import {
  PLANNER_CONTENT_FORMATS,
  TIMEZONE_ALLOWLIST,
  createDefaultStudioBrief,
  type CreatorTimezone,
  type PlannerContentFormat,
  type ScriptSectionKey,
  type StudioReviewStatus,
  type StudioSourceKind,
} from "@/lib/studio/constants";
import { resolveExperimentStudioContext } from "@/lib/intelligence/experiment-studio-context";
import {
  loadStudioAccountLearningContext,
  type StudioAccountLearningContext,
} from "@/lib/studio/account-learning-context";
import {
  buildCaptionRegenerationUserMessage,
  buildFullGenerationUserMessage,
  buildSectionRegenerationUserMessage,
  studioCaptionRegenerationSystemPrompt,
  studioFullGenerationSystemPrompt,
  studioSectionRegenerationSystemPrompt,
} from "@/lib/studio/prompt";
import {
  getConfiguredStudioProvider,
  type ContentStudioAIProvider,
} from "@/lib/studio/provider";
import {
  CaptionRegenerationOutputSchema,
  FullScriptGenerationOutputSchema,
  PublishingAssetsOutputSchema,
  SectionRegenerationOutputSchema,
  SourceRecommendationContextSchema,
  StudioBriefSchema,
  materializeFullScriptText,
  normalizeBeatTimings,
  parseBriefJson,
  parseGenerationMetaJson,
  parsePublishingAssetsJson,
  parseScriptPackageJson,
  parseSourceContextJson,
  type GenerationMeta,
  type PublishingAssets,
  type ScriptPackage,
  type ScriptSection,
  type SourceRecommendationContext,
  type StudioBrief,
  type StudioContentItem,
  type StudioErrorCode,
} from "@/lib/studio/schema";

export type { StudioContentItem, StudioErrorCode };

export type StudioMutationResult =
  | { ok: true; item: StudioContentItem }
  | {
      ok: false;
      error: string;
      code: StudioErrorCode;
      latestUpdatedAt?: string;
    };

export interface ManualStudioEditPatch {
  title?: string;
  topic?: string | null;
  contentPillar?: string | null;
  seriesOrCampaign?: string | null;
  format?: PlannerContentFormat;
  coreIdea?: string | null;
  brief?: Partial<StudioBrief>;
  sections?: Array<{
    key: ScriptSectionKey;
    text: string;
    deliveryNotes?: string | null;
  }>;
  publishingAssets?: Partial<{
    caption: string;
    alternativeCaption: string;
    primaryCta: string;
    keywords: string[];
    hashtags: string[];
    pinnedComment: string;
  }>;
}

export interface ListStudioContentFilters {
  status?: string;
  reviewStatus?: string;
  sourceKind?: string;
  search?: string;
}

function normalizePlannerFormat(raw: string | null | undefined): PlannerContentFormat {
  if (raw && (PLANNER_CONTENT_FORMATS as readonly string[]).includes(raw)) {
    return raw as PlannerContentFormat;
  }
  return "talking_head_reel";
}

function normalizePlannedTimezone(
  raw: string | null | undefined,
  plannedFor: Date | null
): CreatorTimezone | null {
  if (!plannedFor) return null;
  if (raw && (TIMEZONE_ALLOWLIST as readonly string[]).includes(raw)) {
    return raw as CreatorTimezone;
  }
  return null;
}

export function toStudioContentItem(row: MasterContent): StudioContentItem {
  const sourceKind: StudioSourceKind =
    row.sourceKind === "recommendation" ? "recommendation" : "manual";
  const reviewStatus: StudioReviewStatus =
    row.reviewStatus === "in_review" ||
    row.reviewStatus === "approved" ||
    row.reviewStatus === "changes_requested"
      ? row.reviewStatus
      : "not_started";

  return {
    id: row.id,
    accountId: row.accountId,
    title: row.title,
    topic: row.topic,
    contentPillar: row.contentPillar,
    hook: row.hook,
    coreIdea: row.coreIdea,
    cta: row.cta,
    script: row.script,
    status: row.status,
    format: normalizePlannerFormat(row.format),
    seriesOrCampaign: row.seriesOrCampaign ?? null,
    plannedFor: row.plannedFor ? row.plannedFor.toISOString() : null,
    plannedTimezone: normalizePlannedTimezone(row.plannedTimezone, row.plannedFor),
    sourceKind,
    sourceContext: parseSourceContextJson(row.sourceContextJson),
    brief: parseBriefJson(row.briefJson) ?? createDefaultStudioBrief(),
    scriptPackage: parseScriptPackageJson(row.scriptPackageJson),
    publishingAssets: parsePublishingAssetsJson(row.publishingAssetsJson),
    generationMeta: parseGenerationMetaJson(row.generationMetaJson),
    reviewStatus,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function buildCoreIdeaFromRecommendation(context: SourceRecommendationContext): string | null {
  const experimentParts = context.experiment
    ? [
        context.experiment.whatToChangeOrTest.trim()
          ? `Experiment to test: ${context.experiment.whatToChangeOrTest.trim()}`
          : null,
        context.experiment.whatToObserve.trim()
          ? `What to observe: ${context.experiment.whatToObserve.trim()}`
          : null,
      ]
    : [];

  const parts = [
    context.whyRelevant?.trim() ? `Why relevant: ${context.whyRelevant.trim()}` : null,
    context.suggestedAngle?.trim() ? `Angle: ${context.suggestedAngle.trim()}` : null,
    context.underlyingProblem?.trim()
      ? `Underlying problem: ${context.underlyingProblem.trim()}`
      : null,
    context.whyAudienceWantsIt?.trim()
      ? `Why audience wants it: ${context.whyAudienceWantsIt.trim()}`
      : null,
    context.evidenceBasis?.trim()
      ? `Evidence basis: ${context.evidenceBasis.trim()}`
      : null,
    ...experimentParts,
  ].filter((part): part is string => Boolean(part));

  return parts.length > 0 ? parts.join("\n\n") : null;
}

async function loadScopedMasterContent(
  masterContentId: string,
  accountIdsScope: readonly string[]
): Promise<MasterContent | null> {
  if (accountIdsScope.length === 0) return null;
  return db.masterContent.findFirst({
    where: {
      id: masterContentId,
      accountId: { in: [...accountIdsScope] },
    },
  });
}

function mergeBriefWithLearning(
  base: StudioBrief,
  override?: Partial<StudioBrief>,
  explicitIncludeAccountLearning?: boolean
) {
  const merged = createDefaultStudioBrief({
    audience: override?.audience ?? base.audience,
    objective: override?.objective ?? base.objective,
    language: override?.language ?? base.language,
    tone: override?.tone ?? base.tone,
    durationPreset: override?.durationPreset ?? base.durationPreset,
    targetDurationSec: override?.targetDurationSec ?? base.targetDurationSec,
    format: override?.format ?? base.format,
  });
  const includeAccountLearning =
    explicitIncludeAccountLearning ??
    override?.includeAccountLearning ??
    base.includeAccountLearning;

  return {
    ...merged,
    ...(includeAccountLearning !== undefined ? { includeAccountLearning } : {}),
  };
}

export async function createRecommendationIdeaDraft(
  accountId: string,
  contextInput: SourceRecommendationContext & {
    title?: string;
    contentPillar?: string | null;
    brief?: Partial<StudioBrief>;
  }
): Promise<StudioContentItem> {
  const parsedContext = SourceRecommendationContextSchema.parse({
    ...contextInput,
    capturedAt: contextInput.capturedAt ?? new Date().toISOString(),
  });
  const defaultBrief = createDefaultStudioBrief({
    audience: contextInput.brief?.audience,
    objective:
      contextInput.brief?.objective ??
      (parsedContext.whyAudienceWantsIt?.trim()
        ? `Address audience demand: ${parsedContext.whyAudienceWantsIt.trim().slice(0, 220)}`
        : undefined),
    language: contextInput.brief?.language,
    tone: contextInput.brief?.tone,
    durationPreset: contextInput.brief?.durationPreset,
    targetDurationSec: contextInput.brief?.targetDurationSec,
    format: contextInput.brief?.format,
  });
  const brief = StudioBriefSchema.parse({
    ...defaultBrief,
    ...(contextInput.brief?.includeAccountLearning !== undefined
      ? { includeAccountLearning: contextInput.brief.includeAccountLearning }
      : {}),
  });

  const resolvedFormat: PlannerContentFormat =
    parsedContext.suggestedVideoStyle &&
    (PLANNER_CONTENT_FORMATS as readonly string[]).includes(parsedContext.suggestedVideoStyle)
      ? (parsedContext.suggestedVideoStyle as PlannerContentFormat)
      : brief.format;

  const created = await db.masterContent.create({
    data: {
      accountId,
      title: contextInput.title?.trim() || parsedContext.topic,
      topic: parsedContext.topic,
      contentPillar: contextInput.contentPillar?.trim() || parsedContext.mainTopic?.trim() || null,
      hook: parsedContext.suggestedHook?.trim() || null,
      coreIdea: buildCoreIdeaFromRecommendation(parsedContext),
      status: "idea",
      format: resolvedFormat,
      sourceKind: "recommendation",
      sourceContextJson: JSON.stringify(parsedContext),
      briefJson: JSON.stringify(brief),
      scriptPackageJson: null,
      publishingAssetsJson: null,
      generationMetaJson: null,
      reviewStatus: "not_started",
      reviewedAt: null,
    },
  });

  return toStudioContentItem(created);
}

export async function createManualContentDraft(
  accountId: string,
  briefInput: Partial<StudioBrief> = {},
  title?: string,
  contentPillar?: string | null,
  extras?: {
    topic?: string | null;
    coreIdea?: string | null;
    format?: PlannerContentFormat;
    seriesOrCampaign?: string | null;
    experimentId?: string | null;
    sourcePostId?: string | null;
    sourceContext?: SourceRecommendationContext | null;
  }
): Promise<StudioContentItem> {
  const brief = StudioBriefSchema.parse({
    ...createDefaultStudioBrief({
      audience: briefInput.audience,
      objective: briefInput.objective,
      language: briefInput.language,
      tone: briefInput.tone,
      durationPreset: briefInput.durationPreset,
      targetDurationSec: briefInput.targetDurationSec,
      format: briefInput.format,
    }),
    ...(briefInput.includeAccountLearning !== undefined
      ? { includeAccountLearning: briefInput.includeAccountLearning }
      : {}),
  });
  const resolvedTitle = title?.trim() || extras?.topic?.trim() || "Untitled Reel Draft";
  const resolvedTopic = extras?.topic?.trim() || title?.trim() || null;
  const resolvedFormat = normalizePlannerFormat(extras?.format ?? brief.format);

  let resolvedSourceContext: SourceRecommendationContext | null = null;
  if (extras?.sourceContext) {
    resolvedSourceContext = SourceRecommendationContextSchema.parse(extras.sourceContext);
  } else if (extras?.experimentId?.trim() || extras?.sourcePostId?.trim()) {
    resolvedSourceContext = await resolveExperimentStudioContext(accountId, {
      experimentId: extras.experimentId,
      sourcePostId: extras.sourcePostId,
    });
  }

  const created = await db.masterContent.create({
    data: {
      accountId,
      title: resolvedTitle,
      topic: resolvedTopic,
      contentPillar: contentPillar?.trim() || null,
      seriesOrCampaign: extras?.seriesOrCampaign?.trim() || null,
      coreIdea: extras?.coreIdea?.trim() || null,
      status: "idea",
      format: resolvedFormat,
      sourceKind: "manual",
      sourceContextJson: resolvedSourceContext
        ? JSON.stringify(resolvedSourceContext)
        : null,
      briefJson: JSON.stringify(brief),
      scriptPackageJson: null,
      publishingAssetsJson: null,
      generationMetaJson: null,
      reviewStatus: "not_started",
      reviewedAt: null,
    },
  });

  return toStudioContentItem(created);
}

export async function generateFullScriptForMasterContent(
  masterContentId: string,
  accountIdsScope: readonly string[],
  provider?: ContentStudioAIProvider,
  briefOverride?: Partial<StudioBrief>,
  options?: { includeAccountLearning?: boolean }
): Promise<StudioMutationResult> {
  if (accountIdsScope.length === 0) {
    return {
      ok: false,
      error: "No active workspace account is available in scope.",
      code: "forbidden",
    };
  }

  const existing = await loadScopedMasterContent(masterContentId, accountIdsScope);
  if (!existing) {
    return {
      ok: false,
      error: "Content draft not found in the active workspace scope.",
      code: "not_found",
    };
  }
  if (existing.status === "rejected" || existing.status === "published") {
    return {
      ok: false,
      error: `Cannot generate scripts for a ${existing.status} item. Restore archived drafts before editing.`,
      code: "validation_error",
    };
  }

  const baseBrief: StudioBrief =
    parseBriefJson(existing.briefJson) ?? createDefaultStudioBrief();
  const briefParsed = StudioBriefSchema.safeParse(
    mergeBriefWithLearning(baseBrief, briefOverride, options?.includeAccountLearning)
  );
  if (!briefParsed.success) {
    return {
      ok: false,
      error: briefParsed.error.issues[0]?.message ?? "Invalid content brief",
      code: "validation_error",
    };
  }
  const brief = briefParsed.data;
  const useLearning =
    options?.includeAccountLearning ??
    briefOverride?.includeAccountLearning ??
    baseBrief.includeAccountLearning ??
    false;
  const sourceContext = parseSourceContextJson(existing.sourceContextJson);

  let activeProvider: ContentStudioAIProvider;
  try {
    activeProvider = provider ?? getConfiguredStudioProvider();
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "AI provider unavailable",
      code: "generation_failed",
    };
  }

  const accountLearning: StudioAccountLearningContext | null = useLearning
    ? await loadStudioAccountLearningContext(existing.accountId, {
        pillar: existing.contentPillar,
        topic: existing.topic ?? existing.title,
      })
    : null;

  const systemPrompt = studioFullGenerationSystemPrompt(brief);
  let lastError = "";
  let retryFailedWithValidation = false;

  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: unknown;
    try {
      raw = await activeProvider.generateFullScriptPackage(
        systemPrompt,
        buildFullGenerationUserMessage({
          title: existing.title,
          topic: existing.topic,
          contentPillar: existing.contentPillar,
          coreIdea: existing.coreIdea,
          brief,
          sourceContext,
          accountLearning,
          retryHint: attempt > 0 ? lastError : undefined,
        })
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        await logger.error("ai", "Content Studio full generation hit quota/rate limit", {
          masterContentId: existing.id,
          accountId: existing.accountId,
        });
        return {
          ok: false,
          error: err.message.replace(/gemini\s+quota/gi, "AI usage limit"),
          code: "quota_exceeded",
        };
      }
      lastError = err instanceof Error ? err.message : String(err);
      retryFailedWithValidation = false;
      continue;
    }

    const parsedOutput = FullScriptGenerationOutputSchema.safeParse(raw);
    if (!parsedOutput.success) {
      lastError = parsedOutput.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ");
      retryFailedWithValidation = true;
      continue;
    }

    const nowIso = new Date().toISOString();
    const scriptPackage = normalizeBeatTimings(
      parsedOutput.data.sections.map((section) => ({
        key: section.key,
        text: section.text,
        estimatedSec: section.estimatedSec,
        deliveryNotes: section.deliveryNotes ?? null,
        source: "ai" as const,
        updatedAt: nowIso,
      })),
      brief.targetDurationSec
    );

    const publishingAssets: PublishingAssets = {
      ...parsedOutput.data.publishingAssets,
      source: "ai",
      editedFields: [],
    };

    const generationMeta: GenerationMeta = {
      modelProvider: activeProvider.modelProvider ?? "google",
      modelName: activeProvider.modelName ?? "unknown",
      generatedAt: nowIso,
      lastGeneratedScope: "full",
      lastGeneratedSectionKey: null,
      lastAiSnapshot: {
        scriptPackage,
        publishingAssets,
        capturedAt: nowIso,
      },
      usedAccountLearning: Boolean(accountLearning),
    };

    const hookText = scriptPackage.sections[0]?.text ?? existing.hook;
    const ctaText = scriptPackage.sections[5]?.text ?? existing.cta;
    const materializedScript = materializeFullScriptText(scriptPackage.sections);
    const postApprovalPatch = resolvePostApprovalEditPatch(existing, true);

    const updated = await db.masterContent.update({
      where: { id: existing.id },
      data: {
        briefJson: JSON.stringify(brief),
        scriptPackageJson: JSON.stringify(scriptPackage),
        publishingAssetsJson: JSON.stringify(publishingAssets),
        generationMetaJson: JSON.stringify(generationMeta),
        hook: hookText,
        cta: ctaText,
        script: materializedScript,
        status: postApprovalPatch?.status ?? "scripted",
        reviewStatus: postApprovalPatch?.reviewStatus ?? "in_review",
      },
    });

    return { ok: true, item: toStudioContentItem(updated) };
  }

  await logger.error("ai", "Content Studio full generation failed after retry", {
    masterContentId: existing.id,
    accountId: existing.accountId,
    error: lastError,
  });

  return {
    ok: false,
    error: lastError || "Script generation failed after retry.",
    code: retryFailedWithValidation ? "invalid_output" : "generation_failed",
  };
}

export async function regenerateScriptSectionForMasterContent(
  masterContentId: string,
  accountIdsScope: readonly string[],
  input: {
    sectionKey: ScriptSectionKey;
    instruction?: string;
    includeAccountLearning?: boolean;
  },
  provider?: ContentStudioAIProvider
): Promise<StudioMutationResult> {
  if (accountIdsScope.length === 0) {
    return {
      ok: false,
      error: "No active workspace account is available in scope.",
      code: "forbidden",
    };
  }

  const existing = await loadScopedMasterContent(masterContentId, accountIdsScope);
  if (!existing) {
    return {
      ok: false,
      error: "Content draft not found in the active workspace scope.",
      code: "not_found",
    };
  }
  if (existing.status === "rejected" || existing.status === "published") {
    return {
      ok: false,
      error: `Cannot regenerate sections on a ${existing.status} item. Restore archived drafts before editing.`,
      code: "validation_error",
    };
  }

  const currentScript = parseScriptPackageJson(existing.scriptPackageJson);
  if (!currentScript) {
    return {
      ok: false,
      error: "Generate a full script first before regenerating an individual section.",
      code: "missing_script",
    };
  }

  const brief: StudioBrief =
    parseBriefJson(existing.briefJson) ?? createDefaultStudioBrief();
  const useLearning = input.includeAccountLearning ?? brief.includeAccountLearning ?? false;
  const sourceContext = parseSourceContextJson(existing.sourceContextJson);

  let activeProvider: ContentStudioAIProvider;
  try {
    activeProvider = provider ?? getConfiguredStudioProvider();
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "AI provider unavailable",
      code: "generation_failed",
    };
  }

  const accountLearning: StudioAccountLearningContext | null = useLearning
    ? await loadStudioAccountLearningContext(existing.accountId, {
        pillar: existing.contentPillar,
        topic: existing.topic ?? existing.title,
      })
    : null;

  const systemPrompt = studioSectionRegenerationSystemPrompt(brief);
  let lastError = "";
  let retryFailedWithValidation = false;

  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: unknown;
    try {
      raw = await activeProvider.regenerateScriptSection(
        systemPrompt,
        buildSectionRegenerationUserMessage({
          title: existing.title,
          topic: existing.topic,
          contentPillar: existing.contentPillar,
          coreIdea: existing.coreIdea,
          brief,
          sourceContext,
          accountLearning,
          currentSections: currentScript.sections,
          targetSectionKey: input.sectionKey,
          instruction: input.instruction,
          retryHint: attempt > 0 ? lastError : undefined,
        })
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        await logger.error("ai", "Content Studio section regeneration hit quota/rate limit", {
          masterContentId: existing.id,
          accountId: existing.accountId,
          sectionKey: input.sectionKey,
        });
        return {
          ok: false,
          error: err.message.replace(/gemini\s+quota/gi, "AI usage limit"),
          code: "quota_exceeded",
        };
      }
      lastError = err instanceof Error ? err.message : String(err);
      retryFailedWithValidation = false;
      continue;
    }

    const parsedOutput = SectionRegenerationOutputSchema.safeParse(raw);
    if (!parsedOutput.success) {
      lastError = parsedOutput.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ");
      retryFailedWithValidation = true;
      continue;
    }

    if (parsedOutput.data.key !== input.sectionKey) {
      lastError = `Expected section key "${input.sectionKey}" but received "${parsedOutput.data.key}".`;
      retryFailedWithValidation = true;
      continue;
    }

    const nowIso = new Date().toISOString();
    const updatedSectionInputs = currentScript.sections.map((section) => {
      if (section.key !== input.sectionKey) {
        // Keep all 5 sibling sections (text, deliveryNotes, source, updatedAt,
        // and original duration estimate) untouched.
        return {
          key: section.key,
          label: section.label,
          text: section.text,
          startSec: section.startSec,
          endSec: section.endSec,
          deliveryNotes: section.deliveryNotes ?? null,
          source: section.source,
          updatedAt: section.updatedAt,
        };
      }
      return {
        key: section.key,
        label: section.label,
        text: parsedOutput.data.text,
        estimatedSec: parsedOutput.data.estimatedSec,
        deliveryNotes: parsedOutput.data.deliveryNotes ?? section.deliveryNotes ?? null,
        source: "ai" as const,
        updatedAt: nowIso,
      };
    });

    const nextScriptPackage = normalizeBeatTimings(
      updatedSectionInputs,
      brief.targetDurationSec
    );

    const existingMeta = parseGenerationMetaJson(existing.generationMetaJson);
    const existingAssets = parsePublishingAssetsJson(existing.publishingAssetsJson);
    const nextMeta: GenerationMeta = {
      modelProvider: activeProvider.modelProvider ?? existingMeta?.modelProvider ?? "google",
      modelName: activeProvider.modelName ?? existingMeta?.modelName ?? "unknown",
      generatedAt: nowIso,
      lastGeneratedScope: "section",
      lastGeneratedSectionKey: input.sectionKey,
      lastAiSnapshot: existingAssets
        ? {
            scriptPackage: nextScriptPackage,
            publishingAssets: existingAssets,
            capturedAt: nowIso,
          }
        : existingMeta?.lastAiSnapshot,
      usedAccountLearning: Boolean(accountLearning),
    };

    const postApprovalPatch = resolvePostApprovalEditPatch(existing, true);
    const nextStatus = postApprovalPatch
      ? postApprovalPatch.status
      : existing.status === "idea" ||
          existing.status === "ready" ||
          existing.status === "scheduled"
        ? "scripted"
        : existing.status;
    const nextReviewStatus = postApprovalPatch
      ? postApprovalPatch.reviewStatus
      : existing.reviewStatus === "approved" || existing.reviewStatus === "not_started"
        ? "in_review"
        : existing.reviewStatus;

    const updated = await db.masterContent.update({
      where: { id: existing.id },
      data: {
        scriptPackageJson: JSON.stringify(nextScriptPackage),
        generationMetaJson: JSON.stringify(nextMeta),
        hook: nextScriptPackage.sections[0]?.text ?? existing.hook,
        cta: nextScriptPackage.sections[5]?.text ?? existing.cta,
        script: materializeFullScriptText(nextScriptPackage.sections),
        status: nextStatus,
        reviewStatus: nextReviewStatus,
      },
    });

    return { ok: true, item: toStudioContentItem(updated) };
  }

  await logger.error("ai", "Content Studio section regeneration failed after retry", {
    masterContentId: existing.id,
    accountId: existing.accountId,
    sectionKey: input.sectionKey,
    error: lastError,
  });

  return {
    ok: false,
    error: lastError || "Section regeneration failed after retry.",
    code: retryFailedWithValidation ? "invalid_output" : "generation_failed",
  };
}

export async function regenerateCaptionForMasterContent(
  masterContentId: string,
  accountIdsScope: readonly string[],
  provider?: ContentStudioAIProvider,
  options?: { includeAccountLearning?: boolean }
): Promise<StudioMutationResult> {
  if (accountIdsScope.length === 0) {
    return {
      ok: false,
      error: "No active workspace account is available in scope.",
      code: "forbidden",
    };
  }

  const existing = await loadScopedMasterContent(masterContentId, accountIdsScope);
  if (!existing) {
    return {
      ok: false,
      error: "Content draft not found in the active workspace scope.",
      code: "not_found",
    };
  }
  if (existing.status === "rejected" || existing.status === "published") {
    return {
      ok: false,
      error: `Cannot regenerate captions on a ${existing.status} item. Restore archived drafts before editing.`,
      code: "validation_error",
    };
  }

  const currentScript = parseScriptPackageJson(existing.scriptPackageJson);
  if (!currentScript) {
    return {
      ok: false,
      error: "Generate a full script first before regenerating captions.",
      code: "missing_script",
    };
  }

  const existingAssets = parsePublishingAssetsJson(existing.publishingAssetsJson);
  if (!existingAssets) {
    return {
      ok: false,
      error: "Generate full script & publishing assets first.",
      code: "missing_script",
    };
  }

  const brief: StudioBrief =
    parseBriefJson(existing.briefJson) ?? createDefaultStudioBrief();
  const useLearning = options?.includeAccountLearning ?? brief.includeAccountLearning ?? false;
  const sourceContext = parseSourceContextJson(existing.sourceContextJson);

  let activeProvider: ContentStudioAIProvider;
  try {
    activeProvider = provider ?? getConfiguredStudioProvider();
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "AI provider unavailable",
      code: "generation_failed",
    };
  }

  const accountLearning: StudioAccountLearningContext | null = useLearning
    ? await loadStudioAccountLearningContext(existing.accountId, {
        pillar: existing.contentPillar,
        topic: existing.topic ?? existing.title,
      })
    : null;

  const systemPrompt = studioCaptionRegenerationSystemPrompt(brief);
  let lastError = "";
  let retryFailedWithValidation = false;

  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: unknown;
    try {
      raw = await activeProvider.regenerateCaptionPackage(
        systemPrompt,
        buildCaptionRegenerationUserMessage({
          title: existing.title,
          topic: existing.topic,
          contentPillar: existing.contentPillar,
          coreIdea: existing.coreIdea,
          brief,
          sourceContext,
          accountLearning,
          currentSections: currentScript.sections,
          retryHint: attempt > 0 ? lastError : undefined,
        })
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        await logger.error("ai", "Content Studio caption regeneration hit quota/rate limit", {
          masterContentId: existing.id,
          accountId: existing.accountId,
        });
        return {
          ok: false,
          error: err.message.replace(/gemini\s+quota/gi, "AI usage limit"),
          code: "quota_exceeded",
        };
      }
      lastError = err instanceof Error ? err.message : String(err);
      retryFailedWithValidation = false;
      continue;
    }

    const parsedOutput = CaptionRegenerationOutputSchema.safeParse(raw);
    if (!parsedOutput.success) {
      lastError = parsedOutput.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ");
      retryFailedWithValidation = true;
      continue;
    }

    const nowIso = new Date().toISOString();
    const remainingEditedFields = (existingAssets.editedFields ?? []).filter(
      (field) => field !== "caption" && field !== "alternativeCaption"
    );
    const nextAssets: PublishingAssets = {
      ...existingAssets,
      caption: parsedOutput.data.caption,
      alternativeCaption: parsedOutput.data.alternativeCaption,
      source: remainingEditedFields.length > 0 ? "edited" : "ai",
      editedFields: remainingEditedFields,
    };

    const existingMeta = parseGenerationMetaJson(existing.generationMetaJson);
    const snapshotBaseAssets = existingMeta?.lastAiSnapshot?.publishingAssets ?? existingAssets;
    const nextSnapshotAssets: PublishingAssets = {
      ...snapshotBaseAssets,
      caption: parsedOutput.data.caption,
      alternativeCaption: parsedOutput.data.alternativeCaption,
      source: "ai",
      editedFields: [],
    };
    const nextMeta: GenerationMeta = {
      modelProvider: activeProvider.modelProvider ?? existingMeta?.modelProvider ?? "google",
      modelName: activeProvider.modelName ?? existingMeta?.modelName ?? "unknown",
      generatedAt: nowIso,
      lastGeneratedScope: "caption",
      lastGeneratedSectionKey: null,
      lastAiSnapshot: {
        scriptPackage: existingMeta?.lastAiSnapshot?.scriptPackage ?? currentScript,
        publishingAssets: nextSnapshotAssets,
        capturedAt: nowIso,
      },
      usedAccountLearning: Boolean(accountLearning),
    };

    const postApprovalPatch = resolvePostApprovalEditPatch(existing, true);

    const updated = await db.masterContent.update({
      where: { id: existing.id },
      data: {
        publishingAssetsJson: JSON.stringify(nextAssets),
        generationMetaJson: JSON.stringify(nextMeta),
        ...(postApprovalPatch ?? {}),
      },
    });

    return { ok: true, item: toStudioContentItem(updated) };
  }

  await logger.error("ai", "Content Studio caption regeneration failed after retry", {
    masterContentId: existing.id,
    accountId: existing.accountId,
    error: lastError,
  });

  return {
    ok: false,
    error: lastError || "Caption regeneration failed after retry.",
    code: retryFailedWithValidation ? "invalid_output" : "generation_failed",
  };
}

export async function saveManualStudioEdits(
  masterContentId: string,
  accountIdsScope: readonly string[],
  patch: ManualStudioEditPatch,
  expectedUpdatedAt?: string | Date | null
): Promise<StudioMutationResult> {
  if (accountIdsScope.length === 0) {
    return {
      ok: false,
      error: "No active workspace account is available in scope.",
      code: "forbidden",
    };
  }

  const existing = await loadScopedMasterContent(masterContentId, accountIdsScope);
  if (!existing) {
    return {
      ok: false,
      error: "Content draft not found in the active workspace scope.",
      code: "not_found",
    };
  }
  if (existing.status === "rejected" || existing.status === "published") {
    return {
      ok: false,
      error: `Cannot save edits to a ${existing.status} item. Restore archived drafts before editing.`,
      code: "validation_error",
    };
  }

  if (expectedUpdatedAt) {
    const expectedTime = new Date(expectedUpdatedAt).getTime();
    if (Number.isNaN(expectedTime) || expectedTime !== existing.updatedAt.getTime()) {
      return {
        ok: false,
        error: "This draft has newer saved changes. Reload the latest version before saving.",
        code: "conflict",
        latestUpdatedAt: existing.updatedAt.toISOString(),
      };
    }
  }

  const nowIso = new Date().toISOString();
  const currentBrief: StudioBrief =
    parseBriefJson(existing.briefJson) ?? createDefaultStudioBrief();
  const nextBriefParsed = StudioBriefSchema.safeParse(
    patch.brief
      ? mergeBriefWithLearning(currentBrief, patch.brief)
      : currentBrief
  );
  if (!nextBriefParsed.success) {
    return {
      ok: false,
      error: nextBriefParsed.error.issues[0]?.message ?? "Invalid brief settings",
      code: "validation_error",
    };
  }
  const nextBrief = nextBriefParsed.data;

  const currentScript = parseScriptPackageJson(existing.scriptPackageJson);
  let nextScriptPackage: ScriptPackage | null = currentScript;
  let nextHook = existing.hook;
  let nextCta = existing.cta;
  let nextScriptText = existing.script;
  let didSectionChange = false;

  if (patch.sections && patch.sections.length > 0) {
    if (!currentScript) {
      return {
        ok: false,
        error: "Generate a full script before editing individual script sections.",
        code: "missing_script",
      };
    }

    const patchByKey = new Map(patch.sections.map((s) => [s.key, s]));
    const mergedSections = currentScript.sections.map((existingSection: ScriptSection) => {
      const edit = patchByKey.get(existingSection.key);
      if (!edit) {
        return {
          key: existingSection.key,
          label: existingSection.label,
          text: existingSection.text,
          startSec: existingSection.startSec,
          endSec: existingSection.endSec,
          deliveryNotes: existingSection.deliveryNotes ?? null,
          source: existingSection.source,
          updatedAt: existingSection.updatedAt,
        };
      }

      const trimmedText = edit.text.trim();
      const nextNotes =
        edit.deliveryNotes !== undefined
          ? edit.deliveryNotes?.trim() || null
          : existingSection.deliveryNotes ?? null;
      const didChange =
        trimmedText !== existingSection.text ||
        nextNotes !== (existingSection.deliveryNotes ?? null);
      if (didChange) {
        didSectionChange = true;
      }

      return {
        key: existingSection.key,
        label: existingSection.label,
        text: trimmedText,
        // Preserve untouched duration hint only when text did not change;
        // when text changed, compute realistic word estimate from the new text.
        estimatedSec: didChange
          ? undefined
          : existingSection.endSec - existingSection.startSec,
        deliveryNotes: nextNotes,
        source: didChange ? ("edited" as const) : existingSection.source,
        updatedAt: didChange ? nowIso : existingSection.updatedAt,
      };
    });

    try {
      nextScriptPackage = normalizeBeatTimings(
        mergedSections,
        nextBrief.targetDurationSec
      );
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid script sections",
        code: "validation_error",
      };
    }

    nextHook = nextScriptPackage.sections[0]?.text ?? nextHook;
    nextCta = nextScriptPackage.sections[5]?.text ?? nextCta;
    nextScriptText = materializeFullScriptText(nextScriptPackage.sections);
  } else if (currentScript && patch.brief) {
    // Recalculate drift warning against new brief targetDurationSec
    nextScriptPackage = normalizeBeatTimings(
      currentScript.sections.map((s) => ({
        key: s.key,
        label: s.label,
        text: s.text,
        startSec: s.startSec,
        endSec: s.endSec,
        deliveryNotes: s.deliveryNotes ?? null,
        source: s.source,
        updatedAt: s.updatedAt,
      })),
      nextBrief.targetDurationSec
    );
  }

  let nextPublishingAssets = parsePublishingAssetsJson(existing.publishingAssetsJson);
  let didAssetsChange = false;
  if (patch.publishingAssets) {
    const hadExistingAssets = nextPublishingAssets !== null;
    const baseAssets: PublishingAssets = nextPublishingAssets ?? {
      caption: "Draft caption",
      alternativeCaption: "Alternative draft caption",
      primaryCta: nextCta ?? "Comment below",
      keywords: ["ai automation"],
      hashtags: ["#aiautomation"],
      pinnedComment: "Share your thoughts below.",
      source: "edited",
      editedFields: [],
    };

    const editedSet = new Set<string>(baseAssets.editedFields ?? []);
    const candidate = { ...baseAssets };
    const assetKeys = [
      "caption",
      "alternativeCaption",
      "primaryCta",
      "keywords",
      "hashtags",
      "pinnedComment",
    ] as const;

    const normalizeAssetValue = (val: string | string[]) =>
      Array.isArray(val) ? val.map((item) => item.trim()).filter(Boolean) : val.trim();

    for (const field of assetKeys) {
      const value = patch.publishingAssets[field];
      if (value !== undefined) {
        const prevNormalized = normalizeAssetValue(baseAssets[field]);
        const nextNormalized = normalizeAssetValue(value);
        const changed = Array.isArray(prevNormalized) && Array.isArray(nextNormalized)
          ? prevNormalized.length !== nextNormalized.length ||
            prevNormalized.some((item, idx) => item !== nextNormalized[idx])
          : prevNormalized !== nextNormalized;

        if (changed) {
          (candidate as Record<string, unknown>)[field] = nextNormalized;
          editedSet.add(field);
          didAssetsChange = true;
        }
      }
    }
    if (!hadExistingAssets) {
      didAssetsChange = true;
    }
    const nextEditedFields = [...editedSet];
    candidate.source = nextEditedFields.length > 0 ? "edited" : baseAssets.source;
    candidate.editedFields = nextEditedFields;

    const parsedAssets = PublishingAssetsOutputSchema.safeParse(candidate);
    if (!parsedAssets.success) {
      return {
        ok: false,
        error: parsedAssets.error.issues[0]?.message ?? "Invalid publishing assets",
        code: "validation_error",
      };
    }

    nextPublishingAssets = {
      ...parsedAssets.data,
      source: candidate.source,
      editedFields: nextEditedFields,
    };
  }

  const nextTitle =
    patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!nextTitle) {
    return {
      ok: false,
      error: "Title cannot be empty.",
      code: "validation_error",
    };
  }

  const nextTopic =
    patch.topic !== undefined ? patch.topic?.trim() || null : existing.topic;
  const nextCoreIdea =
    patch.coreIdea !== undefined ? patch.coreIdea?.trim() || null : existing.coreIdea;
  const nextFormat =
    patch.format !== undefined
      ? normalizePlannerFormat(patch.format)
      : normalizePlannerFormat(existing.format);

  const didBriefChange =
    nextBrief.audience !== currentBrief.audience ||
    nextBrief.objective !== currentBrief.objective ||
    nextBrief.language !== currentBrief.language ||
    nextBrief.tone !== currentBrief.tone ||
    nextBrief.durationPreset !== currentBrief.durationPreset ||
    nextBrief.targetDurationSec !== currentBrief.targetDurationSec ||
    nextBrief.format !== currentBrief.format;

  // Organizational / planning metadata (`contentPillar`, `seriesOrCampaign`,
  // `topic`, `format`, `plannedFor`, `plannedTimezone`) does NOT invalidate approval.
  const didPublishingContentChange =
    didSectionChange ||
    didAssetsChange ||
    nextTitle !== existing.title ||
    nextCoreIdea !== existing.coreIdea ||
    didBriefChange;

  const postApprovalPatch = resolvePostApprovalEditPatch(
    existing,
    didPublishingContentChange
  );

  const updated = await db.masterContent.update({
    where: { id: existing.id },
    data: {
      title: nextTitle,
      topic: nextTopic,
      contentPillar:
        patch.contentPillar !== undefined
          ? patch.contentPillar?.trim() || null
          : existing.contentPillar,
      seriesOrCampaign:
        patch.seriesOrCampaign !== undefined
          ? patch.seriesOrCampaign?.trim() || null
          : existing.seriesOrCampaign,
      format: nextFormat,
      coreIdea: nextCoreIdea,
      briefJson: JSON.stringify(nextBrief),
      scriptPackageJson: nextScriptPackage
        ? JSON.stringify(nextScriptPackage)
        : existing.scriptPackageJson,
      publishingAssetsJson: nextPublishingAssets
        ? JSON.stringify(nextPublishingAssets)
        : existing.publishingAssetsJson,
      hook: nextHook,
      cta: nextCta,
      script: nextScriptText,
      ...(postApprovalPatch ?? {}),
      // Explicitly never mutate `sourceContextJson`, `generationMetaJson.lastAiSnapshot`,
      // `plannedFor`, `plannedTimezone`, or `reviewedAt`.
    },
  });

  return { ok: true, item: toStudioContentItem(updated) };
}

export async function updateMasterContentReviewStatus(
  masterContentId: string,
  accountIdsScope: readonly string[],
  decision: "approve" | "request_changes"
): Promise<StudioMutationResult> {
  if (accountIdsScope.length === 0) {
    return {
      ok: false,
      error: "No active workspace account is available in scope.",
      code: "forbidden",
    };
  }

  const existing = await loadScopedMasterContent(masterContentId, accountIdsScope);
  if (!existing) {
    return {
      ok: false,
      error: "Content draft not found in the active workspace scope.",
      code: "not_found",
    };
  }

  if (existing.status === "rejected" || existing.status === "published") {
    return {
      ok: false,
      error: `Cannot review a ${existing.status} content item.`,
      code: "validation_error",
    };
  }

  // Review workflow only — NEVER triggers publishing.
  const reviewPatch = resolveReviewDecisionPatch(
    {
      plannedFor: existing.plannedFor,
      plannedTimezone: existing.plannedTimezone,
    },
    decision,
    new Date()
  );

  const updated = await db.masterContent.update({
    where: { id: existing.id },
    data: reviewPatch,
  });

  return { ok: true, item: toStudioContentItem(updated) };
}

export async function listStudioContent(
  accountIdsScope: readonly string[],
  filters: ListStudioContentFilters = {}
): Promise<StudioContentItem[]> {
  if (accountIdsScope.length === 0) return [];

  const search = filters.search?.trim();
  const rows = await db.masterContent.findMany({
    where: {
      accountId: { in: [...accountIdsScope] },
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.reviewStatus ? { reviewStatus: filters.reviewStatus } : {}),
      ...(filters.sourceKind ? { sourceKind: filters.sourceKind } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" } },
              { topic: { contains: search, mode: "insensitive" } },
              { contentPillar: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { updatedAt: "desc" },
  });

  return rows.map(toStudioContentItem);
}

export async function getStudioContentById(
  id: string,
  accountIdsScope: readonly string[]
): Promise<StudioContentItem | null> {
  const row = await loadScopedMasterContent(id, accountIdsScope);
  return row ? toStudioContentItem(row) : null;
}
