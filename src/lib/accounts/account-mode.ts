export type DataMode = "real" | "demo";

export const DATA_MODE_COOKIE = "creator_os_data_mode";

export interface AccountModeRecord {
  id: string;
  platform: string;
  platformAccountId: string;
  username: string;
  displayName?: string | null;
  status: string;
  accessTokenRef?: string | null;
  scopes?: string | null;
  tokenExpiresAt?: Date | string | null;
}

/**
 * Identifies seeded/mock accounts using platformAccountId structure rather
 * than hardcoded usernames. Seeded accounts use `mock-<platform>-account`
 * (`prisma/seed.ts`) and carry no OAuth token/scope metadata.
 */
export function isDemoAccount(
  account: Pick<AccountModeRecord, "platformAccountId" | "accessTokenRef" | "scopes" | "tokenExpiresAt">
): boolean {
  if (account.platformAccountId.startsWith("mock-")) {
    return true;
  }
  return false;
}

export function isRealAccount(
  account: Pick<AccountModeRecord, "platformAccountId" | "accessTokenRef" | "scopes" | "tokenExpiresAt">
): boolean {
  return !isDemoAccount(account);
}

/**
 * A real account counts as active for default mode selection whenever it has
 * not been explicitly disconnected (an expired or error token still represents
 * the creator's real workspace and synced data).
 */
export function hasActiveRealAccount(accounts: readonly AccountModeRecord[]): boolean {
  return accounts.some((account) => isRealAccount(account) && account.status !== "disconnected");
}

export interface ResolvedDataScope<T extends AccountModeRecord = AccountModeRecord> {
  mode: DataMode;
  defaultMode: DataMode;
  hasRealAccounts: boolean;
  hasDemoAccounts: boolean;
  realAccounts: T[];
  demoAccounts: T[];
  scopedAccounts: T[];
  scopedAccountIds: string[];
}

/**
 * Partitions accounts into real vs. demo sets and resolves the active mode.
 * Defaults to `"real"` whenever a non-disconnected real account exists so
 * seeded demo data never silently contaminates real metrics.
 */
export function resolveDataMode<T extends AccountModeRecord>(
  accounts: readonly T[],
  requestedMode?: string | null
): ResolvedDataScope<T> {
  const realAccounts = accounts.filter((a) => isRealAccount(a));
  const demoAccounts = accounts.filter((a) => isDemoAccount(a));
  const hasRealAccounts = realAccounts.length > 0;
  const hasDemoAccounts = demoAccounts.length > 0;
  const defaultMode: DataMode = hasActiveRealAccount(accounts) ? "real" : hasDemoAccounts ? "demo" : "real";

  let mode: DataMode = defaultMode;
  if (requestedMode === "demo" && hasDemoAccounts) {
    mode = "demo";
  } else if (requestedMode === "real" && hasRealAccounts) {
    mode = "real";
  }

  const scopedAccounts = mode === "demo" ? demoAccounts : realAccounts;
  return {
    mode,
    defaultMode,
    hasRealAccounts,
    hasDemoAccounts,
    realAccounts,
    demoAccounts,
    scopedAccounts,
    scopedAccountIds: scopedAccounts.map((a) => a.id),
  };
}
