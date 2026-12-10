import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { DATA_MODE_COOKIE, resolveDataMode, type ResolvedDataScope } from "@/lib/accounts/account-mode";

export interface ServerAccountRecord {
  id: string;
  platform: string;
  platformAccountId: string;
  username: string;
  displayName: string | null;
  accountType: string | null;
  status: string;
  accessTokenRef: string | null;
  scopes: string | null;
  tokenExpiresAt: Date | null;
  createdAt: Date;
}

async function readRequestedDataModeCookie(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    return cookieStore.get(DATA_MODE_COOKIE)?.value ?? null;
  } catch {
    // No Next.js request store when invoked directly in unit tests.
    return null;
  }
}

export async function getServerDataScope(
  overrideMode?: string | null
): Promise<ResolvedDataScope<ServerAccountRecord>> {
  const [accounts, cookieMode] = await Promise.all([
    db.account.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        platform: true,
        platformAccountId: true,
        username: true,
        displayName: true,
        accountType: true,
        status: true,
        accessTokenRef: true,
        scopes: true,
        tokenExpiresAt: true,
        createdAt: true,
      },
    }),
    overrideMode !== undefined ? Promise.resolve(null) : readRequestedDataModeCookie(),
  ]);

  const requestedMode = overrideMode ?? cookieMode;
  return resolveDataMode(accounts, requestedMode);
}
