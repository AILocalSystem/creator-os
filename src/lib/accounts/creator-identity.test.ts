import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isCreatorAudienceMember,
  isCreatorAuthoredInteraction,
  normalizeUsername,
} from "./creator-identity";

test("normalizeUsername trims whitespace, strips leading @, and lowercases", () => {
  assert.equal(normalizeUsername("  @@Example_Creator "), "example_creator");
  assert.equal(normalizeUsername(null), "");
  assert.equal(normalizeUsername(undefined), "");
});

test("matches creator via normalized username even when Meta IDs differ", () => {
  const accounts = [
    {
      platform: "instagram",
      platformAccountId: "20000000000000001",
      username: "example_creator",
    },
  ];

  assert.equal(
    isCreatorAudienceMember(accounts, {
      platform: "instagram",
      platformUserId: "17841400000000001",
      username: "@Example_Creator",
    }),
    true
  );

  assert.equal(
    isCreatorAuthoredInteraction(accounts, {
      platform: "instagram",
      authorExternalId: "17841400000000001",
      authorUsername: "EXAMPLE_CREATOR",
    }),
    true
  );

  // Different platform with same username must not cross-match
  assert.equal(
    isCreatorAuthoredInteraction(accounts, {
      platform: "youtube",
      authorExternalId: "yt-other",
      authorUsername: "example_creator",
    }),
    false
  );
});

test("matches creator via platformAccountId === platformUserId when username is absent", () => {
  const accounts = [
    {
      platform: "youtube",
      platformAccountId: "UC12345",
      username: "creator_channel",
    },
  ];

  assert.equal(
    isCreatorAudienceMember(accounts, {
      platform: "youtube",
      platformUserId: "UC12345",
      username: null,
    }),
    true
  );
});
