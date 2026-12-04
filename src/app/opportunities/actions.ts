"use server";

import { generateVideoRecommendations, type RecommendationsResult } from "@/lib/recommendations/generate-recommendations";

// On-demand/read-only for v1 (no persistence) — triggered explicitly by a
// button click (see recommendations-panel.tsx), never automatically on page
// load, so the ONE Gemini synthesis call only happens when the creator
// actually asks for it.
export async function generateRecommendationsAction(accountId: string): Promise<RecommendationsResult> {
  return generateVideoRecommendations(accountId);
}
