import { env } from "@/lib/env";
import { AnthropicProvider } from "@/lib/ai/anthropic-provider";
import { GeminiProvider } from "@/lib/ai/gemini-provider";
import type { AIProvider } from "@/lib/ai/provider";

// Factory reads env.AI_PROVIDER (spec §13/§16) — explicit, not auto-detected
// from whichever key happens to be set. "google" (Gemini) is now the default
// and doesn't require ANTHROPIC_API_KEY; anthropic stays available if
// explicitly selected. Other branches throw a clear error rather than
// silently falling back, per spec §33 "never hide integration errors."
export function getConfiguredProvider(): AIProvider {
  if (env.AI_PROVIDER === "google") {
    if (!env.GEMINI_API_KEY) {
      throw new Error("AI_PROVIDER=google but GEMINI_API_KEY is not set in .env");
    }
    return new GeminiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL);
  }
  if (env.AI_PROVIDER === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) {
      throw new Error("AI_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set in .env");
    }
    return new AnthropicProvider(env.ANTHROPIC_API_KEY);
  }
  throw new Error(`AI_PROVIDER=${env.AI_PROVIDER} has no implementation yet — only "google" and "anthropic" are built.`);
}
