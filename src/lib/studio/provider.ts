import { getConfiguredProvider } from "@/lib/ai/get-provider";

export interface ContentStudioAIProvider {
  readonly modelProvider?: string;
  readonly modelName?: string;
  generateFullScriptPackage(systemInstruction: string, userMessage: string): Promise<unknown>;
  regenerateScriptSection(systemInstruction: string, userMessage: string): Promise<unknown>;
  regenerateCaptionPackage(systemInstruction: string, userMessage: string): Promise<unknown>;
}

function supportsContentStudio(provider: unknown): provider is ContentStudioAIProvider {
  const candidate = provider as Partial<ContentStudioAIProvider> | null;
  return (
    Boolean(candidate) &&
    typeof candidate?.generateFullScriptPackage === "function" &&
    typeof candidate?.regenerateScriptSection === "function" &&
    typeof candidate?.regenerateCaptionPackage === "function"
  );
}

export function getConfiguredStudioProvider(): ContentStudioAIProvider {
  const provider = getConfiguredProvider();
  if (!supportsContentStudio(provider)) {
    throw new Error("The configured AI provider does not support Content Studio generation yet.");
  }
  return provider;
}
