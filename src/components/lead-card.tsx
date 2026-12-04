"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { markLeadContacted, dismissLead, generateReplyDraft } from "@/app/today/actions";
import type { ActionCenterData } from "@/lib/action-center/get-action-center-data";

export function LeadCard({ lead }: { lead: ActionCenterData["business"][number] }) {
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <div className="border rounded-md p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="outline">{lead.platform}</Badge>
          <span>{lead.author ?? "unknown"}</span>
          {lead.contentTitle && <span className="truncate max-w-40">on {lead.contentTitle}</span>}
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{lead.intent}</Badge>
          <span className="text-sm font-semibold">{lead.score}</span>
        </div>
      </div>
      <p className="text-sm">{lead.commentText}</p>
      <div className="text-xs text-muted-foreground">
        {lead.confidence !== null && <span>confidence {(lead.confidence * 100).toFixed(0)}% · </span>}
        {lead.recommendedAction}
      </div>
      {draft && (
        <div className="text-sm bg-muted rounded-md p-2 whitespace-pre-wrap">
          <div className="text-xs text-muted-foreground mb-1">Draft (not sent — copy &amp; send yourself):</div>
          {draft}
        </div>
      )}
      <div className="flex gap-2">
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
        <Button size="sm" variant="outline" disabled={pending} onClick={() => startTransition(() => markLeadContacted(lead.id))}>
          Mark Contacted
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => startTransition(() => dismissLead(lead.id))}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}
