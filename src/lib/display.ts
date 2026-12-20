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
        { text: { contains: query, mode: "insensitive" } },
        { authorName: { contains: query, mode: "insensitive" } },
        { authorUsername: { contains: query, mode: "insensitive" } },
        ...(handleQuery && handleQuery !== query
          ? [{ authorUsername: { contains: handleQuery, mode: "insensitive" as const } }]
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

/**
 * Formats an ISO timestamp string or Date into Asia/Kolkata (IST) display format.
 */
export function formatIstTimestamp(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return typeof value === "string" ? value : null;
  return (
    new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "Asia/Kolkata",
    }).format(date) + " IST"
  );
}

const LEAD_INTENT_LABELS: Record<string, string> = {
  SERVICE: "Service Inquiry",
  CONSULTING: "Consulting",
  AI_AGENT_BUILD: "AI Agent Build",
  TEACHING: "Teaching",
  TRAINING: "Training",
  WEBINAR: "Webinar",
  COURSE: "Course",
  RESOURCE: "Resource Request",
  COLLABORATION: "Collaboration",
  SPEAKING: "Speaking",
  OTHER: "General Inquiry",
  UNSPECIFIED: "General",
};

const LEAD_STAGE_LABELS: Record<string, string> = {
  discovery: "Exploring",
  interest: "Interested",
  information_request: "Asking Details",
  pricing: "Pricing Inquiry",
  qualification: "Qualifying",
  high_intent: "High Interest",
  follow_up_required: "Needs Follow-up",
  converted: "Converted",
  lost: "Lost",
  not_a_lead: "Not an Enquiry",
};

const LEAD_STATUS_LABELS: Record<string, string> = {
  new: "Needs Reply",
  interested: "Interested",
  contacted: "Contacted",
  qualified: "Qualified",
  proposal: "Proposal Sent",
  client: "Client",
  not_relevant: "Dismissed",
  closed: "Closed",
};

const COMMUNITY_STATE_LABELS: Record<string, string> = {
  returning_engager: "Returning Viewer",
  meaningful_contributor: "Active Contributor",
  superfan: "Superfan",
  expert_or_peer: "Peer / Expert",
  potential_collaborator: "Potential Collaborator",
};

const PRIMARY_CATEGORY_LABELS: Record<string, string> = {
  NEW_VIDEO_IDEA: "Video Idea",
  FOLLOW_UP_QUESTION: "Follow-up Question",
  TOPIC_REQUEST: "Topic Request",
  USE_CASE_REQUEST: "Use Case Request",
  FEATURE_REQUEST: "Feature Request",
  TUTORIAL_REQUEST: "Tutorial Request",
  CONTENT_GAP: "Content Gap",
  BEGINNER_QUESTION: "Beginner Question",
  ADVANCED_QUESTION: "Advanced Question",
  CONFUSION: "Confusion",
  POSITIVE_FEEDBACK: "Positive Feedback",
  NEGATIVE_FEEDBACK: "Negative Feedback",
  TECHNICAL_CORRECTION: "Technical Note",
  DEBATE: "Discussion",
  EXPERIENCE_SHARED: "Shared Experience",
  POTENTIAL_LEAD: "Potential Enquiry",
  BUYING_INTENT: "Buying Interest",
  SERVICE_REQUEST: "Service Request",
  COLLABORATION: "Collaboration",
  RESOURCE_REQUEST: "Resource Request",
  SPAM: "Spam",
  BOT: "Bot",
  IRRELEVANT: "Off-topic",
  ABUSE: "Abuse",
  OTHER: "Other",
};

const PLATFORM_LABELS: Record<string, string> = {
  instagram: "Instagram",
  youtube: "YouTube",
  linkedin: "LinkedIn",
};

function toTitleCaseFromSlug(raw: string): string {
  return raw
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatLeadIntentLabel(intent: string | null | undefined): string {
  const key = normalizeText(intent).toUpperCase();
  if (!key) return "General";
  return LEAD_INTENT_LABELS[key] ?? toTitleCaseFromSlug(key.toLowerCase());
}

export function formatLeadStageLabel(stage: string | null | undefined): string {
  const key = normalizeText(stage).toLowerCase();
  if (!key) return "";
  return LEAD_STAGE_LABELS[key] ?? toTitleCaseFromSlug(key);
}

export function formatLeadStatusLabel(status: string | null | undefined): string {
  const key = normalizeText(status).toLowerCase();
  if (!key) return "Needs Reply";
  return LEAD_STATUS_LABELS[key] ?? toTitleCaseFromSlug(key);
}

export function formatCommunityStateLabel(state: string | null | undefined): string {
  const key = normalizeText(state).toLowerCase();
  if (!key) return "Viewer";
  return COMMUNITY_STATE_LABELS[key] ?? toTitleCaseFromSlug(key);
}

export function formatPrimaryCategoryLabel(category: string | null | undefined): string {
  const key = normalizeText(category).toUpperCase();
  if (!key) return "Comment";
  return PRIMARY_CATEGORY_LABELS[key] ?? toTitleCaseFromSlug(key.toLowerCase());
}

export function formatPlatformLabel(platform: string | null | undefined): string {
  const key = normalizeText(platform).toLowerCase();
  if (!key) return "";
  return PLATFORM_LABELS[key] ?? toTitleCaseFromSlug(key);
}

/**
 * Converts internal `topic:n8n_whatsapp` / `text:template` demand keys into
 * readable creator-facing labels without exposing raw slug prefixes.
 */
export function formatDemandSlugLabel(slug: string | null | undefined): string {
  const trimmed = normalizeText(slug);
  if (!trimmed) return "";
  const withoutPrefix = trimmed.replace(/^(topic|text):/i, "");
  return toTitleCaseFromSlug(withoutPrefix);
}
