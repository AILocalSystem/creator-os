"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  dismissLead,
  generateReplyDraft,
  markLeadContacted,
  reopenLead,
} from "@/app/today/actions";
import type { ActionCenterData } from "@/lib/action-center/get-action-center-data";
import {
  formatLeadIntentLabel,
  formatLeadStatusLabel,
  formatPlatformLabel,
} from "@/lib/display";

export function LeadCard({ lead }: { lead: ActionCenterData["business"][number] }) {
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const isContacted = lead.status === "contacted";
  const isDismissed = lead.status === "not_relevant" || lead.status === "closed";

  async function handleCopyDraft() {
    if (!draft) return;
    try {
      await navigator.clipboard?.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4 flex flex-col gap-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground min-w-0">
          <Badge variant="outline">
            {formatPlatformLabel(lead.platform) || lead.platform}
          </Badge>
          <span className="font-medium text-foreground">{lead.author ?? "unknown"}</span>
          {lead.contentTitle && (
            <span className="truncate max-w-44 sm:max-w-64">on {lead.contentTitle}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{formatLeadIntentLabel(lead.intent)}</Badge>
          <Badge variant="outline">{formatLeadStatusLabel(lead.status)}</Badge>
          <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
            Priority {lead.score}
          </span>
        </div>
      </div>
      <p className="text-sm leading-relaxed break-words">{lead.commentText}</p>
      <div className="text-xs text-muted-foreground">
        {lead.confidence !== null && (
          <span className="font-mono">Confidence {(lead.confidence * 100).toFixed(0)}% · </span>
        )}
        {lead.recommendedAction}
      </div>
      {draft && (
        <div className="text-sm bg-surface-low border border-border rounded-lg p-3 whitespace-pre-wrap break-words flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Reply draft (not sent — copy &amp; reply yourself)
            </span>
            <Button size="xs" variant="outline" onClick={() => void handleCopyDraft()}>
              {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
              <span>{copied ? "Copied" : "Copy Draft"}</span>
            </Button>
          </div>
          <div>{draft}</div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Link href={`/comments?q=${encodeURIComponent((lead.commentText ?? "").slice(0, 40))}`}>
          <Button size="sm" variant="outline">
            Open
          </Button>
        </Link>
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => startTransition(async () => setDraft(await generateReplyDraft(lead.id)))}
        >
          Generate Reply
        </Button>
        {!isContacted && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => startTransition(() => markLeadContacted(lead.id))}
          >
            Mark Contacted
          </Button>
        )}
        {(isContacted || isDismissed) && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => startTransition(() => reopenLead(lead.id))}
          >
            Reopen
          </Button>
        )}
        {!isDismissed && (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => startTransition(() => dismissLead(lead.id))}
          >
            Dismiss
          </Button>
        )}
      </div>
    </div>
  );
}
