import { GoogleGenAI, ApiError } from "@google/genai";
import type { AIProvider, AnalyzeCommentInput } from "@/lib/ai/provider";
import { QuotaExceededError } from "@/lib/ai/provider";
import { systemPrompt, buildUserMessage } from "@/lib/ai/prompt";
import { logger } from "@/lib/logger";
import {
  PRIMARY_CATEGORIES,
  LEAD_INTENTS,
  LEAD_STAGES,
  SCRIPT_SECTION_KEYS,
  STUDIO_LANGUAGES,
  STUDIO_TONES,
} from "@/lib/enums";
import {
  CTA_TYPES,
  EDITORIAL_FORMATS,
  HOOK_PATTERNS,
} from "@/lib/intelligence/classification-constants";

// Standard JSON Schema (not Gemini's own Schema/Type enum format) — the SDK
// accepts either via config.responseJsonSchema; this one is written fresh
// for Gemini rather than reusing Anthropic's tool input_schema object,
// because Gemini's supported-keyword list is narrower (confirmed via the
// installed SDK's own type declarations) and nullable fields need `anyOf`
// rather than a `type` array. The *prompt* and *vocabulary* are shared
// (prompt.ts, enums.ts) — only this schema's shape is provider-specific.
const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };
const ANALYSIS_JSON_SCHEMA = {
  type: "object",
  properties: {
    primaryCategory: { type: "string", enum: [...PRIMARY_CATEGORIES] },
    secondaryCategories: { type: "array", items: { type: "string", enum: [...PRIMARY_CATEGORIES] } },
    topic: { type: "string" },
    subtopic: nullableString,
    sentiment: { type: "string", enum: ["positive", "negative", "neutral", "mixed"] },
    intent: nullableString,
    contentSignal: { type: "boolean" },
    businessSignal: { type: "boolean" },
    communitySignal: { type: "boolean" },
    leadIntent: { anyOf: [{ type: "string", enum: [...LEAD_INTENTS] }, { type: "null" }] },
    leadStage: { anyOf: [{ type: "string", enum: [...LEAD_STAGES] }, { type: "null" }] },
    requiresReply: { type: "boolean" },
    requiresHumanReview: { type: "boolean" },
    confidence: { type: "number" },
    extractedQuestion: nullableString,
    extractedRequest: nullableString,
    entities: { type: "array", items: { type: "string" } },
    reasoningSummary: nullableString,
  },
  required: [
    "primaryCategory",
    "topic",
    "sentiment",
    "contentSignal",
    "businessSignal",
    "communitySignal",
    "requiresReply",
    "requiresHumanReview",
    "confidence",
  ],
};

// Next Video Recommendation Engine's synthesis-call schema. Kept separate
// from ANALYSIS_JSON_SCHEMA/analyzeComment on purpose — the comment-analysis
// pipeline is explicitly off-limits for this feature, so nothing here is
// shared with it even where the shapes rhyme.
const RECOMMENDATION_JSON_SCHEMA = {
  type: "array",
  minItems: 1,
  maxItems: 5,
  items: {
    type: "object",
    properties: {
      topic: { type: "string" },
      mainTopic: nullableString,
      whyRelevant: nullableString,
      suggestedVideoStyle: {
        anyOf: [{ type: "string", enum: [...EDITORIAL_FORMATS] }, { type: "null" }],
      },
      citedPerformanceTopic: nullableString,
      evidenceBasis: { type: "string" },
      whyAudienceWantsIt: { type: "string" },
      underlyingProblem: { type: "string" },
      suggestedAngle: { type: "string" },
      suggestedHook: { type: "string" },
      experiment: {
        anyOf: [
          {
            type: "object",
            properties: {
              whatToChangeOrTest: { type: "string" },
              whatToObserve: { type: "string" },
            },
            required: ["whatToChangeOrTest", "whatToObserve"],
          },
          { type: "null" },
        ],
      },
      sourceDemandKeys: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 5 },
    },
    required: ["topic", "evidenceBasis", "whyAudienceWantsIt", "underlyingProblem", "suggestedAngle", "suggestedHook", "sourceDemandKeys"],
  },
};

const STUDIO_SECTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    key: { type: "string", enum: [...SCRIPT_SECTION_KEYS] },
    text: { type: "string" },
    estimatedSec: { type: "integer" },
    deliveryNotes: nullableString,
  },
  required: ["key", "text"],
};

const STUDIO_PUBLISHING_ASSETS_JSON_SCHEMA = {
  type: "object",
  properties: {
    caption: { type: "string" },
    alternativeCaption: { type: "string" },
    primaryCta: { type: "string" },
    keywords: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 15 },
    hashtags: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 15 },
    pinnedComment: { type: "string" },
  },
  required: ["caption", "alternativeCaption", "primaryCta", "keywords", "hashtags", "pinnedComment"],
};

const STUDIO_CAPTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    caption: { type: "string" },
    alternativeCaption: { type: "string" },
  },
  required: ["caption", "alternativeCaption"],
};

const STUDIO_FULL_PACKAGE_JSON_SCHEMA = {
  type: "object",
  properties: {
    sections: {
      type: "array",
      minItems: 6,
      maxItems: 6,
      items: STUDIO_SECTION_JSON_SCHEMA,
    },
    publishingAssets: STUDIO_PUBLISHING_ASSETS_JSON_SCHEMA,
  },
  required: ["sections", "publishingAssets"],
};

const CONTENT_CLASSIFICATION_JSON_SCHEMA = {
  type: "object",
  properties: {
    pillar: nullableString,
    editorialFormat: {
      anyOf: [{ type: "string", enum: [...EDITORIAL_FORMATS] }, { type: "null" }],
    },
    language: {
      anyOf: [{ type: "string", enum: [...STUDIO_LANGUAGES] }, { type: "null" }],
    },
    tone: { type: "string", enum: [...STUDIO_TONES] },
    hookText: nullableString,
    hookPattern: { type: "string", enum: [...HOOK_PATTERNS] },
    ctaText: nullableString,
    ctaType: { type: "string", enum: [...CTA_TYPES] },
    confidence: { type: "number" },
    evidenceNote: { type: "string" },
  },
  required: [
    "pillar",
    "editorialFormat",
    "language",
    "tone",
    "hookText",
    "hookPattern",
    "ctaText",
    "ctaType",
    "confidence",
    "evidenceNote",
  ],
};

// spec §9/§10 of the Gemini switch: distinguish error kinds, and give a 429
// exactly one backoff-retry before treating it as quota exhaustion — never
// hammer the free tier.
async function callWithBackoff(call: () => Promise<unknown>): Promise<unknown> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof ApiError && err.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      try {
        return await call();
      } catch (retryErr) {
        if (retryErr instanceof ApiError && retryErr.status === 429) {
          throw new QuotaExceededError("Gemini quota/rate limit reached.");
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

export class GeminiProvider implements AIProvider {
  private client: GoogleGenAI;
  private model: string;

  constructor(apiKey: string, model: string) {
    this.client = new GoogleGenAI({ apiKey });
    this.model = model;
  }

  async analyzeComment(input: AnalyzeCommentInput): Promise<unknown> {
    let response;
    try {
      response = await callWithBackoff(() =>
        this.client.models.generateContent({
          model: this.model,
          contents: buildUserMessage(input),
          config: {
            systemInstruction: systemPrompt(),
            responseMimeType: "application/json",
            responseJsonSchema: ANALYSIS_JSON_SCHEMA,
            // No temperature was set before, so Gemini used its default
            // (non-zero) sampling temperature — confirmed live: three
            // byte-identical requests (same comment "Agent", same post,
            // verified via buildUserMessage equality) came back with
            // different businessSignal/leadIntent verdicts. This is a
            // classifier, not a creative-writing task — 0 makes decoding
            // effectively greedy so the same input reliably yields the same
            // classification.
            temperature: 0,
          },
        })
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) throw err;
      if (err instanceof ApiError) {
        // Distinguish "the request itself failed" from "no useful
        // classification found" (spec §9) — never silently swallow into an
        // empty analysis.
        if (err.status === 401 || err.status === 403) throw new Error(`Gemini API request failed: invalid API key (${err.status})`);
        if (err.status === 404) throw new Error(`Gemini API request failed: model unavailable (${err.status})`);
        if (err.status >= 500) throw new Error(`Gemini API request failed: transient server error (${err.status})`);
        throw new Error(`Gemini API request failed: ${err.status} ${err.message}`);
      }
      throw new Error(`Gemini API request failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    const usage = (response as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } })
      .usageMetadata;
    if (usage) {
      // Simple structured log, not a new subsystem (spec §11).
      await logger.info("ai", "Gemini token usage", {
        model: this.model,
        promptTokens: usage.promptTokenCount,
        candidatesTokens: usage.candidatesTokenCount,
        totalTokens: usage.totalTokenCount,
      });
    }

    const text = (response as { text?: string }).text;
    if (!text) throw new Error("Gemini response contained no text/JSON output");

    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Gemini response was not valid JSON");
    }
  }

  // Next Video Recommendation Engine's ONE-call-per-account synthesis.
  // Deliberately not sharing code with analyzeComment() above — the
  // comment-analysis pipeline must not be touched for this feature, so this
  // duplicates the same small error-translate/usage-log/parse shape rather
  // than extracting a shared helper that would mean editing analyzeComment.
  async synthesizeRecommendations(systemInstruction: string, userMessage: string): Promise<unknown> {
    let response;
    try {
      response = await callWithBackoff(() =>
        this.client.models.generateContent({
          model: this.model,
          contents: userMessage,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseJsonSchema: RECOMMENDATION_JSON_SCHEMA,
            temperature: 0,
          },
        })
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) throw err;
      if (err instanceof ApiError) {
        if (err.status === 401 || err.status === 403) throw new Error(`Gemini API request failed: invalid API key (${err.status})`);
        if (err.status === 404) throw new Error(`Gemini API request failed: model unavailable (${err.status})`);
        if (err.status >= 500) throw new Error(`Gemini API request failed: transient server error (${err.status})`);
        throw new Error(`Gemini API request failed: ${err.status} ${err.message}`);
      }
      throw new Error(`Gemini API request failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    const usage = (response as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } })
      .usageMetadata;
    if (usage) {
      await logger.info("ai", "Gemini token usage (recommendations)", {
        model: this.model,
        promptTokens: usage.promptTokenCount,
        candidatesTokens: usage.candidatesTokenCount,
        totalTokens: usage.totalTokenCount,
      });
    }

    const text = (response as { text?: string }).text;
    if (!text) throw new Error("Gemini response contained no text/JSON output");

    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Gemini response was not valid JSON");
    }
  }

  get modelProvider(): string {
    return "google";
  }

  get modelName(): string {
    return this.model;
  }

  private async runStudioJsonCall(
    scope: "studio_full" | "studio_section" | "studio_caption" | "classification_suggest",
    responseJsonSchema: Record<string, unknown>,
    systemInstruction: string,
    userMessage: string,
    temperature = 0.4
  ): Promise<unknown> {
    let response;
    try {
      response = await callWithBackoff(() =>
        this.client.models.generateContent({
          model: this.model,
          contents: userMessage,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseJsonSchema,
            temperature,
          },
        })
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) throw err;
      if (err instanceof ApiError) {
        if (err.status === 401 || err.status === 403) throw new Error(`Gemini API request failed: invalid API key (${err.status})`);
        if (err.status === 404) throw new Error(`Gemini API request failed: model unavailable (${err.status})`);
        if (err.status >= 500) throw new Error(`Gemini API request failed: transient server error (${err.status})`);
        throw new Error(`Gemini API request failed: ${err.status} ${err.message}`);
      }
      throw new Error(`Gemini API request failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    const usage = (response as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } })
      .usageMetadata;
    if (usage) {
      await logger.info("ai", `Gemini token usage (${scope})`, {
        model: this.model,
        promptTokens: usage.promptTokenCount,
        candidatesTokens: usage.candidatesTokenCount,
        totalTokens: usage.totalTokenCount,
      });
    }

    const text = (response as { text?: string }).text;
    if (!text) throw new Error("Gemini response contained no text/JSON output");

    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Gemini response was not valid JSON");
    }
  }

  async generateFullScriptPackage(systemInstruction: string, userMessage: string): Promise<unknown> {
    return this.runStudioJsonCall("studio_full", STUDIO_FULL_PACKAGE_JSON_SCHEMA, systemInstruction, userMessage);
  }

  async regenerateScriptSection(systemInstruction: string, userMessage: string): Promise<unknown> {
    return this.runStudioJsonCall("studio_section", STUDIO_SECTION_JSON_SCHEMA, systemInstruction, userMessage);
  }

  async regenerateCaptionPackage(systemInstruction: string, userMessage: string): Promise<unknown> {
    return this.runStudioJsonCall("studio_caption", STUDIO_CAPTION_JSON_SCHEMA, systemInstruction, userMessage);
  }

  async suggestContentClassification(systemInstruction: string, userMessage: string): Promise<unknown> {
    return this.runStudioJsonCall(
      "classification_suggest",
      CONTENT_CLASSIFICATION_JSON_SCHEMA,
      systemInstruction,
      userMessage,
      0.2
    );
  }
}
