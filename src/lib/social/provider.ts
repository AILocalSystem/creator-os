import type { MetricStatusCode } from "@/lib/analytics/metrics";

// Generic social-platform data contracts (spec §5 of the Instagram phase).
// Only the three methods that actually generalize across platforms — OAuth
// flows differ too much per platform (Instagram vs YouTube vs LinkedIn) to
// force into one shape, so connect/token logic stays provider-specific.
export interface NormalizedAccount {
  platformAccountId: string;
  username: string;
  accountType?: string | null;
  displayName?: string | null;
}

export interface NormalizedContent {
  platformContentId: string;
  contentType: string;
  mediaProductType?: string | null;
  title?: string | null;
  caption?: string | null;
  url?: string | null;
  thumbnailUrl?: string | null;
  publishedAt?: Date | null;
  metadata?: Record<string, unknown>;
}

export interface NormalizedComment {
  externalId: string;
  authorExternalId?: string | null;
  authorUsername?: string | null;
  authorName?: string | null;
  text: string;
  publishedAt?: Date | null;
  likeCount?: number;
  rawMetadata?: Record<string, unknown>;
}

export interface RateLimitUsageSummary {
  usagePercentMax: number | null;
  estimatedTimeToRegainAccessMin: number | null;
  shouldThrottle: boolean;
}

export interface NormalizedAccountInsightsDay {
  periodDateKey: string; // "YYYY-MM-DD" in Asia/Kolkata
  periodStart: Date;
  periodEnd: Date;
  views: number | null;
  reach: number | null;
  accountsEngaged: number | null;
  totalInteractions: number | null;
  profileViews: number | null;
  profileLinksTaps: number | null;
  follows: number | null;
  unfollows: number | null;
  metricStatus: Record<string, MetricStatusCode>;
}

export interface NormalizedAccountPeriodSummary {
  periodDateKeyStart: string; // "YYYY-MM-DD" in Asia/Kolkata
  periodDateKeyEnd: string; // "YYYY-MM-DD" in Asia/Kolkata
  periodStart: Date;
  periodEnd: Date;
  uniqueReach: number | null;
  views: number | null;
  accountsEngaged: number | null;
  totalInteractions: number | null;
  profileViews: number | null;
  profileLinksTaps: number | null;
  metricStatus: Record<string, MetricStatusCode>;
}

export interface NormalizedAccountInsightsResult {
  apiVersion: string;
  followerCountTotal: number | null;
  followerCountStatus: MetricStatusCode;
  days: NormalizedAccountInsightsDay[];
  periodSummary: NormalizedAccountPeriodSummary | null;
  metricStatus: Record<string, MetricStatusCode>;
  rateLimit: RateLimitUsageSummary;
  rawMetadata: Record<string, unknown>;
}

export interface NormalizedMediaInsightsResult {
  platformMediaId: string;
  apiVersion: string;
  status: "ok" | "partial" | "pending_processing" | "unavailable";
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  totalInteractions: number | null;
  avgWatchTimeMs: number | null;
  totalWatchTimeMs: number | null;
  profileVisits: number | null;
  followsGained: number | null;
  metricStatus: Record<string, MetricStatusCode>;
  rateLimit: RateLimitUsageSummary;
  errorMessage?: string | null;
  rawMetadata: Record<string, unknown>;
}

export interface InsightsProvider {
  getAccountInsights(
    accessToken: string,
    igUserId: string,
    options: {
      sinceUnix: number;
      untilUnix: number;
      includeFollowerDelta?: boolean;
      includePeriodTotals?: boolean;
    }
  ): Promise<NormalizedAccountInsightsResult>;
  getMediaInsights(
    accessToken: string,
    platformMediaId: string,
    options: { mediaProductType?: string | null; mediaType?: string | null }
  ): Promise<NormalizedMediaInsightsResult>;
}

export interface SocialPlatformProvider {
  getAccount(accessToken: string): Promise<NormalizedAccount>;
  getContent(accessToken: string, limit: number): Promise<NormalizedContent[]>;
  getComments(accessToken: string, platformContentId: string, limit: number): Promise<NormalizedComment[]>;
}

export type PlatformErrorClassification =
  | "auth"
  | "rate_limit"
  | "missing_permission"
  | "unsupported_metric"
  | "unavailable_media"
  | "threshold_unmet"
  | "api_error";

// Optional structured detail carried on the errors below — populated from
// Meta's own error response body (never from tokens/secrets we sent), so
// diagnostic logging can report status/type/code without re-parsing a
// message string. Additive only; existing `.message` behavior is unchanged.
export interface PlatformErrorDetails {
  httpStatus?: number;
  metaErrorType?: string;
  metaErrorCode?: number;
  metaErrorSubcode?: number;
  metaErrorMessage?: string;
  classification?: PlatformErrorClassification;
}

// Provider-agnostic errors (spec §18 of the Instagram phase: the UI must
// distinguish auth failure / rate limit / generic API error) — mirrors
// QuotaExceededError's pattern in src/lib/ai/provider.ts.
export class PlatformAuthError extends Error {
  details?: PlatformErrorDetails;
  constructor(message = "Platform authorization failed or expired", details?: PlatformErrorDetails) {
    super(message);
    this.name = "PlatformAuthError";
    this.details = details;
  }
}

export class PlatformRateLimitError extends Error {
  details?: PlatformErrorDetails;
  constructor(message = "Platform API rate limit reached", details?: PlatformErrorDetails) {
    super(message);
    this.name = "PlatformRateLimitError";
    this.details = details;
  }
}

export class PlatformApiError extends Error {
  details?: PlatformErrorDetails;
  constructor(message = "Platform API request failed", details?: PlatformErrorDetails) {
    super(message);
    this.name = "PlatformApiError";
    this.details = details;
  }
}

export class PlatformPermissionError extends PlatformApiError {
  constructor(message = "Platform API permission is missing or denied", details?: PlatformErrorDetails) {
    super(message, { ...details, classification: "missing_permission" });
    this.name = "PlatformPermissionError";
  }
}
