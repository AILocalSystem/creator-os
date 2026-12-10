export interface CreatorAccountIdentity {
  platform: string;
  platformAccountId: string;
  username: string;
}

export interface CreatorCandidateIdentity {
  platform: string;
  platformUserId?: string | null;
  username?: string | null;
}

/**
 * Normalizes a social handle/username for reliable cross-endpoint matching
 * (trims whitespace, strips leading `@`, and lowercases).
 */
export function normalizeUsername(value: string | null | undefined): string {
  return value ? value.trim().replace(/^@+/, "").toLowerCase() : "";
}

function normalizePlatform(value: string | null | undefined): string {
  return value ? value.trim().toLowerCase() : "";
}

/**
 * Checks whether a candidate identity (AudienceMember or Interaction author)
 * matches a specific creator Account on the same platform.
 *
 * Uses BOTH `platformAccountId === platformUserId` (seeded / same-ID platforms)
 * AND normalized username comparison, because Instagram Login `/me` returns a
 * different `Account.platformAccountId` than comment `from.id`.
 */
export function isCreatorAccountMatch(
  account: CreatorAccountIdentity,
  candidate: CreatorCandidateIdentity
): boolean {
  if (normalizePlatform(account.platform) !== normalizePlatform(candidate.platform)) {
    return false;
  }

  const accountExternalId = account.platformAccountId.trim();
  const candidateExternalId = candidate.platformUserId?.trim() ?? "";
  if (accountExternalId && candidateExternalId && accountExternalId === candidateExternalId) {
    return true;
  }

  const accountUsername = normalizeUsername(account.username);
  const candidateUsername = normalizeUsername(candidate.username);
  if (accountUsername && candidateUsername && accountUsername === candidateUsername) {
    return true;
  }

  return false;
}

export function isCreatorIdentity(
  accounts: readonly CreatorAccountIdentity[],
  candidate: CreatorCandidateIdentity
): boolean {
  return accounts.some((account) => isCreatorAccountMatch(account, candidate));
}

export function isCreatorAudienceMember(
  accounts: readonly CreatorAccountIdentity[],
  member: { platform: string; platformUserId: string; username?: string | null }
): boolean {
  return isCreatorIdentity(accounts, {
    platform: member.platform,
    platformUserId: member.platformUserId,
    username: member.username,
  });
}

export function isCreatorAuthoredInteraction(
  accounts: readonly CreatorAccountIdentity[],
  interaction: { platform: string; authorExternalId?: string | null; authorUsername?: string | null }
): boolean {
  return isCreatorIdentity(accounts, {
    platform: interaction.platform,
    platformUserId: interaction.authorExternalId,
    username: interaction.authorUsername,
  });
}
