"use client";

import { useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, Clock, Copy, FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SCRIPT_SECTION_LABELS, type ScriptSectionKey } from "@/lib/studio/constants";
import { formatBeatTimeRange, type ScriptPackage } from "@/lib/studio/schema";

function displaySectionLabel(key: ScriptSectionKey, fallbackLabel: string): string {
  if (key === "practical_example") return "Practical Example / Demo";
  return fallbackLabel || SCRIPT_SECTION_LABELS[key];
}

export function BeatSheetPreview({
  scriptPackage,
  targetDurationSec,
}: {
  scriptPackage: ScriptPackage;
  targetDurationSec: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  function buildCopyText(): string {
    return scriptPackage.sections
      .map((section) => {
        const range = formatBeatTimeRange(section.startSec, section.endSec);
        const label = displaySectionLabel(section.key, section.label);
        const note = section.deliveryNotes ? `\n(Visual/Delivery: ${section.deliveryNotes})` : "";
        return `${range} ${label}\n${section.text}${note}`;
      })
      .join("\n\n");
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(buildCopyText());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts; ignore silently.
    }
  }

  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-mono font-medium">
              <Clock className="size-3.5 text-muted-foreground" />
              {scriptPackage.totalDurationSec}s / {targetDurationSec}s target
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-muted-foreground">
              <FileText className="size-3.5" />
              {scriptPackage.wordCount} words
            </span>
            {scriptPackage.durationWarning ? (
              <Badge
                variant="outline"
                className="border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <AlertTriangle />
                Duration drift
              </Badge>
            ) : (
              <Badge variant="outline">Within target pacing</Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" size="xs" variant="outline" onClick={handleCopy}>
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy Full Script"}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? <ChevronUp /> : <ChevronDown />}
              {expanded ? "Hide Full Script Preview" : "Full Script Preview"}
            </Button>
          </div>
        </div>

        {scriptPackage.durationWarning && (
          <p className="rounded-md border border-amber-400/60 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            {scriptPackage.durationWarning}
          </p>
        )}

        {expanded && (
          <div className="rounded-lg border bg-muted/40 p-4 flex flex-col gap-3">
            {scriptPackage.sections.map((section) => (
              <div key={section.key} className="flex flex-col gap-1 border-b pb-3 last:border-b-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-medium text-foreground">
                    {formatBeatTimeRange(section.startSec, section.endSec)}
                  </span>
                  <span className="font-medium text-foreground">
                    {displaySectionLabel(section.key, section.label)}
                  </span>
                  <Badge variant="outline" className="text-[11px]">
                    {section.source === "edited" ? "Edited" : "AI"}
                  </Badge>
                </div>
                <p className="text-sm whitespace-pre-wrap leading-relaxed">{section.text}</p>
                {section.deliveryNotes && (
                  <p className="text-xs text-muted-foreground">
                    Visual / delivery: {section.deliveryNotes}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
