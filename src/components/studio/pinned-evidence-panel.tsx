"use client";

import Link from "next/link";
import { Lock, MessageSquareQuote, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SourceRecommendationContext } from "@/lib/studio/schema";
import type { StudioSourceKind } from "@/lib/studio/constants";

function formatCommentAuthor(username: string | null | undefined): string {
  const cleaned = username?.trim().replace(/^@+/, "");
  return cleaned ? `@${cleaned}` : "unknown";
}

export function PinnedEvidencePanel({
  sourceKind,
  sourceContext,
  compact = false,
}: {
  sourceKind: StudioSourceKind;
  sourceContext: SourceRecommendationContext | null;
  compact?: boolean;
}) {
  if (sourceKind !== "recommendation" || !sourceContext) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Audience Evidence</CardTitle>
          <CardDescription>
            Manual topic — no audience demand linked
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>
            This draft was created from a manual topic rather than an analyzed audience demand cluster.
          </p>
          <div>
            <Link href="/opportunities">
              <Button size="sm" variant="outline">
                <Sparkles />
                Browse Audience Demand
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <MessageSquareQuote className="size-4 text-muted-foreground" />
            Pinned Audience Evidence
          </CardTitle>
          <Badge variant="outline" className="text-muted-foreground">
            <Lock />
            Immutable Snapshot
          </Badge>
        </div>
        <CardDescription>
          Captured from Audience Demand at draft creation — never overwritten by script edits.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2 text-xs">
          {sourceContext.demandStrength !== null &&
            sourceContext.demandStrength !== undefined && (
              <Badge variant="outline">
                demand strength {sourceContext.demandStrength}
              </Badge>
            )}
          {sourceContext.businessRelevance !== null &&
            sourceContext.businessRelevance !== undefined && (
              <Badge variant="outline">
                business relevance {sourceContext.businessRelevance}
              </Badge>
            )}
          {sourceContext.sourceDemandKeys.length > 0 && (
            <Badge variant="secondary">
              {sourceContext.sourceDemandKeys.length} demand signal
              {sourceContext.sourceDemandKeys.length === 1 ? "" : "s"}
            </Badge>
          )}
        </div>

        {sourceContext.evidenceBasis && (
          <div className="rounded-md bg-muted p-3 text-sm">
            <div className="text-xs font-medium text-muted-foreground mb-1">
              What the audience evidence shows
            </div>
            <p className="leading-relaxed">{sourceContext.evidenceBasis}</p>
          </div>
        )}

        {sourceContext.whyAudienceWantsIt && (
          <div className="text-sm">
            <div className="text-xs font-medium text-muted-foreground mb-0.5">
              Why the audience wants it
            </div>
            <p className="leading-relaxed">{sourceContext.whyAudienceWantsIt}</p>
          </div>
        )}

        {sourceContext.underlyingProblem && (
          <div className="text-sm">
            <div className="text-xs font-medium text-muted-foreground mb-0.5">
              Underlying problem
            </div>
            <p className="leading-relaxed">{sourceContext.underlyingProblem}</p>
          </div>
        )}

        {(sourceContext.suggestedAngle || sourceContext.suggestedHook) && (
          <div className="flex flex-col gap-2.5 rounded-md border-l-2 border-indigo-600 bg-indigo-50/40 p-3 text-sm dark:border-indigo-400 dark:bg-indigo-950/20">
            <div className="text-xs font-medium text-indigo-900 dark:text-indigo-200">
              Creator OS suggests — angle &amp; hook (creative, not an audience quote)
            </div>
            {sourceContext.suggestedAngle && (
              <div>
                <span className="text-xs text-muted-foreground block">Angle</span>
                <p>{sourceContext.suggestedAngle}</p>
              </div>
            )}
            {sourceContext.suggestedHook && (
              <div>
                <span className="text-xs text-muted-foreground block">Suggested hook</span>
                <p className="italic">&ldquo;{sourceContext.suggestedHook}&rdquo;</p>
              </div>
            )}
          </div>
        )}

        {sourceContext.evidence.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-medium text-muted-foreground">
              Verbatim audience comments ({sourceContext.evidence.length} demand
              {sourceContext.evidence.length === 1 ? "" : "s"})
            </div>
            <div
              className={
                compact
                  ? "flex flex-col gap-2 max-h-64 overflow-y-auto pr-1"
                  : "flex flex-col gap-2 max-h-96 overflow-y-auto pr-1"
              }
            >
              {sourceContext.evidence.map((ev) => (
                <div key={ev.demandLabel} className="rounded-md border p-2.5 text-sm flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{ev.demandLabel}</span>
                    <span>
                      {ev.supportingCommentCount} comments · {ev.uniqueAudienceCount} unique people
                    </span>
                  </div>
                  {ev.representativeComments.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      No sample comments attached.
                    </span>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {ev.representativeComments.map((comment, idx) => (
                        <div
                          key={comment.interactionId ?? `${ev.demandLabel}-${idx}`}
                          className="flex items-start gap-2 text-xs"
                        >
                          <Badge variant="outline" className="shrink-0">
                            {formatCommentAuthor(comment.authorUsername)}
                          </Badge>
                          <span className="leading-relaxed text-foreground">
                            {comment.text}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
