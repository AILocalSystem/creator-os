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

export interface SocialPlatformProvider {
  getAccount(accessToken: string): Promise<NormalizedAccount>;
  getContent(accessToken: string, limit: number): Promise<NormalizedContent[]>;
  getComments(accessToken: string, platformContentId: string, limit: number): Promise<NormalizedComment[]>;
}

// Optional structured detail carried on the errors below — populated from
// Meta's own error response body (never from tokens/secrets we sent), so
// diagnostic logging can report status/type/code without re-parsing a
// message string. Additive only; existing `.message` behavior is unchanged.
export interface PlatformErrorDetails {
  httpStatus?: number;
  metaErrorType?: string;
  metaErrorCode?: number;
  metaErrorMessage?: string;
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
