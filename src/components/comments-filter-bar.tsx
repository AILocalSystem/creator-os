"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatPlatformLabel } from "@/lib/display";
import { PLATFORMS } from "@/lib/enums";
import { parseCommentStatusFilter, type CommentStatusFilter } from "@/lib/comments/comment-status-filter";

function CommentsFilterForm({
  urlPlatform,
  urlStatus,
  urlQuery,
  onSetParam,
  onClear,
}: {
  urlPlatform: string;
  urlStatus: CommentStatusFilter;
  urlQuery: string;
  onSetParam: (key: string, value: string) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState(urlQuery);
  const hasActiveFilters = Boolean(urlPlatform || urlStatus !== "all" || urlQuery || query.trim());

  return (
    <form
      className="flex flex-wrap gap-3 items-center"
      onSubmit={(e) => {
        e.preventDefault();
        onSetParam("q", query.trim());
      }}
    >
      <Select
        value={urlPlatform || "all"}
        onValueChange={(v) => onSetParam("platform", !v || v === "all" ? "" : v)}
      >
        <SelectTrigger className="w-full sm:w-40">
          <SelectValue placeholder="Platform" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All platforms</SelectItem>
          {PLATFORMS.map((p) => (
            <SelectItem key={p} value={p}>
              {formatPlatformLabel(p) || p}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={urlStatus}
        onValueChange={(v) => onSetParam("status", !v || v === "all" ? "" : v)}
      >
        <SelectTrigger className="w-full sm:w-48">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All statuses</SelectItem>
          <SelectItem value="pending">Pending analysis</SelectItem>
          <SelectItem value="analyzed">Analyzed</SelectItem>
          <SelectItem value="creator_excluded">Your replies (excluded)</SelectItem>
        </SelectContent>
      </Select>
      <Input
        placeholder="Search comment text or author..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full sm:max-w-sm"
      />
      <Button type="submit" size="sm" variant="secondary">
        Search
      </Button>
      {hasActiveFilters && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            setQuery("");
            onClear();
          }}
        >
          Clear
        </Button>
      )}
    </form>
  );
}

export function CommentsFilterBar() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlPlatform = searchParams.get("platform") ?? "";
  const urlStatus = parseCommentStatusFilter(searchParams.get("status"));
  const urlQuery = searchParams.get("q") ?? "";

  function setParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    const qs = params.toString();
    router.push(qs ? `/comments?${qs}` : "/comments");
  }

  return (
    <CommentsFilterForm
      key={urlQuery}
      urlPlatform={urlPlatform}
      urlStatus={urlStatus}
      urlQuery={urlQuery}
      onSetParam={setParam}
      onClear={() => router.push("/comments")}
    />
  );
}
