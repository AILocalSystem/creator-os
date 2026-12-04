"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { generateRecommendationsAction } from "@/app/opportunities/actions";
import type { RecommendationsResult } from "@/lib/recommendations/generate-recommendations";

const SKIPPED_REASON_MESSAGE: Record<NonNullable<RecommendationsResult["skippedReason"]>, string> = {
  insufficient_demand_signal: "Not enough distinct, evidence-backed audience demand yet (need at least 3 recurring demands with 2+ comments each).",
  quota_exceeded: "Gemini quota/rate limit was reached — try again shortly.",
  invalid_output: "The AI's output didn't validate even after a retry — try again.",
};

// Explicit on-demand trigger (v1: no persistence) — mirrors the existing
// LeadCard pattern (src/components/lead-card.tsx): a client component
// calling a server action via useTransition, holding the result in local
// state. This keeps the ONE Gemini synthesis call opt-in per click rather
// than firing automatically on every page render.
export function RecommendationsPanel({ accountId, accountUsername }: { accountId: string; accountUsername: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<RecommendationsResult | null>(null);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-muted-foreground">@{accountUsername}</h2>
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => startTransition(async () => setResult(await generateRecommendationsAction(accountId)))}
        >
          {pending ? "Generating…" : "Generate recommendations"}
        </Button>
      </div>

      {result?.skippedReason && (
        <p className="text-sm text-muted-foreground">{SKIPPED_REASON_MESSAGE[result.skippedReason]}</p>
      )}

      {result && !result.skippedReason && result.recommendations.length === 0 && (
        <p className="text-sm text-muted-foreground">No recommendations came back.</p>
      )}

      {result?.recommendations.map((rec, i) => (
        <Card key={`${rec.topic}-${i}`}>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>{rec.topic}</CardTitle>
            <span className="text-2xl font-semibold">{rec.demandStrength}</span>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex gap-2 flex-wrap text-xs">
              <Badge variant="outline">demand strength {rec.demandStrength}</Badge>
              <Badge variant="outline">business relevance {rec.businessRelevance}</Badge>
            </div>
            <div className="text-sm bg-muted rounded-md p-2">
              <div className="text-xs text-muted-foreground mb-0.5">What the audience evidence shows</div>
              {rec.evidenceBasis}
            </div>
            <div className="text-sm">
              <div className="text-xs text-muted-foreground mb-0.5">Why the audience wants it</div>
              {rec.whyAudienceWantsIt}
            </div>
            <div className="text-sm">
              <div className="text-xs text-muted-foreground mb-0.5">Underlying problem</div>
              {rec.underlyingProblem}
            </div>
            <div className="text-sm border-l-2 pl-2">
              <div className="text-xs text-muted-foreground mb-0.5">Creator OS suggests — angle</div>
              {rec.suggestedAngle}
            </div>
            <div className="text-sm border-l-2 pl-2">
              <div className="text-xs text-muted-foreground mb-0.5">Creator OS suggests — hook (creative, not an audience quote)</div>
              &ldquo;{rec.suggestedHook}&rdquo;
            </div>
            <div>
              <div className="text-xs text-muted-foreground mb-1">Evidence ({rec.evidence.length} demand{rec.evidence.length === 1 ? "" : "s"})</div>
              <div className="flex flex-col gap-2">
                {rec.evidence.map((e) => (
                  <div key={e.demandLabel} className="text-sm border rounded-md p-2">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
                      <span className="font-medium text-foreground">{e.demandLabel}</span>
                      <span>
                        {e.supportingCommentCount} comments · {e.uniqueAudienceCount} unique people
                      </span>
                    </div>
                    {e.representativeComments.map((c) => (
                      <div key={c.interactionId} className="flex gap-2">
                        <Badge variant="outline" className="shrink-0">
                          {c.authorUsername ?? "unknown"}
                        </Badge>
                        <span className="truncate">{c.text}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
