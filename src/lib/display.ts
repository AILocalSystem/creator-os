import type { Prisma } from "@prisma/client";

const DEFAULT_MAX_TITLE_LENGTH = 80;

function normalizeText(value: string | null | undefined): string {
  return value ? value.replace(/\s+/g, " ").trim() : "";
}

function truncateText(value: string, maxLength: number): string {
  if (maxLength <= 0 || value.length <= maxLength) return value;
  if (maxLength === 1) return "…";
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Resolves a human-readable label for a Content row, falling back from
 * `title` (YouTube/LinkedIn) to `caption` (Instagram) to `fallback`.
 */
export function getContentTitle(
  content?: { title?: string | null; caption?: string | null } | null,
  options: { maxLength?: number; fallback?: string } = {}
): string {
  const { maxLength = DEFAULT_MAX_TITLE_LENGTH, fallback = "Untitled" } = options;
  const candidate = normalizeText(content?.title) || normalizeText(content?.caption);
  if (!candidate) return fallback;
  return truncateText(candidate, maxLength);
}

/**
 * Resolves an author display label for an Interaction row, falling back from
 * `authorName` to `@authorUsername` (Instagram) to `fallback`.
 */
export function getAuthorDisplay(
  interaction?: { authorName?: string | null; authorUsername?: string | null } | null,
  fallback = "unknown"
): string {
  const name = normalizeText(interaction?.authorName);
  if (name) return name;

  const username = normalizeText(interaction?.authorUsername).replace(/^@+/, "");
  if (username) return `@${username}`;

  return fallback;
}

/**
 * Builds the Prisma `where` filter for `/comments` so search queries match
 * comment text, author display name, and author username/handle.
 */
export function buildCommentSearchWhere(filters: {
  platform?: string;
  q?: string;
  accountIds?: string[];
}): Prisma.InteractionWhereInput {
  const platform = normalizeText(filters.platform);
  const query = normalizeText(filters.q);
  const handleQuery = query.replace(/^@+/, "");

  const orClauses: Prisma.InteractionWhereInput[] = query
    ? [
        { text: { contains: query } },
        { authorName: { contains: query } },
        { authorUsername: { contains: query } },
        ...(handleQuery && handleQuery !== query
          ? [{ authorUsername: { contains: handleQuery } }]
          : []),
      ]
    : [];

  return {
    ...(filters.accountIds ? { accountId: { in: filters.accountIds } } : {}),
    ...(platform ? { platform } : {}),
    ...(orClauses.length > 0 ? { OR: orClauses } : {}),
  };
}

/**
 * Formats an ISO timestamp string or Date into a concise UTC display label.
 */
export function formatUtcTimestamp(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return typeof value === "string" ? value : null;
  return (
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(date) + " UTC"
  );
}
