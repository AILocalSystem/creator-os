"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PLATFORMS } from "@/lib/enums";

function CommentsFilterForm({
  urlPlatform,
  urlQuery,
  onSetParam,
  onClear,
}: {
  urlPlatform: string;
  urlQuery: string;
  onSetParam: (key: string, value: string) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState(urlQuery);
  const hasActiveFilters = Boolean(urlPlatform || urlQuery || query.trim());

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
        <SelectTrigger className="w-40">
          <SelectValue placeholder="Platform" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All platforms</SelectItem>
          {PLATFORMS.map((p) => (
            <SelectItem key={p} value={p}>
              {p}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        placeholder="Search comment text or author..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="max-w-sm"
      />
      <Button type="submit" size="sm" variant="secondary">
        Search
      </Button>
      {hasActiveFilters && (
        <Button type="button" size="sm" variant="ghost" onClick={onClear}>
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
      urlQuery={urlQuery}
      onSetParam={setParam}
      onClear={() => router.push("/comments")}
    />
  );
}
