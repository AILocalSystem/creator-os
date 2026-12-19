import { test } from "node:test";
import assert from "node:assert/strict";
import { InstagramProvider, parseRateLimitHeaders } from "./instagram-provider";
import {
  PlatformApiError,
  PlatformAuthError,
  PlatformPermissionError,
  PlatformRateLimitError,
} from "./provider";

function fakeResponse(status: number, body: unknown, headersMap: Record<string, string> = {}): Response {
  const headers = new Headers(headersMap);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers,
    json: async () => body,
  } as Response;
}

// A scripted fetch — no network, no real Meta credentials (spec §19).
function fetchQueue(responses: Response[]): typeof fetch {
  const queue = [...responses];
  return (async () => {
    const next = queue.shift();
    if (!next) throw new Error("fetchQueue ran out of responses");
    return next;
  }) as typeof fetch;
}

test("getAccount normalizes the raw /me response", async () => {
  const fetchImpl = fetchQueue([fakeResponse(200, { id: "17841", username: "the.ai.creator", account_type: "BUSINESS", name: "AI Creator" })]);
  const provider = new InstagramProvider(fetchImpl);
  const account = await provider.getAccount("token");
  assert.deepEqual(account, { platformAccountId: "17841", username: "the.ai.creator", accountType: "BUSINESS", displayName: "AI Creator" });
});

test("getContent normalizes media items and maps media_type to contentType", async () => {
  const fetchImpl = fetchQueue([
    fakeResponse(200, {
      data: [
        { id: "m1", media_type: "VIDEO", caption: "hello", permalink: "https://instagram.com/p/m1", timestamp: "2026-01-01T00:00:00+0000" },
        { id: "m2", media_type: "CAROUSEL_ALBUM", caption: "carousel" },
        { id: "m3", media_type: "IMAGE", caption: "post" },
      ],
    }),
  ]);
  const provider = new InstagramProvider(fetchImpl);
  const items = await provider.getContent("token", 10);
  assert.equal(items.length, 3);
  assert.equal(items[0].contentType, "reel");
  assert.equal(items[1].contentType, "carousel");
  assert.equal(items[2].contentType, "post");
  assert.ok(items[0].publishedAt instanceof Date);
});

test("getContent follows pagination until the limit is reached", async () => {
  const fetchImpl = fetchQueue([
    fakeResponse(200, { data: [{ id: "m1", media_type: "IMAGE" }], paging: { next: "https://graph.instagram.com/v26.0/me/media?after=x" } }),
    fakeResponse(200, { data: [{ id: "m2", media_type: "IMAGE" }], paging: { next: "https://graph.instagram.com/v26.0/me/media?after=y" } }),
    fakeResponse(200, { data: [{ id: "m3", media_type: "IMAGE" }] }),
  ]);
  const provider = new InstagramProvider(fetchImpl);
  const items = await provider.getContent("token", 2);
  assert.equal(items.length, 2, "must stop at the requested limit, not exhaust every page");
});

test("getComments never invents author info when the API omits it", async () => {
  const fetchImpl = fetchQueue([fakeResponse(200, { data: [{ id: "c1", text: "nice!" }] })]);
  const provider = new InstagramProvider(fetchImpl);
  const comments = await provider.getComments("token", "m1", 10);
  assert.equal(comments[0].authorExternalId, null);
  assert.equal(comments[0].authorUsername, null);
  assert.equal(comments[0].text, "nice!");
});

test("401 / OAuth error code classifies as PlatformAuthError", async () => {
  const fetchImpl = fetchQueue([fakeResponse(401, { error: { message: "Invalid OAuth access token", code: 190 } })]);
  const provider = new InstagramProvider(fetchImpl);
  await assert.rejects(() => provider.getAccount("token"), PlatformAuthError);
});

test("429 classifies as PlatformRateLimitError", async () => {
  const fetchImpl = fetchQueue([fakeResponse(429, { error: { message: "Too many requests" } })]);
  const provider = new InstagramProvider(fetchImpl);
  await assert.rejects(() => provider.getAccount("token"), PlatformRateLimitError);
});

test("other errors classify as generic PlatformApiError", async () => {
  const fetchImpl = fetchQueue([fakeResponse(500, { error: { message: "Internal error" } })]);
  const provider = new InstagramProvider(fetchImpl);
  await assert.rejects(() => provider.getAccount("token"), PlatformApiError);
});

// exchangeCodeForToken — regression coverage for the real callback failure
// ("raw.split is not a function"): Meta's documented shape is
// {data: [{access_token, user_id, permissions}]}, but `permissions` was
// wrongly assumed to always be a string. These fixtures use the ACTUAL
// documented shape, plus the array-valued variant that triggered the bug.

test("Meta's documented shape: data[0] with permissions as a comma-separated string", async () => {
  const fetchImpl = fetchQueue([
    fakeResponse(200, {
      data: [{ access_token: "short-lived-token", user_id: "17841", permissions: "instagram_business_basic,instagram_business_manage_comments" }],
    }),
  ]);
  const provider = new InstagramProvider(fetchImpl);
  const result = await provider.exchangeCodeForToken("auth-code", "https://example.com/callback");
  assert.equal(result.accessToken, "short-lived-token");
  assert.equal(result.userId, "17841");
  assert.equal(result.permissions, "instagram_business_basic,instagram_business_manage_comments");
});

test("permissions returned as an array of strings does not throw (the actual regression)", async () => {
  const fetchImpl = fetchQueue([
    fakeResponse(200, {
      data: [{ access_token: "short-lived-token", user_id: "17841", permissions: ["instagram_business_basic", "instagram_business_manage_comments"] }],
    }),
  ]);
  const provider = new InstagramProvider(fetchImpl);
  const result = await provider.exchangeCodeForToken("auth-code", "https://example.com/callback");
  assert.equal(result.permissions, "instagram_business_basic,instagram_business_manage_comments");
});

test("permissions normalization: dedupes, trims, and sorts regardless of Meta's ordering", async () => {
  const fetchImpl = fetchQueue([
    fakeResponse(200, {
      data: [{ access_token: "t", user_id: "1", permissions: " instagram_business_manage_comments , instagram_business_basic ,instagram_business_basic" }],
    }),
  ]);
  const provider = new InstagramProvider(fetchImpl);
  const result = await provider.exchangeCodeForToken("auth-code", "https://example.com/callback");
  assert.equal(result.permissions, "instagram_business_basic,instagram_business_manage_comments");
});

test("missing permissions field falls back to undefined, not a crash", async () => {
  const fetchImpl = fetchQueue([fakeResponse(200, { data: [{ access_token: "t", user_id: "1" }] })]);
  const provider = new InstagramProvider(fetchImpl);
  const result = await provider.exchangeCodeForToken("auth-code", "https://example.com/callback");
  assert.equal(result.permissions, undefined);
});

test("malformed permissions (not string or array) never throws — treated as absent", async () => {
  for (const malformed of [123, {}, null, true]) {
    const fetchImpl = fetchQueue([fakeResponse(200, { data: [{ access_token: "t", user_id: "1", permissions: malformed }] })]);
    const provider = new InstagramProvider(fetchImpl);
    const result = await provider.exchangeCodeForToken("auth-code", "https://example.com/callback");
    assert.equal(result.permissions, undefined, `expected undefined for malformed permissions: ${JSON.stringify(malformed)}`);
  }
});

test("also handles the flat (non-data-wrapped) shape defensively", async () => {
  const fetchImpl = fetchQueue([fakeResponse(200, { access_token: "t", user_id: "1", permissions: "instagram_business_basic" })]);
  const provider = new InstagramProvider(fetchImpl);
  const result = await provider.exchangeCodeForToken("auth-code", "https://example.com/callback");
  assert.equal(result.accessToken, "t");
  assert.equal(result.permissions, "instagram_business_basic");
});

test("missing access_token/user_id throws PlatformApiError rather than returning a bad result", async () => {
  const fetchImpl = fetchQueue([fakeResponse(200, { data: [{ permissions: "instagram_business_basic" }] })]);
  const provider = new InstagramProvider(fetchImpl);
  await assert.rejects(() => provider.exchangeCodeForToken("auth-code", "https://example.com/callback"), PlatformApiError);
});

test("getContent requests media_product_type and maps contentType cleanly", async () => {
  const requestedUrls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    requestedUrls.push(String(input));
    return fakeResponse(200, {
      data: [
        { id: "r1", media_type: "VIDEO", media_product_type: "REELS", caption: "reel" },
        { id: "f1", media_type: "IMAGE", media_product_type: "FEED", caption: "feed img" },
        { id: "c1", media_type: "CAROUSEL_ALBUM", media_product_type: "CAROUSEL_ALBUM", caption: "carousel" },
      ],
    });
  }) as typeof fetch;

  const provider = new InstagramProvider(fetchImpl);
  const items = await provider.getContent("secret-tok", 10);
  assert.ok(requestedUrls[0].includes("media_product_type"));
  assert.equal(items[0].contentType, "reel");
  assert.equal(items[0].mediaProductType, "REELS");
  assert.equal(items[1].contentType, "post");
  assert.equal(items[1].mediaProductType, "FEED");
  assert.equal(items[2].contentType, "carousel");
  assert.equal(items[2].mediaProductType, "CAROUSEL_ALBUM");
});

test("parseRateLimitHeaders handles BUC, app usage, throttling threshold, and malformed JSON", () => {
  const normal = parseRateLimitHeaders(
    new Headers({
      "x-app-usage": JSON.stringify({ call_count: 15, total_cputime: 10, total_time: 12 }),
      "x-business-use-case-usage": JSON.stringify({
        "17841": [{ call_count: 42, total_cputime: 20, total_time: 15, estimated_time_to_regain_access: 0 }],
      }),
    })
  );
  assert.equal(normal.usagePercentMax, 42);
  assert.equal(normal.estimatedTimeToRegainAccessMin, 0);
  assert.equal(normal.shouldThrottle, false);

  const high = parseRateLimitHeaders(
    new Headers({
      "x-business-use-case-usage": JSON.stringify({
        "17841": [{ call_count: 85, estimated_time_to_regain_access: 12 }],
      }),
    })
  );
  assert.equal(high.usagePercentMax, 85);
  assert.equal(high.estimatedTimeToRegainAccessMin, 12);
  assert.equal(high.shouldThrottle, true);

  const malformed = parseRateLimitHeaders(new Headers({ "x-app-usage": "{bad" }));
  assert.equal(malformed.usagePercentMax, null);
  assert.equal(malformed.shouldThrottle, false);
});

test("getAccountInsights separates daily time_series reach, follower delta threshold, and total_value period aggregates", async () => {
  const requestedUrls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    requestedUrls.push(url);
    const parsed = new URL(url);
    const metric = parsed.searchParams.get("metric") ?? "";
    const metricType = parsed.searchParams.get("metric_type") ?? "";

    if (parsed.pathname.endsWith("/me")) {
      return fakeResponse(200, { id: "17841", username: "example_creator", followers_count: 84 });
    }
    if (metric.includes("follower_count")) {
      return fakeResponse(400, {
        error: { message: "Not enough data. Requires at least 100 followers.", code: 100 },
      });
    }
    if (metricType === "time_series") {
      assert.equal(metric, "reach", "daily time_series must request reach only");
      return fakeResponse(200, {
        data: [
          {
            name: "reach",
            values: [
              { value: 500, end_time: "2026-11-30T18:30:00+0000" },
              { value: 600, end_time: "2026-12-01T18:30:00+0000" },
            ],
          },
        ],
      });
    }
    if (metricType === "total_value" && metric === "reach") {
      return fakeResponse(200, {
        data: [{ name: "reach", total_value: { value: 920 } }],
      });
    }
    if (metricType === "total_value") {
      return fakeResponse(200, {
        data: [
          { name: "views", total_value: { value: 2400 } },
          { name: "accounts_engaged", total_value: { value: 75 } },
          { name: "total_interactions", total_value: { value: 110 } },
          { name: "profile_links_taps", total_value: { value: 9 } },
        ],
      });
    }
    return fakeResponse(200, { data: [] });
  }) as typeof fetch;

  const provider = new InstagramProvider(fetchImpl);
  const res = await provider.getAccountInsights("super-secret-token", "17841", {
    sinceUnix: Math.floor(new Date("2026-11-29T18:30:00Z").getTime() / 1000),
    untilUnix: Math.floor(new Date("2026-12-01T18:30:00Z").getTime() / 1000),
  });

  assert.equal(res.followerCountTotal, 84);
  assert.equal(res.followerCountStatus, "ok");
  assert.equal(res.metricStatus.follows, "threshold_unmet");
  assert.equal(res.days.length, 2);
  assert.equal(res.days[0].reach, 500);
  assert.equal(res.days[1].reach, 600);
  // Daily views/engaged/interactions must stay null (never filled with period total_value)
  assert.equal(res.days[0].views, null);
  assert.equal(res.days[1].views, null);
  assert.equal(res.days[1].accountsEngaged, null);
  assert.equal(res.days[1].follows, null);
  assert.equal(res.metricStatus.views, undefined, "period metrics must not leak into daily metricStatus");
  assert.equal(res.metricStatus.uniqueReach, undefined, "period uniqueReach must not leak into daily metricStatus");

  assert.ok(res.periodSummary);
  // Period uniqueReach is 920 from total_value, NOT 500 + 600 = 1100
  assert.equal(res.periodSummary!.uniqueReach, 920);
  assert.equal(res.periodSummary!.views, 2400);
  assert.equal(res.periodSummary!.accountsEngaged, 75);
  assert.equal(res.periodSummary!.totalInteractions, 110);
  assert.equal(res.periodSummary!.profileLinksTaps, 9);

  for (const u of requestedUrls) {
    assert.equal(u.includes("impressions"), false);
    assert.equal(u.includes("plays"), false);
  }
  assert.equal(JSON.stringify(res.rawMetadata).includes("super-secret-token"), false);
});

test("getAccountInsights handles partial HTTP 200 responses, bounded individual retries, and explicit missing statuses", async () => {
  const probeCounts = new Map<string, number>();
  const fetchImpl = (async (input: string | URL | Request) => {
    const parsed = new URL(String(input));
    const metric = parsed.searchParams.get("metric") ?? "";
    const metricType = parsed.searchParams.get("metric_type") ?? "";
    probeCounts.set(`${metricType}:${metric}`, (probeCounts.get(`${metricType}:${metric}`) ?? 0) + 1);

    if (parsed.pathname.endsWith("/me")) {
      return fakeResponse(200, { id: "17841", followers_count: 8466 });
    }
    if (metric.includes("follower_count")) {
      return fakeResponse(200, {
        data: [
          {
            name: "follows_and_unfollows",
            values: [{ value: { follows: 3 }, end_time: "2026-12-01T18:30:00+0000" }],
          },
        ],
      });
    }
    if (metricType === "time_series" && metric === "reach") {
      return fakeResponse(200, {
        data: [
          {
            name: "reach",
            values: [{ value: 133, end_time: "2026-12-01T18:30:00+0000" }],
          },
        ],
      });
    }
    // Batched total_value HTTP 200 returns ONLY views, silently omitting accounts_engaged, total_interactions, profile_links_taps
    if (metricType === "total_value" && metric.includes(",")) {
      return fakeResponse(200, {
        data: [{ name: "views", total_value: { value: 4100 } }],
      });
    }
    if (metricType === "total_value" && metric === "accounts_engaged") {
      return fakeResponse(200, {
        data: [{ name: "accounts_engaged", total_value: { value: 220 } }],
      });
    }
    if (metricType === "total_value" && metric === "total_interactions") {
      // Returned in HTTP 200 with null value -> null_pending
      return fakeResponse(200, {
        data: [{ name: "total_interactions", total_value: {} }],
      });
    }
    if (metricType === "total_value" && metric === "profile_links_taps") {
      return fakeResponse(400, {
        error: { message: "(#100) Invalid metric profile_links_taps", code: 100 },
      });
    }
    if (metricType === "total_value" && metric === "reach") {
      // Omitted from HTTP 200
      return fakeResponse(200, { data: [] });
    }
    return fakeResponse(200, { data: [] });
  }) as typeof fetch;

  const provider = new InstagramProvider(fetchImpl);
  const res = await provider.getAccountInsights("top-secret-auth", "17841", {
    sinceUnix: Math.floor(new Date("2026-11-30T18:30:00Z").getTime() / 1000),
    untilUnix: Math.floor(new Date("2026-12-01T18:30:00Z").getTime() / 1000),
  });

  // Each missing metric retried at most once
  assert.equal(probeCounts.get("total_value:accounts_engaged"), 1);
  assert.equal(probeCounts.get("total_value:total_interactions"), 1);
  assert.equal(probeCounts.get("total_value:profile_links_taps"), 1);
  assert.equal(probeCounts.get("total_value:views"), undefined);

  assert.equal(res.days[0].reach, 133);
  assert.equal(res.days[0].views, null);
  assert.equal(res.days[0].follows, 3);
  assert.equal(res.days[0].unfollows, null);
  assert.equal(res.metricStatus.unfollows, "null_pending");

  assert.ok(res.periodSummary);
  assert.equal(res.periodSummary!.views, 4100);
  assert.equal(res.periodSummary!.metricStatus.views, "ok");
  assert.equal(res.periodSummary!.accountsEngaged, 220);
  assert.equal(res.periodSummary!.metricStatus.accountsEngaged, "ok");
  assert.equal(res.periodSummary!.totalInteractions, null);
  assert.equal(res.periodSummary!.metricStatus.totalInteractions, "null_pending");
  assert.equal(res.periodSummary!.profileLinksTaps, null);
  assert.equal(res.periodSummary!.metricStatus.profileLinksTaps, "unsupported");
  assert.equal(res.periodSummary!.uniqueReach, null);
  assert.equal(res.periodSummary!.metricStatus.uniqueReach, "unsupported");
  assert.equal(JSON.stringify(res.rawMetadata).includes("top-secret-auth"), false);
});

test("getMediaInsights queries Reels metrics for REELS, skips ig_reels_* for CAROUSEL_ALBUM, and handles fallback/pending/errors", async () => {
  const requestedUrls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    requestedUrls.push(url);
    if (url.includes("/carousel-1/insights")) {
      assert.equal(url.includes("ig_reels_"), false, "non-Reels must never request ig_reels_* metrics");
      return fakeResponse(200, {
        data: [
          { name: "views", values: [{ value: 0 }] },
          { name: "reach", values: [{ value: 450 }] },
          { name: "saved", values: [{ value: 32 }] },
        ],
      });
    }
    if (url.includes("/reel-fallback/insights") && url.includes("ig_reels_avg_watch_time")) {
      return fakeResponse(400, {
        error: { message: "(#100) Invalid metric ig_reels_avg_watch_time", code: 100 },
      });
    }
    if (url.includes("/reel-fallback/insights")) {
      return fakeResponse(200, {
        data: [
          { name: "views", values: [{ value: 2500 }] },
          { name: "reach", values: [{ value: 1800 }] },
          { name: "likes", values: [{ value: 110 }] },
        ],
      });
    }
    if (url.includes("/reel-pending/insights")) {
      return fakeResponse(200, { data: [] });
    }
    if (url.includes("/reel-perm/insights")) {
      return fakeResponse(403, {
        error: { message: "(#10) Application does not have permission for this action", code: 10 },
      });
    }
    return fakeResponse(404, {
      error: { message: "Unsupported get request. Object with ID 'gone-1' does not exist", code: 100 },
    });
  }) as typeof fetch;

  const provider = new InstagramProvider(fetchImpl);

  const carousel = await provider.getMediaInsights("tok-secret", "carousel-1", {
    mediaProductType: "CAROUSEL_ALBUM",
    mediaType: "CAROUSEL_ALBUM",
  });
  assert.equal(carousel.views, 0, "explicit 0 must stay 0");
  assert.equal(carousel.metricStatus.views, "ok");
  assert.equal(carousel.saves, 32);
  assert.equal(carousel.avgWatchTimeMs, null);
  assert.equal(carousel.metricStatus.avgWatchTimeMs, "unsupported");

  const reelFallback = await provider.getMediaInsights("tok-secret", "reel-fallback", {
    mediaProductType: "REELS",
    mediaType: "VIDEO",
  });
  assert.equal(reelFallback.views, 2500);
  assert.equal(reelFallback.metricStatus.avgWatchTimeMs, "unsupported");
  assert.equal(reelFallback.comments, null);

  const pending = await provider.getMediaInsights("tok-secret", "reel-pending", {
    mediaProductType: "REELS",
  });
  assert.equal(pending.status, "pending_processing");
  assert.equal(pending.views, null);
  assert.equal(pending.metricStatus.views, "null_pending");

  await assert.rejects(
    () => provider.getMediaInsights("tok-secret", "reel-perm", { mediaProductType: "REELS" }),
    PlatformPermissionError
  );

  const unavailable = await provider.getMediaInsights("tok-secret", "gone-1", {
    mediaProductType: "REELS",
  });
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.views, null);

  for (const u of requestedUrls) {
    assert.equal(u.includes("clips_replays_count"), false);
    assert.equal(u.includes("ig_reels_aggregated_all_plays_count"), false);
  }
});
