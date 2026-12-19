import { env } from "@/lib/env";
import { toZonedDateKey } from "@/lib/calendar/timezone";
import type { MetricStatusCode } from "@/lib/analytics/metrics";
import {
  PlatformApiError,
  PlatformAuthError,
  PlatformPermissionError,
  PlatformRateLimitError,
  type InsightsProvider,
  type NormalizedAccount,
  type NormalizedAccountInsightsDay,
  type NormalizedAccountInsightsResult,
  type NormalizedComment,
  type NormalizedContent,
  type NormalizedMediaInsightsResult,
  type PlatformErrorClassification,
  type PlatformErrorDetails,
  type RateLimitUsageSummary,
  type SocialPlatformProvider,
} from "@/lib/social/provider";

// Verified against current Meta docs (Dec 2026).
// "Instagram API with Instagram Login": no Facebook Page required.
const AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize";
const TOKEN_EXCHANGE_URL = "https://api.instagram.com/oauth/access_token";
const GRAPH_HOST = "https://graph.instagram.com";

const UNIVERSAL_MEDIA_METRICS = [
  "views",
  "reach",
  "likes",
  "comments",
  "shares",
  "saved",
  "total_interactions",
] as const;

const REEL_ONLY_METRICS = [
  "ig_reels_avg_watch_time",
  "ig_reels_video_view_total_time",
] as const;

const ACCOUNT_DAILY_TIME_SERIES_METRICS = ["reach"] as const;
const ACCOUNT_PERIOD_ENGAGEMENT_METRICS = [
  "views",
  "accounts_engaged",
  "total_interactions",
  "profile_links_taps",
] as const;
const ACCOUNT_FOLLOWER_METRICS = ["follower_count", "follows_and_unfollows"] as const;

const MAX_ACCOUNT_INSIGHTS_WINDOW_SEC = 30 * 24 * 60 * 60;

interface TokenExchangeResult {
  accessToken: string;
  userId: string;
  /** Comma-separated, Meta-confirmed ACTUAL granted permissions — undefined only if Meta's response ever omits the field. */
  permissions?: string;
}

function normalizeScopes(raw: unknown): string {
  const list = Array.isArray(raw)
    ? raw.map((item) => String(item).trim())
    : typeof raw === "string"
      ? raw.split(",").map((item) => item.trim())
      : [];
  return [...new Set(list.filter(Boolean))].sort().join(",");
}

interface LongLivedTokenResult {
  accessToken: string;
  expiresInSeconds: number;
}

function graphUrl(path: string, params: Record<string, string>): string {
  const url = new URL(`${GRAPH_HOST}/${env.INSTAGRAM_API_VERSION}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

function sanitizeMessage(message: string): string {
  return message
    .replace(/(client_secret|access_token|code|api_key|key)=[^&\s"']+/gi, "$1=[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]");
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Safely parses `x-business-use-case-usage` and `x-app-usage` Meta response headers
 * without throwing on malformed payloads or missing headers.
 */
export function parseRateLimitHeaders(
  headers: Pick<Headers, "get"> | null | undefined
): RateLimitUsageSummary {
  if (!headers || typeof headers.get !== "function") {
    return {
      usagePercentMax: null,
      estimatedTimeToRegainAccessMin: null,
      shouldThrottle: false,
    };
  }

  let maxPercent: number | null = null;
  let maxWaitMin: number | null = null;

  const recordUsageEntry = (entry: unknown) => {
    if (!entry || typeof entry !== "object") return;
    const obj = entry as Record<string, unknown>;
    for (const key of ["call_count", "total_cputime", "total_time"]) {
      const val = toFiniteNumber(obj[key]);
      if (val !== null) {
        maxPercent = maxPercent === null ? val : Math.max(maxPercent, val);
      }
    }
    const wait = toFiniteNumber(obj.estimated_time_to_regain_access);
    if (wait !== null) {
      maxWaitMin = maxWaitMin === null ? wait : Math.max(maxWaitMin, wait);
    }
  };

  const rawAppUsage = headers.get("x-app-usage");
  if (rawAppUsage) {
    try {
      recordUsageEntry(JSON.parse(rawAppUsage));
    } catch {
      // Ignore malformed usage header
    }
  }

  const rawBucUsage = headers.get("x-business-use-case-usage");
  if (rawBucUsage) {
    try {
      const parsed = JSON.parse(rawBucUsage) as unknown;
      if (parsed && typeof parsed === "object") {
        for (const list of Object.values(parsed as Record<string, unknown>)) {
          if (Array.isArray(list)) {
            for (const item of list) {
              recordUsageEntry(item);
            }
          }
        }
      }
    } catch {
      // Ignore malformed BUC header
    }
  }

  const shouldThrottle =
    (maxPercent !== null && maxPercent >= 80) ||
    (maxWaitMin !== null && maxWaitMin > 0);

  return {
    usagePercentMax: maxPercent,
    estimatedTimeToRegainAccessMin: maxWaitMin,
    shouldThrottle,
  };
}

function mergeRateLimits(
  a: RateLimitUsageSummary,
  b: RateLimitUsageSummary
): RateLimitUsageSummary {
  const usagePercentMax =
    a.usagePercentMax === null
      ? b.usagePercentMax
      : b.usagePercentMax === null
        ? a.usagePercentMax
        : Math.max(a.usagePercentMax, b.usagePercentMax);
  const estimatedTimeToRegainAccessMin =
    a.estimatedTimeToRegainAccessMin === null
      ? b.estimatedTimeToRegainAccessMin
      : b.estimatedTimeToRegainAccessMin === null
        ? a.estimatedTimeToRegainAccessMin
        : Math.max(a.estimatedTimeToRegainAccessMin, b.estimatedTimeToRegainAccessMin);
  return {
    usagePercentMax,
    estimatedTimeToRegainAccessMin,
    shouldThrottle: a.shouldThrottle || b.shouldThrottle,
  };
}

export function classifyMetaApiError(
  httpStatus: number,
  err: {
    message?: string;
    code?: number;
    error_subcode?: number;
    type?: string;
  } | null | undefined
): PlatformErrorClassification {
  const code = err?.code;
  const message = err?.message ?? "";

  if (httpStatus === 401 || code === 190) {
    return "auth";
  }
  if (
    httpStatus === 429 ||
    code === 4 ||
    code === 17 ||
    code === 32 ||
    code === 613 ||
    code === 80002
  ) {
    return "rate_limit";
  }
  if (
    httpStatus === 403 ||
    code === 10 ||
    code === 200 ||
    /permission|instagram_business_manage_insights|not authorized/i.test(message)
  ) {
    return "missing_permission";
  }
  if (
    /100 followers|not enough|minimum.*followers|threshold/i.test(message)
  ) {
    return "threshold_unmet";
  }
  if (
    code === 100 &&
    /metric|must be one of|invalid parameter|incompatible|not supported|time_series|total_value/i.test(
      message
    )
  ) {
    return "unsupported_metric";
  }
  if (
    httpStatus === 404 ||
    /does not exist|unsupported get request|cannot be loaded|deleted|unavailable|before.*2024|retention/i.test(
      message
    )
  ) {
    return "unavailable_media";
  }
  return "api_error";
}

// Classifies Meta's {error:{code,type,message,...}} shape. `details` is
// built entirely from Meta's own sanitized response body — never from
// tokens/secrets we sent.
async function throwForErrorResponse(res: Response): Promise<never> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const err = (
    body as {
      error?: {
        message?: string;
        code?: number;
        error_subcode?: number;
        type?: string;
      };
    }
  )?.error;
  const rawMessage = err?.message ?? `HTTP ${res.status}`;
  const message = sanitizeMessage(rawMessage);
  const classification = classifyMetaApiError(res.status, err);
  const details: PlatformErrorDetails = {
    httpStatus: res.status,
    metaErrorType: err?.type,
    metaErrorCode: err?.code,
    metaErrorSubcode: err?.error_subcode,
    metaErrorMessage: err?.message ? sanitizeMessage(err.message) : undefined,
    classification,
  };

  if (classification === "auth") {
    throw new PlatformAuthError(
      `Instagram authorization failed or expired: ${message}`,
      details
    );
  }
  if (classification === "rate_limit") {
    throw new PlatformRateLimitError(
      `Instagram API rate limit reached: ${message}`,
      details
    );
  }
  if (classification === "missing_permission") {
    throw new PlatformPermissionError(
      `Instagram permission missing or denied: ${message}`,
      details
    );
  }
  throw new PlatformApiError(`Instagram API error: ${message}`, details);
}

interface RawInsightMetricItem {
  name: string;
  period?: string;
  values?: Array<{ value: unknown; end_time?: string }>;
  total_value?: { value?: unknown };
}

function extractNumericInsightValue(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    // Some Meta metrics return an object breakdown map if broken down; sum numeric leaves if present
    const values = Object.values(raw as Record<string, unknown>).filter(
      (v): v is number => typeof v === "number" && Number.isFinite(v)
    );
    if (values.length > 0) {
      return Math.round(values.reduce((acc, n) => acc + n, 0));
    }
  }
  return null;
}

function extractFollowsAndUnfollows(raw: unknown): {
  follows: number | null;
  unfollows: number | null;
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { follows: null, unfollows: null };
  }
  const obj = raw as Record<string, unknown>;
  const follows = toFiniteNumber(obj.follows ?? obj.follow ?? obj.gained);
  const unfollows = toFiniteNumber(obj.unfollows ?? obj.unfollow ?? obj.lost);
  return {
    follows: follows !== null ? Math.round(follows) : null,
    unfollows: unfollows !== null ? Math.round(unfollows) : null,
  };
}

function createEmptyDayBucket(
  periodDateKey: string,
  periodStart: Date,
  periodEnd: Date
): NormalizedAccountInsightsDay {
  return {
    periodDateKey,
    periodStart,
    periodEnd,
    views: null,
    reach: null,
    accountsEngaged: null,
    totalInteractions: null,
    profileViews: null,
    profileLinksTaps: null,
    follows: null,
    unfollows: null,
    metricStatus: {},
  };
}

function classifyPeriodMetricError(err: unknown): MetricStatusCode {
  if (
    err instanceof PlatformAuthError ||
    err instanceof PlatformRateLimitError ||
    err instanceof PlatformPermissionError
  ) {
    throw err;
  }
  if (err instanceof PlatformApiError) {
    const cls = err.details?.classification;
    if (cls === "threshold_unmet") return "threshold_unmet";
    if (cls === "unsupported_metric") return "unsupported";
    if (cls === "unavailable_media") return "retention_expired";
  }
  return "error";
}

function mapPeriodSummaryMetricKey(apiName: string):
  | "uniqueReach"
  | "views"
  | "accountsEngaged"
  | "totalInteractions"
  | "profileViews"
  | "profileLinksTaps"
  | null {
  switch (apiName) {
    case "reach":
      return "uniqueReach";
    case "views":
      return "views";
    case "accounts_engaged":
      return "accountsEngaged";
    case "total_interactions":
      return "totalInteractions";
    case "profile_views":
      return "profileViews";
    case "profile_links_taps":
      return "profileLinksTaps";
    default:
      return null;
  }
}

export class InstagramProvider
  implements SocialPlatformProvider, InsightsProvider
{
  constructor(private fetchImpl: typeof fetch = fetch) {}

  getAuthorizationUrl(redirectUri: string, state: string): string {
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set("client_id", env.INSTAGRAM_APP_ID ?? "");
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", env.INSTAGRAM_SCOPES);
    url.searchParams.set("state", state);
    return url.toString();
  }

  async exchangeCodeForToken(
    code: string,
    redirectUri: string
  ): Promise<TokenExchangeResult> {
    const body = new URLSearchParams({
      client_id: env.INSTAGRAM_APP_ID ?? "",
      client_secret: env.INSTAGRAM_APP_SECRET ?? "",
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code,
    });
    const res = await this.fetchImpl(TOKEN_EXCHANGE_URL, {
      method: "POST",
      body,
    });
    if (!res.ok) await throwForErrorResponse(res);
    const json = (await res.json()) as {
      access_token?: string;
      user_id?: string;
      permissions?: unknown;
      data?: {
        access_token: string;
        user_id: string;
        permissions?: unknown;
      }[];
    };
    const result = json.data?.[0] ?? json;
    if (!result.access_token || !result.user_id) {
      throw new PlatformApiError(
        "Instagram token exchange returned no access_token/user_id"
      );
    }
    const normalizedPermissions = normalizeScopes(result.permissions);
    return {
      accessToken: result.access_token,
      userId: result.user_id,
      permissions: normalizedPermissions || undefined,
    };
  }

  async exchangeForLongLivedToken(
    shortLivedToken: string
  ): Promise<LongLivedTokenResult> {
    const url = new URL(`${GRAPH_HOST}/access_token`);
    url.searchParams.set("grant_type", "ig_exchange_token");
    url.searchParams.set("client_secret", env.INSTAGRAM_APP_SECRET ?? "");
    url.searchParams.set("access_token", shortLivedToken);
    const res = await this.fetchImpl(url.toString());
    if (!res.ok) await throwForErrorResponse(res);
    const json = (await res.json()) as {
      access_token: string;
      expires_in: number;
    };
    return { accessToken: json.access_token, expiresInSeconds: json.expires_in };
  }

  async getAccount(accessToken: string): Promise<NormalizedAccount> {
    const url = graphUrl("/me", {
      fields: "id,username,account_type,name",
      access_token: accessToken,
    });
    const res = await this.fetchImpl(url);
    if (!res.ok) await throwForErrorResponse(res);
    const json = (await res.json()) as {
      id: string;
      username: string;
      account_type?: string;
      name?: string;
    };
    return {
      platformAccountId: json.id,
      username: json.username,
      accountType: json.account_type,
      displayName: json.name,
    };
  }

  async getContent(
    accessToken: string,
    limit: number
  ): Promise<NormalizedContent[]> {
    let url = graphUrl("/me/media", {
      fields:
        "id,caption,media_type,media_product_type,media_url,permalink,thumbnail_url,timestamp,like_count,comments_count",
      limit: String(limit),
      access_token: accessToken,
    });

    const results: NormalizedContent[] = [];
    while (url && results.length < limit) {
      const res = await this.fetchImpl(url);
      if (!res.ok) await throwForErrorResponse(res);
      const json = (await res.json()) as {
        data: {
          id: string;
          caption?: string;
          media_type: string;
          media_product_type?: string;
          media_url?: string;
          permalink?: string;
          thumbnail_url?: string;
          timestamp?: string;
          like_count?: number;
          comments_count?: number;
        }[];
        paging?: { next?: string };
      };
      for (const item of json.data) {
        if (results.length >= limit) break;
        const contentType =
          item.media_type === "CAROUSEL_ALBUM"
            ? "carousel"
            : item.media_product_type === "REELS" || item.media_type === "VIDEO"
              ? "reel"
              : "post";

        results.push({
          platformContentId: item.id,
          contentType,
          mediaProductType: item.media_product_type ?? null,
          caption: item.caption ?? null,
          url: item.permalink ?? null,
          thumbnailUrl: item.thumbnail_url ?? item.media_url ?? null,
          publishedAt: item.timestamp ? new Date(item.timestamp) : null,
          metadata: {
            likeCount: item.like_count,
            commentsCount: item.comments_count,
            mediaType: item.media_type,
            mediaProductType: item.media_product_type ?? null,
          },
        });
      }
      url = json.paging?.next ?? "";
    }
    return results;
  }

  async getComments(
    accessToken: string,
    platformContentId: string,
    limit: number
  ): Promise<NormalizedComment[]> {
    let url = graphUrl(`/${platformContentId}/comments`, {
      fields: "id,text,username,from,timestamp,like_count",
      limit: String(Math.min(limit, 50)),
      access_token: accessToken,
    });

    const results: NormalizedComment[] = [];
    while (url && results.length < limit) {
      const res = await this.fetchImpl(url);
      if (!res.ok) await throwForErrorResponse(res);
      const json = (await res.json()) as {
        data: {
          id: string;
          text: string;
          username?: string;
          from?: { id: string; username?: string };
          timestamp?: string;
          like_count?: number;
        }[];
        paging?: { next?: string };
      };
      for (const item of json.data) {
        if (results.length >= limit) break;
        results.push({
          externalId: item.id,
          authorExternalId: item.from?.id ?? null,
          authorUsername: item.username ?? item.from?.username ?? null,
          authorName: null,
          text: item.text,
          publishedAt: item.timestamp ? new Date(item.timestamp) : null,
          likeCount: item.like_count ?? 0,
          rawMetadata: { from: item.from },
        });
      }
      url = json.paging?.next ?? "";
    }
    return results;
  }

  private async fetchInsightsJson(
    path: string,
    params: Record<string, string>
  ): Promise<{ data: RawInsightMetricItem[]; rateLimit: RateLimitUsageSummary }> {
    const url = graphUrl(path, params);
    const res = await this.fetchImpl(url);
    const rateLimit = parseRateLimitHeaders(res.headers);
    if (!res.ok) {
      await throwForErrorResponse(res);
    }
    const json = (await res.json()) as { data?: RawInsightMetricItem[] };
    return {
      data: Array.isArray(json.data) ? json.data : [],
      rateLimit,
    };
  }

  async getAccountInsights(
    accessToken: string,
    igUserId: string,
    options: {
      sinceUnix: number;
      untilUnix: number;
      includeFollowerDelta?: boolean;
      includePeriodTotals?: boolean;
    }
  ): Promise<NormalizedAccountInsightsResult> {
    let rateLimit: RateLimitUsageSummary = {
      usagePercentMax: null,
      estimatedTimeToRegainAccessMin: null,
      shouldThrottle: false,
    };
    const metricStatus: Record<string, MetricStatusCode> = {};
    const daysMap = new Map<string, NormalizedAccountInsightsDay>();
    const rawMetricsPayloads: Array<{
      windowSince: number;
      windowUntil: number;
      metrics: Array<{ name: string; valuesCount: number; hasTotalValue: boolean }>;
    }> = [];

    const ensureDayBucket = (
      periodDateKey: string,
      periodStart: Date,
      periodEnd: Date
    ): NormalizedAccountInsightsDay => {
      const existing = daysMap.get(periodDateKey);
      if (existing) return existing;
      const created = createEmptyDayBucket(periodDateKey, periodStart, periodEnd);
      daysMap.set(periodDateKey, created);
      return created;
    };

    // Only record true daily `values[]` entries here — never distribute `total_value` into daily buckets.
    const applyDailySeriesItems = (
      items: RawInsightMetricItem[],
      fallbackWindowEnd: Date
    ): Set<string> => {
      const seenWithValues = new Set<string>();
      for (const item of items) {
        if (!Array.isArray(item.values) || item.values.length === 0) continue;
        seenWithValues.add(item.name);
        for (const entry of item.values) {
          const endMs = entry.end_time
            ? new Date(entry.end_time).getTime()
            : fallbackWindowEnd.getTime();
          const safeEnd = Number.isFinite(endMs)
            ? new Date(endMs)
            : fallbackWindowEnd;
          const safeStart = new Date(safeEnd.getTime() - 24 * 60 * 60 * 1000);
          const dateKey = toZonedDateKey(
            new Date(safeEnd.getTime() - 1000),
            "Asia/Kolkata"
          );
          const bucket = ensureDayBucket(dateKey, safeStart, safeEnd);
          assignAccountMetricValue(bucket, item.name, entry.value, metricStatus);
        }
      }
      return seenWithValues;
    };

    // 1. Optional profile followers_count check
    let followerCountTotal: number | null = null;
    let followerCountStatus: MetricStatusCode = "null_pending";
    try {
      const meUrl = graphUrl("/me", {
        fields: "id,username,followers_count,media_count",
        access_token: accessToken,
      });
      const meRes = await this.fetchImpl(meUrl);
      rateLimit = mergeRateLimits(rateLimit, parseRateLimitHeaders(meRes.headers));
      if (!meRes.ok) {
        await throwForErrorResponse(meRes);
      }
      const meJson = (await meRes.json()) as { followers_count?: unknown };
      const parsedFollowers = toFiniteNumber(meJson.followers_count);
      if (parsedFollowers !== null) {
        followerCountTotal = Math.round(parsedFollowers);
        followerCountStatus = "ok";
      } else {
        followerCountStatus = "unsupported";
      }
    } catch (err) {
      if (
        err instanceof PlatformAuthError ||
        err instanceof PlatformRateLimitError ||
        err instanceof PlatformPermissionError
      ) {
        throw err;
      }
      if (
        err instanceof PlatformApiError &&
        err.details?.classification === "unsupported_metric"
      ) {
        followerCountStatus = "unsupported";
      } else {
        followerCountStatus = "error";
      }
    }
    metricStatus.followerCountTotal = followerCountStatus;

    // 2. Chunk lookback window into <= 30-day ranges for daily time_series queries
    const windows: Array<{ since: number; until: number }> = [];
    let cursor = options.sinceUnix;
    while (cursor < options.untilUnix) {
      const next = Math.min(
        options.untilUnix,
        cursor + MAX_ACCOUNT_INSIGHTS_WINDOW_SEC
      );
      windows.push({ since: cursor, until: next });
      cursor = next;
    }
    if (windows.length === 0) {
      windows.push({ since: options.sinceUnix, until: options.untilUnix });
    }

    for (const win of windows) {
      const winEnd = new Date(win.until * 1000);
      const recordedInWindow: Array<{
        name: string;
        valuesCount: number;
        hasTotalValue: boolean;
      }> = [];

      // 2a. Daily reach time series ONLY (never mix total_value metrics into metric_type=time_series)
      try {
        const dailyReachRes = await this.fetchInsightsJson(`/${igUserId}/insights`, {
          metric: ACCOUNT_DAILY_TIME_SERIES_METRICS.join(","),
          period: "day",
          metric_type: "time_series",
          since: String(win.since),
          until: String(win.until),
          access_token: accessToken,
        });
        rateLimit = mergeRateLimits(rateLimit, dailyReachRes.rateLimit);
        const seenDaily = applyDailySeriesItems(dailyReachRes.data, winEnd);
        for (const m of dailyReachRes.data) {
          recordedInWindow.push({
            name: m.name,
            valuesCount: m.values?.length ?? 0,
            hasTotalValue: m.total_value !== undefined,
          });
        }
        if (!seenDaily.has("reach")) {
          const itemExists = dailyReachRes.data.some((d) => d.name === "reach");
          metricStatus.reach =
            metricStatus.reach ?? (itemExists ? "null_pending" : "unsupported");
        }
      } catch (err) {
        const statusCode = classifyPeriodMetricError(err);
        metricStatus.reach = metricStatus.reach ?? statusCode;
      }

      // 2b. Conditional follower delta metrics (`>= 100` followers threshold isolated)
      if (options.includeFollowerDelta !== false) {
        try {
          const followerRes = await this.fetchInsightsJson(
            `/${igUserId}/insights`,
            {
              metric: ACCOUNT_FOLLOWER_METRICS.join(","),
              period: "day",
              metric_type: "time_series",
              since: String(win.since),
              until: String(win.until),
              access_token: accessToken,
            }
          );
          rateLimit = mergeRateLimits(rateLimit, followerRes.rateLimit);
          const seenFollower = applyDailySeriesItems(followerRes.data, winEnd);
          for (const m of followerRes.data) {
            recordedInWindow.push({
              name: m.name,
              valuesCount: m.values?.length ?? 0,
              hasTotalValue: m.total_value !== undefined,
            });
          }
          if (!metricStatus.follows) {
            metricStatus.follows =
              seenFollower.has("follower_count") || seenFollower.has("follows_and_unfollows")
                ? "null_pending"
                : "unsupported";
          }
          if (!metricStatus.unfollows) {
            metricStatus.unfollows = seenFollower.has("follows_and_unfollows")
              ? "null_pending"
              : "unsupported";
          }
        } catch (followerErr) {
          const statusCode = classifyPeriodMetricError(followerErr);
          metricStatus.follows = statusCode;
          metricStatus.unfollows = statusCode;
        }
      }

      rawMetricsPayloads.push({
        windowSince: win.since,
        windowUntil: win.until,
        metrics: recordedInWindow,
      });
    }

    // 3. Period-level aggregates (`metric_type=total_value`) kept strictly separate from daily buckets
    const periodStart = new Date(options.sinceUnix * 1000);
    const periodEnd = new Date(options.untilUnix * 1000);
    const periodDateKeyStart = toZonedDateKey(periodStart, "Asia/Kolkata");
    const periodDateKeyEnd = toZonedDateKey(
      new Date(Math.max(periodStart.getTime(), periodEnd.getTime() - 1000)),
      "Asia/Kolkata"
    );
    const spanSec = options.untilUnix - options.sinceUnix;

    let periodSummary: NormalizedAccountInsightsResult["periodSummary"] = null;
    const periodRawMetadata: Record<string, unknown> = {};

    if (options.includePeriodTotals !== false) {
      const summary = {
        periodDateKeyStart,
        periodDateKeyEnd,
        periodStart,
        periodEnd,
        uniqueReach: null as number | null,
        views: null as number | null,
        accountsEngaged: null as number | null,
        totalInteractions: null as number | null,
        profileViews: null as number | null,
        profileLinksTaps: null as number | null,
        metricStatus: {} as Record<string, MetricStatusCode>,
      };

      if (spanSec > MAX_ACCOUNT_INSIGHTS_WINDOW_SEC) {
        // Never sum multiple 30-day unique reach windows (overlapping viewers).
        for (const key of [
          "uniqueReach",
          "views",
          "accountsEngaged",
          "totalInteractions",
          "profileLinksTaps",
        ]) {
          summary.metricStatus[key] = "unsupported";
        }
        periodRawMetadata.skippedReason = "window_exceeds_30d_limit";
      } else {
        const applyPeriodItem = (item: RawInsightMetricItem) => {
          const targetKey = mapPeriodSummaryMetricKey(item.name);
          if (!targetKey) return;
          const rawVal =
            item.total_value?.value !== undefined
              ? item.total_value.value
              : Array.isArray(item.values) && item.values.length === 1
                ? item.values[0]?.value
                : undefined;
          const numeric = extractNumericInsightValue(rawVal);
          if (numeric === null) {
            summary.metricStatus[targetKey] = "null_pending";
            return;
          }
          summary[targetKey] = numeric;
          summary.metricStatus[targetKey] = "ok";
        };

        // 3a. Period engagement aggregates batch (`views,accounts_engaged,total_interactions,profile_links_taps`)
        const seenInBatch = new Set<string>();
        const batchReturned: Array<{ name: string; hasTotalValue: boolean }> = [];
        try {
          const batchRes = await this.fetchInsightsJson(`/${igUserId}/insights`, {
            metric: ACCOUNT_PERIOD_ENGAGEMENT_METRICS.join(","),
            period: "day",
            metric_type: "total_value",
            since: String(options.sinceUnix),
            until: String(options.untilUnix),
            access_token: accessToken,
          });
          rateLimit = mergeRateLimits(rateLimit, batchRes.rateLimit);
          for (const item of batchRes.data) {
            seenInBatch.add(item.name);
            batchReturned.push({
              name: item.name,
              hasTotalValue: item.total_value?.value !== undefined,
            });
            applyPeriodItem(item);
          }
          periodRawMetadata.engagementBatch = {
            requested: [...ACCOUNT_PERIOD_ENGAGEMENT_METRICS],
            returned: batchReturned,
          };
        } catch (batchErr) {
          const fallbackCode = classifyPeriodMetricError(batchErr);
          periodRawMetadata.engagementBatchError = fallbackCode;
        }

        // Detect omitted metrics from HTTP 200 responses OR failed batch, then retry missing metrics individually (bounded once each)
        const omittedMetrics = ACCOUNT_PERIOD_ENGAGEMENT_METRICS.filter(
          (m) => !seenInBatch.has(m)
        );
        const individualProbes: Array<{ name: string; outcome: string }> = [];
        for (const metricName of omittedMetrics) {
          const targetKey = mapPeriodSummaryMetricKey(metricName)!;
          if (rateLimit.shouldThrottle) {
            summary.metricStatus[targetKey] = "error";
            individualProbes.push({ name: metricName, outcome: "throttled" });
            continue;
          }
          try {
            const singleRes = await this.fetchInsightsJson(`/${igUserId}/insights`, {
              metric: metricName,
              period: "day",
              metric_type: "total_value",
              since: String(options.sinceUnix),
              until: String(options.untilUnix),
              access_token: accessToken,
            });
            rateLimit = mergeRateLimits(rateLimit, singleRes.rateLimit);
            const matched = singleRes.data.find((d) => d.name === metricName);
            if (!matched) {
              summary.metricStatus[targetKey] = "unsupported";
              individualProbes.push({ name: metricName, outcome: "omitted_unsupported" });
            } else {
              applyPeriodItem(matched);
              individualProbes.push({
                name: metricName,
                outcome: summary.metricStatus[targetKey] ?? "ok",
              });
            }
          } catch (singleErr) {
            const statusCode = classifyPeriodMetricError(singleErr);
            summary.metricStatus[targetKey] = statusCode;
            individualProbes.push({ name: metricName, outcome: statusCode });
          }
        }
        if (individualProbes.length > 0) {
          periodRawMetadata.individualProbes = individualProbes;
        }

        // 3b. Separate period-level unique reach request (`reach` with `metric_type=total_value`)
        if (rateLimit.shouldThrottle) {
          summary.metricStatus.uniqueReach = "error";
        } else {
          try {
            const reachTotalRes = await this.fetchInsightsJson(`/${igUserId}/insights`, {
              metric: "reach",
              period: "day",
              metric_type: "total_value",
              since: String(options.sinceUnix),
              until: String(options.untilUnix),
              access_token: accessToken,
            });
            rateLimit = mergeRateLimits(rateLimit, reachTotalRes.rateLimit);
            const reachItem = reachTotalRes.data.find((d) => d.name === "reach");
            if (!reachItem) {
              summary.metricStatus.uniqueReach = "unsupported";
              periodRawMetadata.uniqueReach = { outcome: "omitted_unsupported" };
            } else {
              applyPeriodItem(reachItem);
              periodRawMetadata.uniqueReach = {
                outcome: summary.metricStatus.uniqueReach ?? "ok",
                hasTotalValue: reachItem.total_value?.value !== undefined,
              };
            }
          } catch (reachErr) {
            const statusCode = classifyPeriodMetricError(reachErr);
            summary.metricStatus.uniqueReach = statusCode;
            periodRawMetadata.uniqueReach = { outcome: statusCode };
          }
        }
      }

      periodSummary = summary;
    }

    const days = [...daysMap.values()].sort((a, b) =>
      a.periodDateKey.localeCompare(b.periodDateKey)
    );

    return {
      apiVersion: env.INSTAGRAM_API_VERSION,
      followerCountTotal,
      followerCountStatus,
      days,
      periodSummary,
      metricStatus,
      rateLimit,
      rawMetadata: {
        apiVersion: env.INSTAGRAM_API_VERSION,
        windows: rawMetricsPayloads,
        period: periodRawMetadata,
      },
    };
  }

  async getMediaInsights(
    accessToken: string,
    platformMediaId: string,
    options: { mediaProductType?: string | null; mediaType?: string | null }
  ): Promise<NormalizedMediaInsightsResult> {
    const isReel =
      options.mediaProductType === "REELS" ||
      (!options.mediaProductType &&
        (options.mediaType === "VIDEO" || options.mediaType === "reel"));

    const requestedMetrics: string[] = isReel
      ? [...UNIVERSAL_MEDIA_METRICS, ...REEL_ONLY_METRICS]
      : [...UNIVERSAL_MEDIA_METRICS];

    const metricStatus: Record<string, MetricStatusCode> = {};
    if (!isReel) {
      metricStatus.avgWatchTimeMs = "unsupported";
      metricStatus.totalWatchTimeMs = "unsupported";
    }

    let rateLimit: RateLimitUsageSummary = {
      usagePercentMax: null,
      estimatedTimeToRegainAccessMin: null,
      shouldThrottle: false,
    };

    let items: RawInsightMetricItem[] = [];
    try {
      const res = await this.fetchInsightsJson(`/${platformMediaId}/insights`, {
        metric: requestedMetrics.join(","),
        access_token: accessToken,
      });
      rateLimit = mergeRateLimits(rateLimit, res.rateLimit);
      items = res.data;
    } catch (err) {
      if (
        err instanceof PlatformAuthError ||
        err instanceof PlatformRateLimitError ||
        err instanceof PlatformPermissionError
      ) {
        throw err;
      }

      if (
        err instanceof PlatformApiError &&
        err.details?.classification === "unavailable_media"
      ) {
        return {
          platformMediaId,
          apiVersion: env.INSTAGRAM_API_VERSION,
          status: "unavailable",
          views: null,
          reach: null,
          likes: null,
          comments: null,
          shares: null,
          saves: null,
          totalInteractions: null,
          avgWatchTimeMs: null,
          totalWatchTimeMs: null,
          profileVisits: null,
          followsGained: null,
          metricStatus: {
            views: "retention_expired",
            reach: "retention_expired",
            likes: "retention_expired",
            comments: "retention_expired",
            shares: "retention_expired",
            saves: "retention_expired",
            totalInteractions: "retention_expired",
            avgWatchTimeMs: isReel ? "retention_expired" : "unsupported",
            totalWatchTimeMs: isReel ? "retention_expired" : "unsupported",
          },
          rateLimit,
          errorMessage: sanitizeMessage(err.message),
          rawMetadata: {
            apiVersion: env.INSTAGRAM_API_VERSION,
            unavailable: true,
          },
        };
      }

      if (
        err instanceof PlatformApiError &&
        err.details?.classification === "unsupported_metric"
      ) {
        // Mark Reels-specific metrics unsupported if Reels batch failed and retry universal subset
        if (isReel) {
          metricStatus.avgWatchTimeMs = "unsupported";
          metricStatus.totalWatchTimeMs = "unsupported";
        }
        try {
          const fallbackRes = await this.fetchInsightsJson(
            `/${platformMediaId}/insights`,
            {
              metric: UNIVERSAL_MEDIA_METRICS.join(","),
              access_token: accessToken,
            }
          );
          rateLimit = mergeRateLimits(rateLimit, fallbackRes.rateLimit);
          items = fallbackRes.data;
        } catch (fallbackErr) {
          if (
            fallbackErr instanceof PlatformAuthError ||
            fallbackErr instanceof PlatformRateLimitError ||
            fallbackErr instanceof PlatformPermissionError
          ) {
            throw fallbackErr;
          }
          if (
            fallbackErr instanceof PlatformApiError &&
            fallbackErr.details?.classification === "unsupported_metric"
          ) {
            // Probe universal metrics one by one so 1 unsupported field never drops the rest
            for (const singleMetric of UNIVERSAL_MEDIA_METRICS) {
              try {
                const singleRes = await this.fetchInsightsJson(
                  `/${platformMediaId}/insights`,
                  {
                    metric: singleMetric,
                    access_token: accessToken,
                  }
                );
                rateLimit = mergeRateLimits(rateLimit, singleRes.rateLimit);
                items.push(...singleRes.data);
              } catch (singleErr) {
                if (
                  singleErr instanceof PlatformAuthError ||
                  singleErr instanceof PlatformRateLimitError ||
                  singleErr instanceof PlatformPermissionError
                ) {
                  throw singleErr;
                }
                const mapped = mapMediaApiMetricKey(singleMetric);
                metricStatus[mapped] =
                  singleErr instanceof PlatformApiError &&
                  singleErr.details?.classification === "unsupported_metric"
                    ? "unsupported"
                    : "error";
              }
            }
          } else {
            throw fallbackErr;
          }
        }
      } else {
        throw err;
      }
    }

    const result: NormalizedMediaInsightsResult = {
      platformMediaId,
      apiVersion: env.INSTAGRAM_API_VERSION,
      status: "ok",
      views: null,
      reach: null,
      likes: null,
      comments: null,
      shares: null,
      saves: null,
      totalInteractions: null,
      avgWatchTimeMs: null,
      totalWatchTimeMs: null,
      profileVisits: null,
      followsGained: null,
      metricStatus,
      rateLimit,
      errorMessage: null,
      rawMetadata: {
        apiVersion: env.INSTAGRAM_API_VERSION,
        metrics: items.map((i) => ({
          name: i.name,
          value: i.values?.[0]?.value ?? i.total_value?.value ?? null,
        })),
      },
    };

    if (items.length === 0) {
      result.status = "pending_processing";
      for (const apiKey of requestedMetrics) {
        const mapped = mapMediaApiMetricKey(apiKey);
        if (!result.metricStatus[mapped]) {
          result.metricStatus[mapped] = "null_pending";
        }
      }
      return result;
    }

    for (const item of items) {
      const rawValue = item.values?.[0]?.value ?? item.total_value?.value;
      const numeric = extractNumericInsightValue(rawValue);
      const mappedKey = mapMediaApiMetricKey(item.name);

      if (numeric === null) {
        result.metricStatus[mappedKey] = "null_pending";
        continue;
      }

      result.metricStatus[mappedKey] = "ok";
      switch (mappedKey) {
        case "views":
          result.views = numeric;
          break;
        case "reach":
          result.reach = numeric;
          break;
        case "likes":
          result.likes = numeric;
          break;
        case "comments":
          result.comments = numeric;
          break;
        case "shares":
          result.shares = numeric;
          break;
        case "saves":
          result.saves = numeric;
          break;
        case "totalInteractions":
          result.totalInteractions = numeric;
          break;
        case "avgWatchTimeMs":
          result.avgWatchTimeMs = numeric;
          break;
        case "totalWatchTimeMs":
          result.totalWatchTimeMs = numeric;
          break;
        case "profileVisits":
          result.profileVisits = numeric;
          break;
        case "followsGained":
          result.followsGained = numeric;
          break;
      }
    }

    const hasPendingOrError = Object.values(result.metricStatus).some(
      (s) => s === "null_pending" || s === "error"
    );
    const hasAnyOk = Object.values(result.metricStatus).some((s) => s === "ok");
    if (!hasAnyOk && hasPendingOrError) {
      result.status = "pending_processing";
    } else if (hasPendingOrError || Object.values(result.metricStatus).includes("unsupported")) {
      result.status = hasPendingOrError ? "partial" : "ok";
    }

    return result;
  }
}

function mapMediaApiMetricKey(apiName: string): string {
  switch (apiName) {
    case "saved":
      return "saves";
    case "total_interactions":
      return "totalInteractions";
    case "ig_reels_avg_watch_time":
      return "avgWatchTimeMs";
    case "ig_reels_video_view_total_time":
      return "totalWatchTimeMs";
    case "profile_visits":
      return "profileVisits";
    case "follows":
      return "followsGained";
    default:
      return apiName;
  }
}

function mapAccountApiMetricKey(apiName: string): string {
  switch (apiName) {
    case "accounts_engaged":
      return "accountsEngaged";
    case "total_interactions":
      return "totalInteractions";
    case "profile_views":
      return "profileViews";
    case "profile_links_taps":
      return "profileLinksTaps";
    case "follower_count":
      return "follows";
    default:
      return apiName;
  }
}

function assignAccountMetricValue(
  bucket: NormalizedAccountInsightsDay,
  apiName: string,
  rawValue: unknown,
  overallStatus: Record<string, MetricStatusCode>
) {
  if (apiName === "follows_and_unfollows") {
    const { follows, unfollows } = extractFollowsAndUnfollows(rawValue);
    if (follows !== null) {
      bucket.follows = follows;
      bucket.metricStatus.follows = "ok";
      overallStatus.follows = "ok";
    }
    if (unfollows !== null) {
      bucket.unfollows = unfollows;
      bucket.metricStatus.unfollows = "ok";
      overallStatus.unfollows = "ok";
    }
    return;
  }

  const numeric = extractNumericInsightValue(rawValue);
  const mappedKey = mapAccountApiMetricKey(apiName);
  if (numeric === null) {
    bucket.metricStatus[mappedKey] = "null_pending";
    overallStatus[mappedKey] = overallStatus[mappedKey] ?? "null_pending";
    return;
  }

  bucket.metricStatus[mappedKey] = "ok";
  overallStatus[mappedKey] = "ok";
  switch (apiName) {
    case "views":
      bucket.views = numeric;
      break;
    case "reach":
      bucket.reach = numeric;
      break;
    case "accounts_engaged":
      bucket.accountsEngaged = numeric;
      break;
    case "total_interactions":
      bucket.totalInteractions = numeric;
      break;
    case "profile_views":
      bucket.profileViews = numeric;
      break;
    case "profile_links_taps":
      bucket.profileLinksTaps = numeric;
      break;
    case "follower_count":
      // Only set if follows_and_unfollows didn't already populate follows
      if (bucket.follows === null) {
        bucket.follows = numeric;
      }
      break;
  }
}
