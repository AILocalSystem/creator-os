import Anthropic from "@anthropic-ai/sdk";
import type { AIProvider, AnalyzeCommentInput } from "@/lib/ai/provider";
import { PRIMARY_CATEGORIES, LEAD_INTENTS, LEAD_STAGES } from "@/lib/enums";
import { systemPrompt, buildUserMessage } from "@/lib/ai/prompt";

const TOOL_NAME = "record_comment_analysis";

const ANALYSIS_TOOL = {
  name: TOOL_NAME,
  description: "Record structured analysis of one audience comment.",
  input_schema: {
    type: "object" as const,
    properties: {
      primaryCategory: { type: "string", enum: [...PRIMARY_CATEGORIES] },
      secondaryCategories: { type: "array", items: { type: "string", enum: [...PRIMARY_CATEGORIES] } },
      topic: { type: "string" },
      subtopic: { type: ["string", "null"] },
      sentiment: { type: "string", enum: ["positive", "negative", "neutral", "mixed"] },
      intent: { type: ["string", "null"] },
      contentSignal: { type: "boolean" },
      businessSignal: { type: "boolean" },
      communitySignal: { type: "boolean" },
      leadIntent: { type: ["string", "null"], enum: [...LEAD_INTENTS, null] },
      leadStage: { type: ["string", "null"], enum: [...LEAD_STAGES, null] },
      requiresReply: { type: "boolean" },
      requiresHumanReview: { type: "boolean" },
      confidence: { type: "number" },
      extractedQuestion: { type: ["string", "null"] },
      extractedRequest: { type: ["string", "null"] },
      entities: { type: "array", items: { type: "string" } },
      reasoningSummary: { type: ["string", "null"] },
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
  },
};

export class AnthropicProvider implements AIProvider {
  private client: Anthropic;
  private model: string;

  constructor(apiKey: string, model = "claude-sonnet-4-5") {
    this.client = new Anthropic({ apiKey });
    this.model = model;
  }

  async analyzeComment(input: AnalyzeCommentInput): Promise<unknown> {
    const message = await this.client.messages.create({
      model: this.model,
      max_tokens: 1024,
      system: systemPrompt(),
      tools: [ANALYSIS_TOOL],
      tool_choice: { type: "tool", name: TOOL_NAME },
      messages: [
        {
          role: "user",
          content: buildUserMessage(input),
        },
      ],
    });

    const toolUse = message.content.find((block) => block.type === "tool_use");
    if (!toolUse || toolUse.type !== "tool_use") {
      throw new Error("Anthropic response contained no tool_use block");
    }
    return toolUse.input;
  }
}
