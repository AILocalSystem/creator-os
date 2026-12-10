"use client";

import { useState } from "react";
import { Loader2, PencilLine, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { type ScriptSectionKey } from "@/lib/studio/constants";
import {
  countSpokenWords,
  formatBeatTimeRange,
  type ScriptSection,
} from "@/lib/studio/schema";

function getSectionDisplayTitle(section: ScriptSection): string {
  if (section.key === "practical_example") {
    return "Practical Example / Demo";
  }
  return section.label;
}

export function ScriptSectionCard({
  section,
  text,
  deliveryNotes,
  isLocallyEdited,
  hasUnsavedChangesAcrossDraft,
  isRegenerating,
  isBusy,
  onChangeText,
  onChangeDeliveryNotes,
  onRegenerateSection,
}: {
  section: ScriptSection;
  text: string;
  deliveryNotes: string;
  isLocallyEdited: boolean;
  hasUnsavedChangesAcrossDraft: boolean;
  isRegenerating: boolean;
  isBusy: boolean;
  onChangeText: (value: string) => void;
  onChangeDeliveryNotes: (value: string) => void;
  onRegenerateSection: (
    sectionKey: ScriptSectionKey,
    instruction: string | undefined,
    opts: { saveFirst: boolean }
  ) => Promise<void>;
}) {
  const [instruction, setInstruction] = useState("");
  const [confirmMode, setConfirmMode] = useState<"unsaved" | "overwrite_edited" | null>(null);

  const wordCount = countSpokenWords(text);
  const durationSec = Math.max(1, section.endSec - section.startSec);
  const showEditedBadge = isLocallyEdited || section.source === "edited";
  const isTextEmpty = text.trim().length === 0;

  async function handleTriggerRegenerate() {
    if (hasUnsavedChangesAcrossDraft) {
      setConfirmMode("unsaved");
      return;
    }
    if (section.source === "edited") {
      setConfirmMode("overwrite_edited");
      return;
    }
    await onRegenerateSection(section.key, instruction.trim() || undefined, {
      saveFirst: false,
    });
  }

  return (
    <Card size="sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="font-mono tabular-nums">
            {formatBeatTimeRange(section.startSec, section.endSec)}
          </Badge>
          <CardTitle className="text-sm font-semibold">
            {getSectionDisplayTitle(section)}
          </CardTitle>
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

        <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
          <span>{durationSec}s</span>
          <span>·</span>
          <span>{wordCount} words</span>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`section-text-${section.key}`}
            className="text-xs font-medium text-muted-foreground"
          >
            Spoken Script
          </label>
          <Textarea
            id={`section-text-${section.key}`}
            value={text}
            onChange={(e) => onChangeText(e.target.value)}
            rows={section.key === "core_explanation" ? 5 : 3}
            maxLength={2000}
            disabled={isBusy}
            aria-invalid={isTextEmpty}
          />
          {isTextEmpty && (
            <span className="text-xs text-destructive">
              Section script text cannot be empty.
            </span>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`section-notes-${section.key}`}
            className="text-xs font-medium text-muted-foreground"
          >
            Visual / Delivery Note
          </label>
          <Input
            id={`section-notes-${section.key}`}
            value={deliveryNotes}
            onChange={(e) => onChangeDeliveryNotes(e.target.value)}
            placeholder="Optional camera framing, screen-share cue, or pacing note…"
            maxLength={300}
            disabled={isBusy}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="Optional AI tweak instruction (e.g., punchier opening)…"
            maxLength={400}
            disabled={isBusy}
            className="flex-1 min-w-48 h-7 text-xs"
          />
          <Button
            type="button"
            size="sm"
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
                Regenerate Section
              </>
            )}
          </Button>
        </div>

        {confirmMode === "unsaved" && (
          <div className="rounded-md border border-amber-400/60 bg-amber-50/70 p-2.5 text-xs text-amber-950 flex flex-col gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <span>
              You have unsaved draft changes. Save your edits first so sibling sections aren&apos;t lost when regenerating this beat.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="xs"
                disabled={isBusy}
                onClick={async () => {
                  setConfirmMode(null);
                  await onRegenerateSection(section.key, instruction.trim() || undefined, {
                    saveFirst: true,
                  });
                }}
              >
                Save Draft &amp; Regenerate Section
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={isBusy}
                onClick={async () => {
                  setConfirmMode(null);
                  await onRegenerateSection(section.key, instruction.trim() || undefined, {
                    saveFirst: false,
                  });
                }}
              >
                Discard Unsaved &amp; Regenerate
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
          <div className="rounded-md border border-amber-400/60 bg-amber-50/70 p-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <span>
              This section has saved manual edits. Replace it with a new AI version?
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                disabled={isBusy}
                onClick={async () => {
                  setConfirmMode(null);
                  await onRegenerateSection(section.key, instruction.trim() || undefined, {
                    saveFirst: false,
                  });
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
      </CardContent>
    </Card>
  );
}
