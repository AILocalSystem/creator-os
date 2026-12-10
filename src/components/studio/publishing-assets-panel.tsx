"use client";

import { useState } from "react";
import { Check, Copy, Loader2, PencilLine, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { PublishingAssets } from "@/lib/studio/schema";

export interface DraftPublishingAssetsState {
  caption: string;
  alternativeCaption: string;
  primaryCta: string;
  keywordsCsv: string;
  hashtagsCsv: string;
  pinnedComment: string;
}

export function parseCsvTags(csv: string): string[] {
  return csv
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function CopyMiniButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures.
    }
  }

  return (
    <Button type="button" size="xs" variant="ghost" onClick={handleCopy} title={`Copy ${label}`}>
      {copied ? <Check /> : <Copy />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

export function PublishingAssetsPanel({
  savedAssets,
  draftAssets,
  isAssetsDirty,
  hasUnsavedScriptOrBriefChanges,
  hasScriptPackage,
  isRegenerating,
  isBusy,
  onChangeAssets,
  onRegenerateCaption,
}: {
  savedAssets: PublishingAssets | null;
  draftAssets: DraftPublishingAssetsState | null;
  isAssetsDirty: boolean;
  hasUnsavedScriptOrBriefChanges: boolean;
  hasScriptPackage: boolean;
  isRegenerating: boolean;
  isBusy: boolean;
  onChangeAssets: (patch: Partial<DraftPublishingAssetsState>) => void;
  onRegenerateCaption: (opts: { saveFirst: boolean }) => Promise<void>;
}) {
  const [confirmMode, setConfirmMode] = useState<"unsaved_script" | "overwrite_edited" | null>(
    null
  );

  if (!hasScriptPackage || !savedAssets || !draftAssets) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Publishing Assets</CardTitle>
          <CardDescription>
            Generate the Reel script first to unlock caption variants, primary CTA, searchable keywords, hashtags, and pinned comment suggestions.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const parsedKeywords = parseCsvTags(draftAssets.keywordsCsv);
  const parsedHashtags = parseCsvTags(draftAssets.hashtagsCsv);
  const showEditedBadge = isAssetsDirty || savedAssets.source === "edited";
  const hasEditedCaptions =
    draftAssets.caption.trim() !== savedAssets.caption ||
    draftAssets.alternativeCaption.trim() !== savedAssets.alternativeCaption ||
    Boolean(savedAssets.editedFields?.includes("caption")) ||
    Boolean(savedAssets.editedFields?.includes("alternativeCaption")) ||
    (savedAssets.source === "edited" &&
      (!savedAssets.editedFields || savedAssets.editedFields.length === 0));

  async function handleTriggerRegenerate() {
    if (hasUnsavedScriptOrBriefChanges) {
      setConfirmMode("unsaved_script");
      return;
    }
    if (hasEditedCaptions) {
      setConfirmMode("overwrite_edited");
      return;
    }
    await onRegenerateCaption({ saveFirst: false });
  }

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Publishing Assets</CardTitle>
            {showEditedBadge ? (
              <Badge variant="outline">
                <PencilLine />
                Edited
              </Badge>
            ) : (
              <Badge variant="outline">
                <Sparkles />
                AI
              </Badge>
            )}
          </div>

          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={isBusy}
            onClick={handleTriggerRegenerate}
          >
            {isRegenerating ? (
              <>
                <Loader2 className="animate-spin" />
                Regenerating…
              </>
            ) : (
              <>
                <RefreshCw />
                Regenerate Caption
              </>
            )}
          </Button>
        </div>

        <CardDescription>
          Review and refine Instagram captions, keywords, hashtags, and pinned comment.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {confirmMode === "unsaved_script" && (
          <div className="rounded-md border border-amber-400/60 bg-amber-50/70 p-2.5 text-xs text-amber-950 flex flex-col gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <span>
              You have unsaved script or brief edits. Save your draft first so the regenerated captions reflect your latest script?
              {hasEditedCaptions
                ? " Your edited caption or alternative caption will be replaced; CTA, keywords, hashtags, and pinned comment stay intact."
                : " Your CTA, keywords, hashtags, and pinned comment will stay intact."}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="xs"
                disabled={isBusy}
                onClick={async () => {
                  setConfirmMode(null);
                  await onRegenerateCaption({ saveFirst: true });
                }}
              >
                Save Draft &amp; Regenerate Caption
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={isBusy}
                onClick={async () => {
                  setConfirmMode(null);
                  await onRegenerateCaption({ saveFirst: false });
                }}
              >
                Use Last Saved Script
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setConfirmMode(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {confirmMode === "overwrite_edited" && (
          <div className="rounded-md border border-amber-400/60 bg-amber-50/70 p-2.5 text-xs text-amber-950 flex flex-col gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <span>
              Caption or alternative caption has manual edits. Replace them with newly generated AI captions? Your CTA, keywords, hashtags, and pinned comment will stay intact.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="xs"
                disabled={isBusy}
                onClick={async () => {
                  setConfirmMode(null);
                  await onRegenerateCaption({ saveFirst: false });
                }}
              >
                Confirm Regenerate
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setConfirmMode(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="asset-caption" className="text-xs font-medium text-muted-foreground">
              Instagram Caption
            </label>
            <CopyMiniButton value={draftAssets.caption} label="Instagram Caption" />
          </div>
          <Textarea
            id="asset-caption"
            value={draftAssets.caption}
            onChange={(e) => onChangeAssets({ caption: e.target.value })}
            rows={4}
            maxLength={2200}
            disabled={isBusy}
            aria-invalid={draftAssets.caption.trim().length === 0}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="asset-alt-caption" className="text-xs font-medium text-muted-foreground">
              Alternative Caption
            </label>
            <CopyMiniButton value={draftAssets.alternativeCaption} label="Alternative Caption" />
          </div>
          <Textarea
            id="asset-alt-caption"
            value={draftAssets.alternativeCaption}
            onChange={(e) => onChangeAssets({ alternativeCaption: e.target.value })}
            rows={3}
            maxLength={2200}
            disabled={isBusy}
            aria-invalid={draftAssets.alternativeCaption.trim().length === 0}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="asset-primary-cta" className="text-xs font-medium text-muted-foreground">
            Primary CTA
          </label>
          <Input
            id="asset-primary-cta"
            value={draftAssets.primaryCta}
            onChange={(e) => onChangeAssets({ primaryCta: e.target.value })}
            maxLength={300}
            disabled={isBusy}
            aria-invalid={draftAssets.primaryCta.trim().length === 0}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="asset-keywords" className="text-xs font-medium text-muted-foreground">
            Searchable Keywords (comma-separated)
          </label>
          <Input
            id="asset-keywords"
            value={draftAssets.keywordsCsv}
            onChange={(e) => onChangeAssets({ keywordsCsv: e.target.value })}
            placeholder="n8n, whatsapp ai agent, webhook"
            disabled={isBusy}
            aria-invalid={parsedKeywords.length === 0 || parsedKeywords.length > 15}
          />
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {parsedKeywords.map((kw, idx) => (
              <Badge key={`${kw}-${idx}`} variant="secondary">
                {kw}
              </Badge>
            ))}
          </div>
          {(parsedKeywords.length === 0 || parsedKeywords.length > 15) && (
            <span className="text-xs text-destructive">
              Provide 1 to 15 keywords.
            </span>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="asset-hashtags" className="text-xs font-medium text-muted-foreground">
              Relevant Hashtags (comma-separated)
            </label>
            <CopyMiniButton value={parsedHashtags.join(" ")} label="Hashtags" />
          </div>
          <Input
            id="asset-hashtags"
            value={draftAssets.hashtagsCsv}
            onChange={(e) => onChangeAssets({ hashtagsCsv: e.target.value })}
            placeholder="#n8n, #aiagents, #automation"
            disabled={isBusy}
            aria-invalid={parsedHashtags.length === 0 || parsedHashtags.length > 15}
          />
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {parsedHashtags.map((tag, idx) => (
              <Badge key={`${tag}-${idx}`} variant="outline">
                {tag}
              </Badge>
            ))}
          </div>
          {(parsedHashtags.length === 0 || parsedHashtags.length > 15) && (
            <span className="text-xs text-destructive">
              Provide 1 to 15 hashtags.
            </span>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="asset-pinned-comment" className="text-xs font-medium text-muted-foreground">
              Pinned Comment Suggestion
            </label>
            <CopyMiniButton value={draftAssets.pinnedComment} label="Pinned Comment" />
          </div>
          <Textarea
            id="asset-pinned-comment"
            value={draftAssets.pinnedComment}
            onChange={(e) => onChangeAssets({ pinnedComment: e.target.value })}
            rows={2}
            maxLength={500}
            disabled={isBusy}
            aria-invalid={draftAssets.pinnedComment.trim().length === 0}
          />
        </div>
      </CardContent>
    </Card>
  );
}
