import { env } from "@/lib/env";
import {
  PlatformApiError,
  PlatformAuthError,
  PlatformRateLimitError,
  type NormalizedAccount,
  type NormalizedComment,
  type NormalizedContent,
  type SocialPlatformProvider,
} from "@/lib/social/provider";

// Verified against current Meta docs (Sept 2026), not memory — see chat for
// the specific doc pages checked. "Instagram API with Instagram Login": no
// Facebook Page required, distinct host from the older Facebook-Login flow.
const AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize";
const TOKEN_EXCHANGE_URL = "https://api.instagram.com/oauth/access_token";
const GRAPH_HOST = "https://graph.instagram.com";

interface TokenExchangeResult {
  accessToken: string;
  userId: string;
  /** Comma-separated, Meta-confirmed ACTUAL granted permissions — undefined only if Meta's response ever omits the field. */
  permissions?: string;
}

// Canonicalizes Meta's granted-permissions value into a comma-separated
// string: trims whitespace, drops empties/duplicates, sorts. Accepts BOTH
// shapes Meta is known to use for this kind of field — a comma-separated
// string, or an array of permission strings — rather than assuming one.
// (A real callback attempt threw "raw.split is not a function" here when
// `raw` was previously assumed to always be a string; this is the fix.)
// Returns "" (never throws) for anything else, including malformed input.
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

// Classifies Meta's {error:{code,type,message,...}} shape (spec §18: the UI
// must distinguish auth failure from rate limit from a generic error). Codes
// are long-stable Meta conventions (190 = invalid/expired token, 4/17/32/613 =
// rate limiting), not something that needed live verification. `details` is
// built entirely from Meta's own response body — never from anything we sent
// (no tokens/secrets in it) — so it's safe for diagnostic logging.
async function throwForErrorResponse(res: Response): Promise<never> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const err = (body as { error?: { message?: string; code?: number; type?: string } })?.error;
  const message = err?.message ?? `HTTP ${res.status}`;
  const details = { httpStatus: res.status, metaErrorType: err?.type, metaErrorCode: err?.code, metaErrorMessage: err?.message };
  if (res.status === 401 || err?.code === 190) {
    throw new PlatformAuthError(`Instagram authorization failed or expired: ${message}`, details);
  }
  if (res.status === 429 || err?.code === 4 || err?.code === 17 || err?.code === 32 || err?.code === 613) {
    throw new PlatformRateLimitError(`Instagram API rate limit reached: ${message}`, details);
  }
  throw new PlatformApiError(`Instagram API error: ${message}`, details);
}

export class InstagramProvider implements SocialPlatformProvider {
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

  async exchangeCodeForToken(code: string, redirectUri: string): Promise<TokenExchangeResult> {
    const body = new URLSearchParams({
      client_id: env.INSTAGRAM_APP_ID ?? "",
      client_secret: env.INSTAGRAM_APP_SECRET ?? "",
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code,
    });
    const res = await this.fetchImpl(TOKEN_EXCHANGE_URL, { method: "POST", body });
    if (!res.ok) await throwForErrorResponse(res);
    const json = (await res.json()) as {
      access_token?: string;
      user_id?: string;
      permissions?: unknown;
      data?: { access_token: string; user_id: string; permissions?: unknown }[];
    };
    // Handle both the flat shape and the {data:[...]} shape documented for
    // this flow — defensive, not a guess about which one this app will see.
    // `result` here is the single token record (from inside `data[0]`, or
    // the top-level object if the flat shape is used) — never the raw
    // response object itself. `permissions` is typed `unknown` because its
    // actual runtime shape (string vs string[]) isn't guaranteed; see
    // normalizeScopes for why. This is what we requested vs what was
    // ACTUALLY granted — a user can deselect individual permissions in the
    // consent dialog.
    const result = json.data?.[0] ?? json;
    if (!result.access_token || !result.user_id) throw new PlatformApiError("Instagram token exchange returned no access_token/user_id");
    const normalizedPermissions = normalizeScopes(result.permissions);
    return {
      accessToken: result.access_token,
      userId: result.user_id,
      permissions: normalizedPermissions || undefined,
    };
  }

  async exchangeForLongLivedToken(shortLivedToken: string): Promise<LongLivedTokenResult> {
    const url = new URL(`${GRAPH_HOST}/access_token`);
    url.searchParams.set("grant_type", "ig_exchange_token");
    url.searchParams.set("client_secret", env.INSTAGRAM_APP_SECRET ?? "");
    url.searchParams.set("access_token", shortLivedToken);
    const res = await this.fetchImpl(url.toString());
    if (!res.ok) await throwForErrorResponse(res);
    const json = (await res.json()) as { access_token: string; expires_in: number };
    return { accessToken: json.access_token, expiresInSeconds: json.expires_in };
  }

  async getAccount(accessToken: string): Promise<NormalizedAccount> {
    const url = graphUrl("/me", { fields: "id,username,account_type,name", access_token: accessToken });
    const res = await this.fetchImpl(url);
    if (!res.ok) await throwForErrorResponse(res);
    const json = (await res.json()) as { id: string; username: string; account_type?: string; name?: string };
    return { platformAccountId: json.id, username: json.username, accountType: json.account_type, displayName: json.name };
  }

  async getContent(accessToken: string, limit: number): Promise<NormalizedContent[]> {
    let url = graphUrl("/me/media", {
      fields: "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp,like_count,comments_count",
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
        results.push({
          platformContentId: item.id,
          contentType: item.media_type === "VIDEO" ? "reel" : item.media_type === "CAROUSEL_ALBUM" ? "carousel" : "post",
          caption: item.caption ?? null,
          url: item.permalink ?? null,
          thumbnailUrl: item.thumbnail_url ?? item.media_url ?? null,
          publishedAt: item.timestamp ? new Date(item.timestamp) : null,
          metadata: { likeCount: item.like_count, commentsCount: item.comments_count },
        });
      }
      url = json.paging?.next ?? "";
    }
    return results;
  }

  async getComments(accessToken: string, platformContentId: string, limit: number): Promise<NormalizedComment[]> {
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
        // Never invent missing author info (spec §8) — only what the API returned.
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
}
