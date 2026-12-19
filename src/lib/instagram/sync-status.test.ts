import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXPIRING_SOON_DAYS,
  evaluateAccountConnectionHealth,
  evaluateAccountInsightsHealth,
  hasInsightsPermission,
  sanitizeSyncErrorMessage,
} from "./sync-status";

const NOW = new Date("2026-12-04T07:45:00.000Z");

function daysFromNow(days: number): Date {
  return new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000);
}

test("returns connected when token is present and expires after the warning window", () => {
  const health = evaluateAccountConnectionHealth(
    {
      status: "connected",
      accessTokenRef: "enc:valid-token",
      tokenExpiresAt: daysFromNow(EXPIRING_SOON_DAYS + 10),
    },
    NOW
  );

  assert.equal(health.effectiveStatus, "connected");
  assert.equal(health.issue, null);
  assert.equal(health.hasToken, true);
  assert.equal(health.isExpired, false);
  assert.equal(health.isExpiringSoon, false);
  assert.equal(health.canSync, true);
  assert.equal(health.needsReconnect, false);
  assert.equal(health.daysUntilExpiry, EXPIRING_SOON_DAYS + 10);
});

test("returns expiring_soon when token expires within 7 days", () => {
  const health = evaluateAccountConnectionHealth(
    {
      status: "connected",
      accessTokenRef: "enc:valid-token",
      tokenExpiresAt: daysFromNow(3),
    },
    NOW
  );

  assert.equal(health.effectiveStatus, "expiring_soon");
  assert.equal(health.issue, "expiring_soon");
  assert.equal(health.isExpired, false);
  assert.equal(health.isExpiringSoon, true);
  assert.equal(health.canSync, true);
  assert.equal(health.needsReconnect, true);
  assert.equal(health.daysUntilExpiry, 3);
});

test("returns expired when tokenExpiresAt is in the past even if stored status is connected", () => {
  const health = evaluateAccountConnectionHealth(
    {
      status: "connected",
      accessTokenRef: "enc:stale-token",
      tokenExpiresAt: new Date("2026-11-19T09:18:19.151Z"),
    },
    NOW
  );

  assert.equal(health.effectiveStatus, "expired");
  assert.equal(health.issue, "token_expired");
  assert.equal(health.isExpired, true);
  assert.equal(health.canSync, false);
  assert.equal(health.needsReconnect, true);
  assert.equal(health.daysUntilExpiry, 0);
});

test("returns expired when tokenExpiresAt equals now", () => {
  const health = evaluateAccountConnectionHealth(
    {
      status: "connected",
      accessTokenRef: "enc:edge-token",
      tokenExpiresAt: NOW,
    },
    NOW
  );

  assert.equal(health.effectiveStatus, "expired");
  assert.equal(health.isExpired, true);
  assert.equal(health.canSync, false);
});

test("returns expired when stored status is already expired", () => {
  const health = evaluateAccountConnectionHealth(
    {
      status: "expired",
      accessTokenRef: "enc:old-token",
      tokenExpiresAt: null,
    },
    NOW
  );

  assert.equal(health.effectiveStatus, "expired");
  assert.equal(health.isExpired, true);
  assert.equal(health.canSync, false);
  assert.equal(health.needsReconnect, true);
});

test("returns disconnected when status is disconnected or token is missing", () => {
  const explicitDisconnected = evaluateAccountConnectionHealth(
    {
      status: "disconnected",
      accessTokenRef: null,
      tokenExpiresAt: null,
    },
    NOW
  );
  assert.equal(explicitDisconnected.effectiveStatus, "disconnected");
  assert.equal(explicitDisconnected.issue, "disconnected");
  assert.equal(explicitDisconnected.canSync, false);
  assert.equal(explicitDisconnected.needsReconnect, true);

  const missingToken = evaluateAccountConnectionHealth(
    {
      status: "connected",
      accessTokenRef: null,
      tokenExpiresAt: null,
    },
    NOW
  );
  assert.equal(missingToken.effectiveStatus, "disconnected");
  assert.equal(missingToken.issue, "missing_token");
  assert.equal(missingToken.hasToken, false);
  assert.equal(missingToken.canSync, false);
  assert.equal(missingToken.needsReconnect, true);
});

test("returns error when stored status is error and token is valid", () => {
  const health = evaluateAccountConnectionHealth(
    {
      status: "error",
      accessTokenRef: "enc:valid-token",
      tokenExpiresAt: daysFromNow(30),
    },
    NOW
  );

  assert.equal(health.effectiveStatus, "error");
  assert.equal(health.issue, "account_error");
  assert.equal(health.canSync, true);
  assert.equal(health.needsReconnect, true);
});

test("sanitizeSyncErrorMessage redacts query secrets, API keys, and Bearer tokens", () => {
  const raw =
    "fetch failed for https://graph.instagram.com/v26.0/me?access_token=secret123&client_secret=abc&key=AIzaSyTestKey1234567890 and Authorization: Bearer tok_xyz_99 and sk-ant-secret1234567890";
  const sanitized = sanitizeSyncErrorMessage(raw);

  assert.equal(sanitized.includes("secret123"), false);
  assert.equal(sanitized.includes("abc"), false);
  assert.equal(sanitized.includes("tok_xyz_99"), false);
  assert.equal(sanitized.includes("AIzaSyTestKey1234567890"), false);
  assert.equal(sanitized.includes("sk-ant-secret1234567890"), false);
  assert.match(sanitized, /access_token=\[REDACTED\]/);
  assert.match(sanitized, /client_secret=\[REDACTED\]/);
  assert.match(sanitized, /key=\[REDACTED\]/);
  assert.match(sanitized, /Bearer \[REDACTED\]/);
});

test("hasInsightsPermission validates exact comma-separated instagram_business_manage_insights token", () => {
  assert.equal(hasInsightsPermission(null), false);
  assert.equal(hasInsightsPermission(undefined), false);
  assert.equal(hasInsightsPermission(""), false);
  assert.equal(hasInsightsPermission("instagram_business_basic,instagram_business_manage_comments"), false);
  assert.equal(hasInsightsPermission("instagram_manage_insights"), false);
  assert.equal(hasInsightsPermission("instagram_business_manage_insights_extra"), false);
  assert.equal(
    hasInsightsPermission("instagram_business_basic, instagram_business_manage_insights , instagram_business_manage_comments"),
    true
  );
  assert.equal(
    hasInsightsPermission("INSTAGRAM_BUSINESS_MANAGE_INSIGHTS"),
    true
  );
});

test("evaluateAccountInsightsHealth separates missing insights scope from expired token", () => {
  const missingScope = evaluateAccountInsightsHealth(
    {
      status: "connected",
      accessTokenRef: "enc:valid",
      tokenExpiresAt: daysFromNow(30),
      scopes: "instagram_business_basic,instagram_business_manage_comments",
    },
    NOW
  );
  assert.equal(missingScope.canSync, true);
  assert.equal(missingScope.hasInsightsPermission, false);
  assert.equal(missingScope.canSyncInsights, false);
  assert.equal(missingScope.insightsIssue, "missing_insights_scope");

  const ready = evaluateAccountInsightsHealth(
    {
      status: "connected",
      accessTokenRef: "enc:valid",
      tokenExpiresAt: daysFromNow(30),
      scopes: "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_insights",
    },
    NOW
  );
  assert.equal(ready.canSyncInsights, true);
  assert.equal(ready.insightsIssue, null);
});
