import { getConfiguredProvider } from "@/lib/ai/get-provider";

export interface RecommendationSynthesisProvider {
  synthesizeRecommendations(systemInstruction: string, userMessage: string): Promise<unknown>;
}

function supportsRecommendationSynthesis(provider: unknown): provider is RecommendationSynthesisProvider {
  return typeof (provider as { synthesizeRecommendations?: unknown }).synthesizeRecommendations === "function";
}

// Reuses the existing provider factory (env branching, API-key error
// messages, spec's "never hide integration errors") — just adds a
// capability check, since only GeminiProvider implements the Next Video
// Recommendation Engine's synthesis call so far.
export function getConfiguredRecommendationProvider(): RecommendationSynthesisProvider {
  const provider = getConfiguredProvider();
  if (!supportsRecommendationSynthesis(provider)) {
    throw new Error("The configured AI provider does not support video-recommendation synthesis yet.");
  }
  return provider;
}
