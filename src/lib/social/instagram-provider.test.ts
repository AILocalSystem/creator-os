import { test } from "node:test";
import assert from "node:assert/strict";
import { InstagramProvider } from "./instagram-provider";
import { PlatformAuthError, PlatformRateLimitError, PlatformApiError } from "./provider";

function fakeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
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
