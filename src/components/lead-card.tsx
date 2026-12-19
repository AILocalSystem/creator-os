"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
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
  const isContacted = lead.status === "contacted";
  const isDismissed = lead.status === "not_relevant" || lead.status === "closed";

  return (
    <div className="border rounded-md p-3 flex flex-col gap-2 min-w-0">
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
          <span className="text-xs font-semibold tabular-nums">
            Priority {lead.score}
          </span>
        </div>
      </div>
      <p className="text-sm break-words">{lead.commentText}</p>
      <div className="text-xs text-muted-foreground">
        {lead.confidence !== null && (
          <span>Confidence {(lead.confidence * 100).toFixed(0)}% · </span>
        )}
        {lead.recommendedAction}
      </div>
      {draft && (
        <div className="text-sm bg-muted rounded-md p-2.5 whitespace-pre-wrap break-words">
          <div className="text-xs text-muted-foreground mb-1">
            Reply draft (not sent — copy &amp; reply yourself):
          </div>
          {draft}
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
