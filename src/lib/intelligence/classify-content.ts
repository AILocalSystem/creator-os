import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { QuotaExceededError } from "@/lib/ai/provider";
import { sanitizeSyncErrorMessage } from "@/lib/instagram/sync-status";
import {
  ContentClassificationSuggestionOutputSchema,
  SaveContentClassificationInputSchema,
  parseStagedAiSuggestion,
  resolveEffectiveContentMetadata,
  type SaveContentClassificationInput,
  type StagedClassificationSuggestion,
} from "@/lib/intelligence/classification-constants";
import {
  buildClassificationUserMessage,
  classificationSystemPrompt,
} from "@/lib/intelligence/classification-prompt";
import {
  getConfiguredClassificationProvider,
  type ContentClassificationAIProvider,
} from "@/lib/intelligence/classification-provider";

export type SaveContentClassificationResult =
  | {
      ok: true;
      classificationId: string;
      contentId: string;
      accountId: string;
      classificationSource: string;
      manuallyVerified: boolean;
    }
  | {
      ok: false;
      code: "validation_error" | "not_found" | "forbidden" | "conflict";
      error: string;
    };

export type SuggestContentClassificationResult =
  | {
      ok: true;
      contentId: string;
      suggestion: StagedClassificationSuggestion;
      preservedExistingManual: boolean;
    }
  | {
      ok: false;
      code:
        | "validation_error"
        | "not_found"
        | "forbidden"
        | "quota_exceeded"
        | "invalid_output"
        | "provider_error";
      error: string;
    };

function cleanOptionalText(val: string | null | undefined): string | null {
  if (val === undefined || val === null) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Persists or updates editorial `ContentClassification` for an Instagram `Content` row.
 * Never creates or modifies `MasterContent` or `sourceContextJson`, enforces
 * `classification.accountId === content.accountId`, and prevents silent overwriting
 * of manually verified metadata by AI save modes (`accept_ai` / `confirm_ai`).
 *
 * Save modes:
 * - `manual_save`: Creator writes/edits metadata directly (`classificationSource: "manual"`, `manuallyVerified: true`).
 * - `accept_ai` (legacy): Applies a staged AI suggestion without explicit creator verification (`classificationSource: "ai_inferred"`, `manuallyVerified: false`).
 * - `confirm_ai`: Creator explicitly reviews and confirms a staged AI suggestion (`classificationSource: "ai_inferred"`, `manuallyVerified: true`, clearing `aiSuggestionJson` while preserving staged confidence).
 */
export async function saveContentClassification(
  scopedAccountIds: readonly string[],
  rawInput: SaveContentClassificationInput
): Promise<SaveContentClassificationResult> {
  const parsed = SaveContentClassificationInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "validation_error",
      error: parsed.error.issues[0]?.message ?? "Invalid classification input.",
    };
  }
  const data = parsed.data;

  const content = await db.content.findUnique({
    where: { id: data.contentId },
    select: {
      id: true,
      accountId: true,
      platform: true,
      classification: {
        select: {
          id: true,
          accountId: true,
          classificationSource: true,
          manuallyVerified: true,
          aiConfidence: true,
          pillar: true,
          editorialFormat: true,
          language: true,
          tone: true,
          hookText: true,
          hookTextOrigin: true,
          hookPattern: true,
          ctaText: true,
          ctaType: true,
          notes: true,
        },
      },
    },
  });

  if (!content) {
    return { ok: false, code: "not_found", error: "Published post not found." };
  }
  if (!scopedAccountIds.includes(content.accountId)) {
    return {
      ok: false,
      code: "forbidden",
      error: "Post belongs to an account outside the active workspace scope.",
    };
  }
  if (data.accountId && data.accountId !== content.accountId) {
    return {
      ok: false,
      code: "forbidden",
      error: "Classification accountId must match the target Content accountId.",
    };
  }
  if (
    content.classification &&
    content.classification.accountId !== content.accountId
  ) {
    return {
      ok: false,
      code: "conflict",
      error: "Existing classification record has an inconsistent accountId.",
    };
  }

  const existing = content.classification;
  const isAiMode = data.mode === "accept_ai" || data.mode === "confirm_ai";
  if (
    isAiMode &&
    existing?.manuallyVerified &&
    !data.overwriteManual
  ) {
    return {
      ok: false,
      code: "conflict",
      error:
        "This post already has manually verified metadata. Confirm overwrite or edit fields manually.",
    };
  }

  const nextPillar = cleanOptionalText(data.pillar);
  const nextHookText = cleanOptionalText(data.hookText);
  const nextCtaText = cleanOptionalText(data.ctaText);
  const nextNotes = cleanOptionalText(data.notes);

  const isManualSave = data.mode === "manual_save";
  const nextSource = isManualSave ? "manual" : "ai_inferred";
  const nextManuallyVerified =
    data.mode === "manual_save" || data.mode === "confirm_ai";

  const nextHookTextOrigin = nextHookText
    ? data.hookTextOrigin ??
      (isManualSave ? "manual_verified" : "caption_excerpt")
    : null;

  let nextConfidence: number | null = null;
  if (!isManualSave) {
    const staged = await db.contentClassification.findUnique({
      where: { contentId: content.id },
      select: { aiSuggestionJson: true },
    });
    const parsedStaged = parseStagedAiSuggestion(staged?.aiSuggestionJson);
    nextConfidence = parsedStaged?.confidence ?? existing?.aiConfidence ?? null;
  } else {
    nextConfidence = existing?.aiConfidence ?? null;
  }

  const saved = await db.contentClassification.upsert({
    where: { contentId: content.id },
    create: {
      contentId: content.id,
      accountId: content.accountId,
      pillar: nextPillar,
      editorialFormat: data.editorialFormat ?? null,
      language: data.language ?? null,
      tone: data.tone ?? null,
      hookText: nextHookText,
      hookTextOrigin: nextHookTextOrigin,
      hookPattern: data.hookPattern ?? null,
      ctaText: nextCtaText,
      ctaType: data.ctaType ?? null,
      classificationSource: nextSource,
      aiConfidence: nextConfidence,
      aiSuggestionJson: null,
      manuallyVerified: nextManuallyVerified,
      notes: nextNotes,
    },
    update: {
      accountId: content.accountId,
      pillar: nextPillar,
      editorialFormat: data.editorialFormat ?? null,
      language: data.language ?? null,
      tone: data.tone ?? null,
      hookText: nextHookText,
      hookTextOrigin: nextHookTextOrigin,
      hookPattern: data.hookPattern ?? null,
      ctaText: nextCtaText,
      ctaType: data.ctaType ?? null,
      classificationSource: nextSource,
      aiConfidence: nextConfidence,
      aiSuggestionJson: null,
      manuallyVerified: nextManuallyVerified,
      notes: nextNotes,
    },
    select: {
      id: true,
      contentId: true,
      accountId: true,
      classificationSource: true,
      manuallyVerified: true,
    },
  });

  return {
    ok: true,
    classificationId: saved.id,
    contentId: saved.contentId,
    accountId: saved.accountId,
    classificationSource: saved.classificationSource,
    manuallyVerified: saved.manuallyVerified,
  };
}

/**
 * Explicitly user-triggered caption-only AI suggestion for a single post.
 * Stages the suggestion in `aiSuggestionJson` for creator review without
 * overwriting any active or manually verified classification fields.
 */
export async function generateContentClassificationSuggestion(
  scopedAccountIds: readonly string[],
  contentId: string,
  options?: {
    provider?: ContentClassificationAIProvider;
    now?: Date;
  }
): Promise<SuggestContentClassificationResult> {
  if (!contentId.trim()) {
    return {
      ok: false,
      code: "validation_error",
      error: "Content ID is required.",
    };
  }

  const content = await db.content.findUnique({
    where: { id: contentId },
    select: {
      id: true,
      accountId: true,
      contentType: true,
      mediaProductType: true,
      caption: true,
      title: true,
      publishedAt: true,
      classification: {
        select: {
          id: true,
          manuallyVerified: true,
          classificationSource: true,
        },
      },
    },
  });

  if (!content) {
    return { ok: false, code: "not_found", error: "Published post not found." };
  }
  if (!scopedAccountIds.includes(content.accountId)) {
    return {
      ok: false,
      code: "forbidden",
      error: "Post belongs to an account outside the active workspace scope.",
    };
  }

  // Only feed human-verified historical pillars back to the prompt — never pull
  // Studio MasterContent draft pillars or unverified AI suggestions, which anchor
  // unrelated historical posts onto an existing draft pillar (e.g., "AI Workflows").
  const existingPillarsRows = await db.contentClassification.findMany({
    where: {
      accountId: content.accountId,
      manuallyVerified: true,
      pillar: { not: null },
    },
    distinct: ["pillar"],
    select: { pillar: true },
  });
  const existingPillars = [
    ...new Set(
      existingPillarsRows
        .map((r) => r.pillar)
        .filter((p): p is string => Boolean(p && p.trim()))
    ),
  ].sort();

  let provider: ContentClassificationAIProvider;
  try {
    provider = options?.provider ?? getConfiguredClassificationProvider();
  } catch (err) {
    return {
      ok: false,
      code: "provider_error",
      error: sanitizeSyncErrorMessage(
        err instanceof Error ? err.message : String(err)
      ),
    };
  }
  const sysPrompt = classificationSystemPrompt();
  let lastError = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: unknown;
    try {
      raw = await provider.suggestContentClassification(
        sysPrompt,
        buildClassificationUserMessage({
          contentType: content.contentType,
          mediaProductType: content.mediaProductType,
          caption: content.caption,
          title: content.title,
          publishedAtIso: content.publishedAt
            ? content.publishedAt.toISOString()
            : null,
          existingPillars,
          retryHint: attempt > 0 ? lastError : undefined,
        })
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        await logger.warn("ai", "Classification suggestion hit quota limit", {
          accountId: content.accountId,
          contentId: content.id,
        });
        return {
          ok: false,
          code: "quota_exceeded",
          error: "Gemini quota/rate limit reached — try again shortly.",
        };
      }
      const msg = sanitizeSyncErrorMessage(
        err instanceof Error ? err.message : String(err)
      );
      lastError = msg;
      if (attempt === 1) {
        return { ok: false, code: "provider_error", error: msg };
      }
      continue;
    }

    const parsed = ContentClassificationSuggestionOutputSchema.safeParse(raw);
    if (!parsed.success) {
      lastError = parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ");
      continue;
    }

    const now = options?.now ?? new Date();
    const staged: StagedClassificationSuggestion = {
      ...parsed.data,
      hookTextOrigin: "caption_excerpt",
      generatedAt: now.toISOString(),
      modelProvider: provider.modelProvider ?? "google",
      modelName: provider.modelName ?? "gemini",
    };

    const serializedSuggestion = JSON.stringify(staged);
    if (content.classification) {
      await db.contentClassification.update({
        where: { id: content.classification.id },
        data: { aiSuggestionJson: serializedSuggestion },
      });
    } else {
      await db.contentClassification.create({
        data: {
          contentId: content.id,
          accountId: content.accountId,
          classificationSource: "ai_inferred",
          manuallyVerified: false,
          aiConfidence: staged.confidence,
          aiSuggestionJson: serializedSuggestion,
        },
      });
    }

    return {
      ok: true,
      contentId: content.id,
      suggestion: staged,
      preservedExistingManual: Boolean(content.classification?.manuallyVerified),
    };
  }

  return {
    ok: false,
    code: "invalid_output",
    error: `AI classification suggestion failed schema validation: ${lastError}`,
  };
}

/**
 * Helper to resolve effective metadata for a single Content row directly from DB.
 */
export async function getEffectiveMetadataForContent(
  scopedAccountIds: readonly string[],
  contentId: string
) {
  const row = await db.content.findUnique({
    where: { id: contentId },
    select: {
      id: true,
      accountId: true,
      contentType: true,
      mediaProductType: true,
      duration: true,
      masterContent: {
        select: {
          id: true,
          title: true,
          contentPillar: true,
          format: true,
          hook: true,
          cta: true,
          briefJson: true,
          scriptPackageJson: true,
          publishingAssetsJson: true,
        },
      },
      classification: true,
    },
  });
  if (!row || !scopedAccountIds.includes(row.accountId)) return null;
  return resolveEffectiveContentMetadata({
    content: row,
    classification: row.classification,
  });
}
