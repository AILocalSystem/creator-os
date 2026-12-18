// Strictly client-safe Phase 7A classification constants, Zod schemas, labels,
// and effective-metadata resolution. Never import `@/lib/db` or `@/lib/env`.
import { z } from "zod";
import { STUDIO_LANGUAGES, STUDIO_TONES } from "@/lib/enums";
import { parseBriefJson, parsePublishingAssetsJson, parseScriptPackageJson } from "@/lib/studio/schema";

export const EDITORIAL_FORMATS = [
  "talking_head_reel",
  "educational_short",
  "demo_walkthrough",
  "carousel",
  "single_post",
  "other",
] as const;
export type EditorialFormat = (typeof EDITORIAL_FORMATS)[number];

export const EDITORIAL_FORMAT_LABELS: Record<EditorialFormat, string> = {
  talking_head_reel: "Talking-Head Reel",
  educational_short: "Educational Short",
  demo_walkthrough: "Demo / Screen Walkthrough",
  carousel: "Carousel",
  single_post: "Single Post",
  other: "Other",
};

export const HOOK_PATTERNS = [
  "question",
  "problem_callout",
  "contrarian",
  "direct_howto",
  "demo_first",
  "story",
  "statement",
] as const;
export type HookPattern = (typeof HOOK_PATTERNS)[number];

export const HOOK_PATTERN_LABELS: Record<HookPattern, string> = {
  question: "Question Hook",
  problem_callout: "Problem Callout",
  contrarian: "Contrarian / Myth-Bust",
  direct_howto: "Direct How-To",
  demo_first: "Demo / Result First",
  story: "Builder Story",
  statement: "Bold Statement",
};

export const CTA_TYPES = [
  "keyword_comment",
  "link_in_bio",
  "follow",
  "save_share",
  "dm_inquiry",
  "none",
] as const;
export type CtaType = (typeof CTA_TYPES)[number];

export const CTA_TYPE_LABELS: Record<CtaType, string> = {
  keyword_comment: "Keyword Comment Prompt",
  link_in_bio: "Link in Bio / Registration",
  follow: "Follow / Subscribe",
  save_share: "Save / Share Prompt",
  dm_inquiry: "DM / Inquiry Prompt",
  none: "No Explicit CTA",
};

export const HOOK_TEXT_ORIGINS = [
  "caption_excerpt",
  "manual_verified",
  "master_synced",
] as const;
export type HookTextOrigin = (typeof HOOK_TEXT_ORIGINS)[number];

export const HOOK_TEXT_ORIGIN_LABELS: Record<HookTextOrigin, string> = {
  caption_excerpt: "From post caption (spoken opening not checked)",
  manual_verified: "Manually verified spoken/written hook",
  master_synced: "Synced from Studio script",
};

export const CLASSIFICATION_SOURCES = [
  "manual",
  "ai_inferred",
  "master_synced",
] as const;
export type ClassificationSource = (typeof CLASSIFICATION_SOURCES)[number];

export const ContentClassificationSuggestionOutputSchema = z.object({
  pillar: z.string().trim().min(1).max(100).nullable(),
  editorialFormat: z.enum(EDITORIAL_FORMATS).nullable(),
  language: z.enum(STUDIO_LANGUAGES).nullable(),
  tone: z.enum(STUDIO_TONES),
  hookText: z.string().trim().min(1).max(400).nullable(),
  hookPattern: z.enum(HOOK_PATTERNS),
  ctaText: z.string().trim().min(1).max(300).nullable(),
  ctaType: z.enum(CTA_TYPES),
  confidence: z.number().min(0).max(1),
  evidenceNote: z.string().trim().min(1).max(300),
});

export type ContentClassificationSuggestionOutput = z.infer<
  typeof ContentClassificationSuggestionOutputSchema
>;

export const StagedClassificationSuggestionSchema =
  ContentClassificationSuggestionOutputSchema.extend({
    hookTextOrigin: z.literal("caption_excerpt"),
    generatedAt: z.string().min(1),
    modelProvider: z.string().min(1),
    modelName: z.string().min(1),
  });

export type StagedClassificationSuggestion = z.infer<
  typeof StagedClassificationSuggestionSchema
>;

export const SaveContentClassificationInputSchema = z.object({
  contentId: z.string().trim().min(1, "Content ID is required"),
  accountId: z.string().trim().min(1).optional(),
  pillar: z.string().trim().max(100).nullable().optional(),
  editorialFormat: z.enum(EDITORIAL_FORMATS).nullable().optional(),
  language: z.enum(STUDIO_LANGUAGES).nullable().optional(),
  tone: z.enum(STUDIO_TONES).nullable().optional(),
  hookText: z.string().trim().max(400).nullable().optional(),
  hookTextOrigin: z.enum(HOOK_TEXT_ORIGINS).nullable().optional(),
  hookPattern: z.enum(HOOK_PATTERNS).nullable().optional(),
  ctaText: z.string().trim().max(300).nullable().optional(),
  ctaType: z.enum(CTA_TYPES).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  mode: z.enum(["manual_save", "accept_ai", "confirm_ai"]).default("manual_save"),
  overwriteManual: z.boolean().default(false),
});

export type SaveContentClassificationInput = z.input<
  typeof SaveContentClassificationInputSchema
>;

export function parseStagedAiSuggestion(
  raw: string | null | undefined
): StagedClassificationSuggestion | null {
  if (!raw) return null;
  try {
    const parsed = StagedClassificationSuggestionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface EffectiveContentMetadata {
  pillar: string | null;
  editorialFormat: string | null;
  mediaTypeLabel: string;
  durationSec: number | null;
  language: string | null;
  tone: string | null;
  hookText: string | null;
  hookTextOrigin: HookTextOrigin | null;
  hookPattern: string | null;
  ctaText: string | null;
  ctaType: string | null;
  effectiveSource: ClassificationSource | "unclassified";
  manuallyVerified: boolean;
  aiConfidence: number | null;
  isComplete: boolean;
  missingFields: string[];
  isCoreComplete: boolean;
  missingCoreFields: string[];
}

export interface MasterContentLikeForResolution {
  id: string;
  title: string;
  contentPillar: string | null;
  format: string;
  hook: string | null;
  cta: string | null;
  briefJson: string | null;
  scriptPackageJson: string | null;
  publishingAssetsJson: string | null;
}

export interface ContentClassificationLikeForResolution {
  pillar: string | null;
  editorialFormat: string | null;
  language: string | null;
  tone: string | null;
  hookText: string | null;
  hookTextOrigin: string | null;
  hookPattern: string | null;
  ctaText: string | null;
  ctaType: string | null;
  classificationSource: string;
  aiConfidence: number | null;
  manuallyVerified: boolean;
}

/**
 * Resolves editorial metadata with strict priority:
 * 1. Linked `MasterContent` editorial fields & script/brief always take precedence when present.
 * 2. `ContentClassification` fills missing metadata for standalone/historical Instagram `Content`.
 * 3. `Content.duration`, `Content.contentType`, and `Content.mediaProductType` are reused directly.
 */
export function resolveEffectiveContentMetadata(params: {
  content: {
    contentType: string;
    mediaProductType: string | null;
    duration: number | null;
    masterContent?: MasterContentLikeForResolution | null;
  };
  classification: ContentClassificationLikeForResolution | null;
}): EffectiveContentMetadata {
  const { content, classification } = params;
  const master = content.masterContent ?? null;

  const brief = master ? parseBriefJson(master.briefJson) : null;
  const scriptPkg = master ? parseScriptPackageJson(master.scriptPackageJson) : null;
  const assets = master ? parsePublishingAssetsJson(master.publishingAssetsJson) : null;

  const masterHook =
    scriptPkg?.sections.find((s) => s.key === "hook")?.text ?? master?.hook ?? null;
  const masterCta = assets?.primaryCta ?? master?.cta ?? null;

  const pillar = master?.contentPillar?.trim() || classification?.pillar?.trim() || null;
  const editorialFormat = master?.format || classification?.editorialFormat || null;
  const language = brief?.language || classification?.language || null;
  const tone = brief?.tone || classification?.tone || null;
  const hookText = masterHook || classification?.hookText || null;
  const hookPattern = classification?.hookPattern || null;
  const ctaText = masterCta || classification?.ctaText || null;
  const ctaType = classification?.ctaType || null;
  const durationSec = brief?.targetDurationSec ?? content.duration ?? null;

  const hookTextOrigin: HookTextOrigin | null = masterHook
    ? "master_synced"
    : classification?.hookText
      ? ((HOOK_TEXT_ORIGINS as readonly string[]).includes(
          classification.hookTextOrigin ?? ""
        )
          ? (classification.hookTextOrigin as HookTextOrigin)
          : classification.manuallyVerified
            ? "manual_verified"
            : "caption_excerpt")
      : null;

  const effectiveSource: ClassificationSource | "unclassified" = master
    ? "master_synced"
    : classification
      ? ((CLASSIFICATION_SOURCES as readonly string[]).includes(
          classification.classificationSource
        )
          ? (classification.classificationSource as ClassificationSource)
          : "manual")
      : "unclassified";

  const missingFields: string[] = [];
  if (!pillar) missingFields.push("pillar");
  if (!editorialFormat) missingFields.push("editorialFormat");
  if (!language) missingFields.push("language");
  if (!hookPattern) missingFields.push("hookPattern");
  if (!ctaType) missingFields.push("ctaType");

  const missingCoreFields: string[] = [];
  if (!pillar) missingCoreFields.push("pillar");
  if (!hookPattern) missingCoreFields.push("hookPattern");
  if (!ctaType) missingCoreFields.push("ctaType");

  return {
    pillar,
    editorialFormat,
    mediaTypeLabel: content.mediaProductType ?? content.contentType,
    durationSec,
    language,
    tone,
    hookText,
    hookTextOrigin,
    hookPattern,
    ctaText,
    ctaType,
    effectiveSource,
    manuallyVerified: Boolean(master || classification?.manuallyVerified),
    aiConfidence: classification?.aiConfidence ?? null,
    isComplete: missingFields.length === 0,
    missingFields,
    isCoreComplete: missingCoreFields.length === 0,
    missingCoreFields,
  };
}
