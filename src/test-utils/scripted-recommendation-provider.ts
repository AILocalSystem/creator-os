import type { RecommendationSynthesisProvider } from "@/lib/recommendations/provider";

// Fake RecommendationSynthesisProvider for tests — mirrors
// scripted-provider.ts's shape but is a separate file so it never touches
// the comment-analysis pipeline's shared test double.
export class ScriptedRecommendationProvider implements RecommendationSynthesisProvider {
  calls: Array<{ systemInstruction: string; userMessage: string }> = [];
  private responses: unknown[];
  constructor(responses: unknown[]) {
    this.responses = responses;
  }
  async synthesizeRecommendations(systemInstruction: string, userMessage: string) {
    this.calls.push({ systemInstruction, userMessage });
    const next = this.responses.shift();
    if (next === undefined) throw new Error("ScriptedRecommendationProvider ran out of responses");
    return next;
  }
}
