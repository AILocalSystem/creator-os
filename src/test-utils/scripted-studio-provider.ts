import type { ContentStudioAIProvider } from "@/lib/studio/provider";
import type { CaptionRegenerationOutput } from "@/lib/studio/schema";

type ScriptedResponse = unknown | (() => unknown | Promise<unknown>);

export function makeScriptedCaptionResponse(
  overrides: Partial<CaptionRegenerationOutput> = {}
): CaptionRegenerationOutput {
  return {
    caption: overrides.caption ?? "Concise 2-line Hinglish caption summarizing the workflow.",
    alternativeCaption:
      overrides.alternativeCaption ?? "Concise alternative Hinglish caption angle.",
  };
}

export class ScriptedStudioProvider implements ContentStudioAIProvider {
  readonly modelProvider = "scripted";
  readonly modelName = "scripted-studio-v1";

  fullCalls: Array<{ systemInstruction: string; userMessage: string }> = [];
  sectionCalls: Array<{ systemInstruction: string; userMessage: string }> = [];
  captionCalls: Array<{ systemInstruction: string; userMessage: string }> = [];

  private fullResponses: ScriptedResponse[];
  private sectionResponses: ScriptedResponse[];
  private captionResponses: ScriptedResponse[];

  constructor(
    options: {
      fullResponses?: ScriptedResponse[];
      sectionResponses?: ScriptedResponse[];
      captionResponses?: ScriptedResponse[];
    } = {}
  ) {
    this.fullResponses = [...(options.fullResponses ?? [])];
    this.sectionResponses = [...(options.sectionResponses ?? [])];
    this.captionResponses = [...(options.captionResponses ?? [])];
  }

  private async nextFrom(queue: ScriptedResponse[], methodName: string): Promise<unknown> {
    if (queue.length === 0) {
      throw new Error(`ScriptedStudioProvider ran out of responses for ${methodName}`);
    }
    const next = queue.shift();
    if (typeof next === "function") {
      return await (next as () => unknown | Promise<unknown>)();
    }
    if (next instanceof Error) {
      throw next;
    }
    return next;
  }

  async generateFullScriptPackage(systemInstruction: string, userMessage: string): Promise<unknown> {
    this.fullCalls.push({ systemInstruction, userMessage });
    return this.nextFrom(this.fullResponses, "generateFullScriptPackage");
  }

  async regenerateScriptSection(systemInstruction: string, userMessage: string): Promise<unknown> {
    this.sectionCalls.push({ systemInstruction, userMessage });
    return this.nextFrom(this.sectionResponses, "regenerateScriptSection");
  }

  async regenerateCaptionPackage(systemInstruction: string, userMessage: string): Promise<unknown> {
    this.captionCalls.push({ systemInstruction, userMessage });
    return this.nextFrom(this.captionResponses, "regenerateCaptionPackage");
  }
}
