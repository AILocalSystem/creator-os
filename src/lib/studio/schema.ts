// Pure client-safe Zod schemas and timing/materialization helpers for
// Content Studio v1. Never import `@/lib/db` or `@/lib/env` here.
import { z } from "zod";
import {
  getCalendarDisplayState,
  isNeedsReApproval,
  type CalendarDisplayState,
  type CalendarDisplayStateSubject,
} from "@/lib/calendar/lifecycle";
import {
  SCRIPT_SECTION_KEYS,
  SCRIPT_SECTION_LABELS,
  STUDIO_DURATION_DRIFT_TOLERANCE_SEC,
  STUDIO_DURATION_PRESETS,
  STUDIO_FORMATS,
  STUDIO_LANGUAGES,
  STUDIO_TONES,
  STUDIO_WORDS_PER_SECOND,
  type CreatorTimezone,
  type PlannerContentFormat,
  type ScriptSectionKey,
  type StudioReviewStatus,
  type StudioSourceKind,
} from "@/lib/studio/constants";

export {
  getCalendarDisplayState,
  isNeedsReApproval,
  type CalendarDisplayState,
};

export const SourceRepresentativeCommentSchema = z.object({
  interactionId: z.string().optional(),
  authorUsername: z.string().nullable().optional(),
  text: z.string().trim().min(1),
});

export const SourceDemandEvidenceSchema = z.object({
  demandLabel: z.string().trim().min(1),
  supportingCommentCount: z.number().int().min(0),
  uniqueAudienceCount: z.number().int().min(0),
  representativeComments: z.array(SourceRepresentativeCommentSchema).default([]),
});

export const RecommendationConfidenceLevelSchema = z.enum(["strong", "moderate", "limited"]);

export type RecommendationConfidenceLevel = z.infer<typeof RecommendationConfidenceLevelSchema>;

export const RecommendationSupportingPostSchema = z.object({
  id: z.string().min(1),
  snippet: z.string(),
  views: z.number().nullable(),
  saveRateByReach: z.number().nullable(),
  attributedLeadCount: z.number().int().min(0),
});

export const RecommendationPerformanceEvidenceSchema = z.object({
  hasVerifiedData: z.boolean(),
  availability: z.enum(["sufficient", "early", "limited"]),
  matchedMainTopic: z.string().nullable(),
  matchedPostCount: z.number().int().min(0),
  accountBaselinePosts: z.number().int().min(0),
  medianViews: z.number().nullable(),
  medianReach: z.number().nullable(),
  medianEngagementRateByReach: z.number().nullable(),
  medianSaveRateByReach: z.number().nullable(),
  usualMedianViews: z.number().nullable(),
  usualMedianSaveRateByReach: z.number().nullable(),
  outlierWarning: z.string().nullable(),
  supportingPosts: z.array(RecommendationSupportingPostSchema).default([]),
  summaryText: z.string(),
});

export type RecommendationPerformanceEvidence = z.infer<
  typeof RecommendationPerformanceEvidenceSchema
>;

export const RecommendationBusinessEvidenceSchema = z.object({
  matchedTopicEnquiries: z.number().int().min(0),
  matchedTopicPostsWithEnquiries: z.number().int().min(0),
  matchedTopicHighIntentEnquiries: z.number().int().min(0),
  accountTotalEnquiries: z.number().int().min(0),
  demandBusinessRelevance: z.number().min(0),
  summaryText: z.string(),
});

export type RecommendationBusinessEvidence = z.infer<
  typeof RecommendationBusinessEvidenceSchema
>;

export const RecommendationExperimentContextSchema = z.object({
  whatToChangeOrTest: z.string(),
  whatToObserve: z.string(),
  suggestedVideoStyle: z.string().nullable(),
  supportingPostIds: z.array(z.string()).default([]),
  disclaimer: z.string(),
});

export type RecommendationExperimentContext = z.infer<
  typeof RecommendationExperimentContextSchema
>;

export const SourceRecommendationContextSchema = z.object({
  topic: z.string().trim().min(1),
  evidenceBasis: z.string().trim().nullable().optional(),
  whyAudienceWantsIt: z.string().trim().nullable().optional(),
  underlyingProblem: z.string().trim().nullable().optional(),
  suggestedAngle: z.string().trim().nullable().optional(),
  suggestedHook: z.string().trim().nullable().optional(),
  demandStrength: z.number().min(0).nullable().optional(),
  businessRelevance: z.number().min(0).nullable().optional(),
  sourceDemandKeys: z.array(z.string().min(1)).default([]),
  evidence: z.array(SourceDemandEvidenceSchema).default([]),
  capturedAt: z.string().optional(),
  // Optional Phase 7D fields (kept optional/nullable so Phase 3/4 drafts stay 100% valid).
  recommendationId: z.string().trim().min(1).nullable().optional(),
  mainTopic: z.string().trim().min(1).nullable().optional(),
  suggestedVideoStyle: z.string().trim().min(1).nullable().optional(),
  whyRelevant: z.string().trim().nullable().optional(),
  confidenceLevel: RecommendationConfidenceLevelSchema.nullable().optional(),
  limitationsNote: z.string().trim().nullable().optional(),
  performanceEvidence: RecommendationPerformanceEvidenceSchema.nullable().optional(),
  businessEvidence: RecommendationBusinessEvidenceSchema.nullable().optional(),
  experiment: RecommendationExperimentContextSchema.nullable().optional(),
});

export type SourceRecommendationContext = z.infer<typeof SourceRecommendationContextSchema>;

export const StudioBriefSchema = z.object({
  audience: z.string().trim().min(1, "Target audience is required").max(300),
  objective: z.string().trim().min(1, "Objective is required").max(300),
  language: z.enum(STUDIO_LANGUAGES).default("hinglish"),
  tone: z.enum(STUDIO_TONES).default("practical_direct"),
  durationPreset: z.enum(STUDIO_DURATION_PRESETS).default("45_60s"),
  targetDurationSec: z.number().int().min(15).max(180).default(55),
  format: z.enum(STUDIO_FORMATS).default("talking_head_reel"),
  includeAccountLearning: z.boolean().optional(),
});

export type StudioBrief = z.infer<typeof StudioBriefSchema>;

export const ScriptSectionSchema = z.object({
  key: z.enum(SCRIPT_SECTION_KEYS),
  label: z.string().trim().min(1).max(60),
  startSec: z.number().int().min(0),
  endSec: z.number().int().min(1),
  text: z.string().trim().min(1).max(2000),
  deliveryNotes: z.string().trim().max(300).nullable().optional(),
  source: z.enum(["ai", "edited"]).default("ai"),
  updatedAt: z.string().optional(),
});

export type ScriptSection = z.infer<typeof ScriptSectionSchema>;

export const ScriptPackageSchema = z.object({
  sections: z
    .array(ScriptSectionSchema)
    .length(SCRIPT_SECTION_KEYS.length)
    .refine(
      (sections) => sections.every((section, idx) => section.key === SCRIPT_SECTION_KEYS[idx]),
      {
        message: `sections must be in exact order: ${SCRIPT_SECTION_KEYS.join(", ")}`,
      }
    ),
  totalDurationSec: z.number().int().min(1),
  wordCount: z.number().int().min(0),
  durationWarning: z.string().nullable().optional(),
});

export type ScriptPackage = z.infer<typeof ScriptPackageSchema>;

export const PublishingAssetsSchema = z.object({
  caption: z.string().trim().min(1).max(2200),
  alternativeCaption: z.string().trim().min(1).max(2200),
  primaryCta: z.string().trim().min(1).max(300),
  keywords: z.array(z.string().trim().min(1).max(60)).min(1).max(15),
  hashtags: z.array(z.string().trim().min(1).max(60)).min(1).max(15),
  pinnedComment: z.string().trim().min(1).max(500),
  source: z.enum(["ai", "edited"]).default("ai"),
  editedFields: z.array(z.string()).default([]),
});

export type PublishingAssets = z.infer<typeof PublishingAssetsSchema>;

export const StudioAiSnapshotSchema = z.object({
  scriptPackage: ScriptPackageSchema,
  publishingAssets: PublishingAssetsSchema,
  capturedAt: z.string().min(1),
});

export type StudioAiSnapshot = z.infer<typeof StudioAiSnapshotSchema>;

export const GenerationMetaSchema = z.object({
  modelProvider: z.string().trim().min(1),
  modelName: z.string().trim().min(1),
  generatedAt: z.string().min(1),
  lastGeneratedScope: z.enum(["full", "section", "caption"]),
  lastGeneratedSectionKey: z.enum(SCRIPT_SECTION_KEYS).nullable().optional(),
  lastAiSnapshot: StudioAiSnapshotSchema.optional(),
  usedAccountLearning: z.boolean().optional(),
});

export type GenerationMeta = z.infer<typeof GenerationMetaSchema>;

export const AIScriptSectionOutputSchema = z.object({
  key: z.enum(SCRIPT_SECTION_KEYS),
  text: z.string().trim().min(1).max(1500),
  estimatedSec: z.number().int().min(2).max(60).optional(),
  deliveryNotes: z.string().trim().max(240).nullable().optional(),
});

export type AIScriptSectionOutput = z.infer<typeof AIScriptSectionOutputSchema>;

export const PublishingAssetsOutputSchema = z.object({
  caption: z.string().trim().min(1).max(2200),
  alternativeCaption: z.string().trim().min(1).max(2200),
  primaryCta: z.string().trim().min(1).max(300),
  keywords: z.array(z.string().trim().min(1).max(60)).min(1).max(15),
  hashtags: z.array(z.string().trim().min(1).max(60)).min(1).max(15),
  pinnedComment: z.string().trim().min(1).max(500),
});

export type PublishingAssetsOutput = z.infer<typeof PublishingAssetsOutputSchema>;

export const CaptionRegenerationOutputSchema = z.object({
  caption: z.string().trim().min(1).max(2200),
  alternativeCaption: z.string().trim().min(1).max(2200),
});

export type CaptionRegenerationOutput = z.infer<typeof CaptionRegenerationOutputSchema>;

export const FullScriptGenerationOutputSchema = z.object({
  sections: z
    .array(AIScriptSectionOutputSchema)
    .length(SCRIPT_SECTION_KEYS.length)
    .refine(
      (sections) => sections.every((section, idx) => section.key === SCRIPT_SECTION_KEYS[idx]),
      {
        message: `sections must contain all 6 keys in exact order: ${SCRIPT_SECTION_KEYS.join(", ")}`,
      }
    ),
  publishingAssets: PublishingAssetsOutputSchema,
});

export type FullScriptGenerationOutput = z.infer<typeof FullScriptGenerationOutputSchema>;

export const SectionRegenerationOutputSchema = AIScriptSectionOutputSchema;
export type SectionRegenerationOutput = z.infer<typeof SectionRegenerationOutputSchema>;

export function countSpokenWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function estimateSectionDurationSec(text: string, hintSec?: number): number {
  const words = countSpokenWords(text);
  const wordEstimate = Math.max(3, Math.round(words / STUDIO_WORDS_PER_SECOND));
  if (hintSec === undefined || !Number.isFinite(hintSec)) {
    return wordEstimate;
  }
  // Keep AI-supplied hints anchored to realistic speaking-rate bounds so
  // 4 words cannot claim 30s and 80 words cannot claim 4s.
  const minRealistic = Math.max(3, Math.floor(words / 3.2));
  const maxRealistic = Math.max(5, Math.ceil(words / 1.5));
  return Math.max(minRealistic, Math.min(maxRealistic, Math.round(hintSec)));
}

export function isDurationWithinTarget(
  totalDurationSec: number,
  targetDurationSec: number,
  toleranceSec: number = STUDIO_DURATION_DRIFT_TOLERANCE_SEC
): boolean {
  return Math.abs(totalDurationSec - targetDurationSec) <= toleranceSec;
}

export interface NormalizableSectionInput {
  key: ScriptSectionKey;
  label?: string;
  text: string;
  estimatedSec?: number;
  startSec?: number;
  endSec?: number;
  deliveryNotes?: string | null;
  source?: "ai" | "edited";
  updatedAt?: string;
}

/**
 * Enforces exact 6-section ordering, contiguous `[startSec, endSec]` beat
 * timings starting at `0`, realistic word-count estimates, and drift warning
 * detection without ever shrinking user-edited sections.
 */
export function normalizeBeatTimings(
  sections: readonly NormalizableSectionInput[],
  targetDurationSec: number
): ScriptPackage {
  const byKey = new Map<ScriptSectionKey, NormalizableSectionInput>();
  for (const section of sections) {
    byKey.set(section.key, section);
  }

  let cursorSec = 0;
  let totalWords = 0;
  const normalized: ScriptSection[] = [];

  for (const key of SCRIPT_SECTION_KEYS) {
    const raw = byKey.get(key);
    if (!raw) {
      throw new Error(`Missing required script section: ${key}`);
    }
    const text = raw.text.trim();
    if (!text) {
      throw new Error(`Script section "${key}" cannot be empty`);
    }

    const words = countSpokenWords(text);
    totalWords += words;

    const hintSec =
      raw.estimatedSec ??
      (raw.startSec !== undefined && raw.endSec !== undefined && raw.endSec > raw.startSec
        ? raw.endSec - raw.startSec
        : undefined);
    const durationSec = estimateSectionDurationSec(text, hintSec);
    const startSec = cursorSec;
    const endSec = cursorSec + durationSec;
    cursorSec = endSec;

    normalized.push({
      key,
      label: raw.label?.trim() || SCRIPT_SECTION_LABELS[key],
      startSec,
      endSec,
      text,
      deliveryNotes: raw.deliveryNotes ?? null,
      source: raw.source ?? "ai",
      ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
    });
  }

  const totalDurationSec = cursorSec;
  const withinTarget = isDurationWithinTarget(totalDurationSec, targetDurationSec);
  const durationWarning = withinTarget
    ? null
    : `Estimated spoken duration is ${totalDurationSec}s vs target ${targetDurationSec}s (${
        totalDurationSec > targetDurationSec ? "over" : "under"
      } by ${Math.abs(totalDurationSec - targetDurationSec)}s).`;

  return {
    sections: normalized,
    totalDurationSec,
    wordCount: totalWords,
    durationWarning,
  };
}

/**
 * Materializes the 6 timed script sections into `MasterContent.script` so
 * legacy/plain-text readers stay synced with structured Studio sections.
 */
export function materializeFullScriptText(sections: readonly ScriptSection[]): string {
  return sections
    .map((section) => `[${section.label} · ${section.startSec}s–${section.endSec}s]\n${section.text.trim()}`)
    .join("\n\n");
}

function parseJsonWithSchema<T>(raw: string | null | undefined, schema: z.ZodType<T>): T | null {
  if (!raw) return null;
  try {
    const parsedJson = JSON.parse(raw);
    const result = schema.safeParse(parsedJson);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function parseSourceContextJson(raw: string | null | undefined): SourceRecommendationContext | null {
  return parseJsonWithSchema(raw, SourceRecommendationContextSchema);
}

export function parseBriefJson(raw: string | null | undefined): StudioBrief | null {
  return parseJsonWithSchema(raw, StudioBriefSchema);
}

export function parseScriptPackageJson(raw: string | null | undefined): ScriptPackage | null {
  return parseJsonWithSchema(raw, ScriptPackageSchema);
}

export function parsePublishingAssetsJson(raw: string | null | undefined): PublishingAssets | null {
  return parseJsonWithSchema(raw, PublishingAssetsSchema);
}

export function parseGenerationMetaJson(raw: string | null | undefined): GenerationMeta | null {
  return parseJsonWithSchema(raw, GenerationMetaSchema);
}

export type StudioErrorCode =
  | "not_found"
  | "forbidden"
  | "quota_exceeded"
  | "invalid_output"
  | "generation_failed"
  | "missing_script"
  | "conflict"
  | "validation_error";

export interface StudioContentItem {
  id: string;
  accountId: string;
  title: string;
  topic: string | null;
  contentPillar: string | null;
  hook: string | null;
  coreIdea: string | null;
  cta: string | null;
  script: string | null;
  status: string;
  format: PlannerContentFormat;
  seriesOrCampaign: string | null;
  plannedFor: string | null;
  plannedTimezone: CreatorTimezone | null;
  sourceKind: StudioSourceKind;
  sourceContext: SourceRecommendationContext | null;
  brief: StudioBrief;
  scriptPackage: ScriptPackage | null;
  publishingAssets: PublishingAssets | null;
  generationMeta: GenerationMeta | null;
  reviewStatus: StudioReviewStatus;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CalendarDisplayStateInput = CalendarDisplayStateSubject;

export function isPastPlannedDate(
  item: { plannedFor: string | Date | null; status: string },
  now: Date = new Date()
): boolean {
  if (!item.plannedFor) return false;
  if (item.status === "rejected" || item.status === "published") return false;
  const plannedMs =
    item.plannedFor instanceof Date
      ? item.plannedFor.getTime()
      : new Date(item.plannedFor).getTime();
  if (!Number.isFinite(plannedMs)) return false;
  return plannedMs < now.getTime();
}

export type StudioActionResult =
  | { ok: true; id: string; item: StudioContentItem }
  | {
      ok: false;
      error: string;
      code?: StudioErrorCode;
      latestUpdatedAt?: string;
      id?: string;
    };

export function formatStudioTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatBeatTimeRange(startSec: number, endSec: number): string {
  return `[${formatStudioTimestamp(startSec)}–${formatStudioTimestamp(endSec)}]`;
}
