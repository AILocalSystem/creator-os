import { getConfiguredProvider } from "@/lib/ai/get-provider";

export interface ContentClassificationAIProvider {
  readonly modelProvider?: string;
  readonly modelName?: string;
  suggestContentClassification(systemInstruction: string, userMessage: string): Promise<unknown>;
}

function supportsClassificationSuggestion(
  provider: unknown
): provider is ContentClassificationAIProvider {
  const candidate = provider as Partial<ContentClassificationAIProvider> | null;
  return (
    Boolean(candidate) &&
    typeof candidate?.suggestContentClassification === "function"
  );
}

export function getConfiguredClassificationProvider(): ContentClassificationAIProvider {
  const provider = getConfiguredProvider();
  if (!supportsClassificationSuggestion(provider)) {
    throw new Error(
      "The configured AI provider does not support historical content classification."
    );
  }
  return provider;
}
