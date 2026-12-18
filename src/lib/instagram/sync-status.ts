export const EXPIRING_SOON_DAYS = 7;
export const EXPIRING_SOON_WINDOW_MS = EXPIRING_SOON_DAYS * 24 * 60 * 60 * 1000;
export const INSTAGRAM_INSIGHTS_SCOPE = "instagram_business_manage_insights";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type EffectiveAccountStatus =
  | "connected"
  | "expiring_soon"
  | "expired"
  | "disconnected"
  | "error";

export type ConnectionIssue =
  | "missing_token"
  | "token_expired"
  | "expiring_soon"
  | "disconnected"
  | "account_error"
  | null;

export interface AccountConnectionInput {
  status: string;
  accessTokenRef: string | null | undefined;
  tokenExpiresAt: Date | string | null | undefined;
}

export interface AccountConnectionHealth {
  effectiveStatus: EffectiveAccountStatus;
  issue: ConnectionIssue;
  hasToken: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  canSync: boolean;
  needsReconnect: boolean;
  tokenExpiresAt: Date | null;
  daysUntilExpiry: number | null;
}

function parseOptionalDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Derives the effective Instagram connection health from persisted status,
 * stored token presence, and token expiration timestamp.
 */
export function evaluateAccountConnectionHealth(
  account: AccountConnectionInput,
  now: Date = new Date()
): AccountConnectionHealth {
  const hasToken = Boolean(account.accessTokenRef && account.accessTokenRef.trim().length > 0);
  const expiresAt = parseOptionalDate(account.tokenExpiresAt);
  const nowMs = now.getTime();
  const expiresMs = expiresAt?.getTime() ?? null;
  const diffMs = expiresMs !== null ? expiresMs - nowMs : null;
  const daysUntilExpiry =
    diffMs === null ? null : diffMs <= 0 ? 0 : Math.ceil(diffMs / MS_PER_DAY);

  const tokenExpiredByTime = diffMs !== null && diffMs <= 0;
  const tokenExpiringSoonByTime =
    diffMs !== null && diffMs > 0 && diffMs <= EXPIRING_SOON_WINDOW_MS;

  if (account.status === "disconnected") {
    return {
      effectiveStatus: "disconnected",
      issue: "disconnected",
      hasToken,
      isExpired: false,
      isExpiringSoon: false,
      canSync: false,
      needsReconnect: true,
      tokenExpiresAt: expiresAt,
      daysUntilExpiry,
    };
  }

  if (account.status === "expired" || (hasToken && tokenExpiredByTime)) {
    return {
      effectiveStatus: "expired",
      issue: "token_expired",
      hasToken,
      isExpired: true,
      isExpiringSoon: false,
      canSync: false,
      needsReconnect: true,
      tokenExpiresAt: expiresAt,
      daysUntilExpiry: daysUntilExpiry === null ? 0 : daysUntilExpiry,
    };
  }

  if (!hasToken) {
    const isErrorStatus = account.status === "error";
    return {
      effectiveStatus: isErrorStatus ? "error" : "disconnected",
      issue: isErrorStatus ? "account_error" : "missing_token",
      hasToken: false,
      isExpired: false,
      isExpiringSoon: false,
      canSync: false,
      needsReconnect: true,
      tokenExpiresAt: expiresAt,
      daysUntilExpiry,
    };
  }

  if (tokenExpiredByTime) {
    return {
      effectiveStatus: "expired",
      issue: "token_expired",
      hasToken,
      isExpired: true,
      isExpiringSoon: false,
      canSync: false,
      needsReconnect: true,
      tokenExpiresAt: expiresAt,
      daysUntilExpiry: 0,
    };
  }

  if (account.status === "error") {
    return {
      effectiveStatus: "error",
      issue: "account_error",
      hasToken: true,
      isExpired: false,
      isExpiringSoon: tokenExpiringSoonByTime,
      canSync: true,
      needsReconnect: true,
      tokenExpiresAt: expiresAt,
      daysUntilExpiry,
    };
  }

  if (tokenExpiringSoonByTime) {
    return {
      effectiveStatus: "expiring_soon",
      issue: "expiring_soon",
      hasToken: true,
      isExpired: false,
      isExpiringSoon: true,
      canSync: true,
      needsReconnect: true,
      tokenExpiresAt: expiresAt,
      daysUntilExpiry,
    };
  }

  const health = {
    effectiveStatus: "connected" as const,
    issue: null,
    hasToken: true,
    isExpired: false,
    isExpiringSoon: false,
    canSync: true,
    needsReconnect: false,
    tokenExpiresAt: expiresAt,
    daysUntilExpiry,
  };
  return health;
}

/**
 * Checks whether an Account's comma-separated `scopes` string explicitly
 * includes `instagram_business_manage_insights` (trimmed, case-insensitive).
 */
export function hasInsightsPermission(scopes: string | null | undefined): boolean {
  if (!scopes) return false;
  return scopes
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean)
    .includes(INSTAGRAM_INSIGHTS_SCOPE);
}

export type InsightsReadinessIssue = ConnectionIssue | "missing_insights_scope";

export interface AccountInsightsHealth extends AccountConnectionHealth {
  hasInsightsPermission: boolean;
  canSyncInsights: boolean;
  insightsIssue: InsightsReadinessIssue;
}

export interface AccountInsightsInput extends AccountConnectionInput {
  scopes?: string | null;
}

/**
 * Combines token/connection health with `instagram_business_manage_insights`
 * scope verification so Insights sync pre-flight can surface permission_missing
 * cleanly without marking valid tokens as expired.
 */
export function evaluateAccountInsightsHealth(
  account: AccountInsightsInput,
  now: Date = new Date()
): AccountInsightsHealth {
  const base = evaluateAccountConnectionHealth(account, now);
  const granted = hasInsightsPermission(account.scopes);
  const canSyncInsights = base.canSync && granted;
  const insightsIssue: InsightsReadinessIssue = !base.canSync
    ? base.issue
    : !granted
      ? "missing_insights_scope"
      : null;

  return {
    ...base,
    hasInsightsPermission: granted,
    canSyncInsights,
    insightsIssue,
  };
}

/**
 * Redacts query-string secrets, API keys, and Bearer tokens before writing sync
 * or AI analysis errors to logs, SyncRun rows, or UI outcomes.
 */
export function sanitizeSyncErrorMessage(message: string): string {
  return message
    .replace(/(client_secret|access_token|code|api_key|key)=[^&\s"']+/gi, "$1=[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{12,}|AQ\.[A-Za-z0-9_-]{12,})\b/g, "[REDACTED_KEY]");
}
