import type { AIProvider, AnalyzeCommentInput } from "@/lib/ai/provider";

// Shared fake AIProvider for tests that exercise the pipeline around a
// classification result without a live API call — used by analyze-comment
// and multilingual-fixture tests.
export class ScriptedProvider implements AIProvider {
  calls: AnalyzeCommentInput[] = [];
  private responses: unknown[];
  constructor(responses: unknown[]) {
    this.responses = responses;
  }
  async analyzeComment(input: AnalyzeCommentInput) {
    this.calls.push(input);
    const next = this.responses.shift();
    if (next === undefined) throw new Error("ScriptedProvider ran out of responses");
    return next;
  }
}
