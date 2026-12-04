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

export async function getServerDataScope(
  overrideMode?: string | null
): Promise<ResolvedDataScope<ServerAccountRecord>> {
  const [accounts, cookieStore] = await Promise.all([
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
    cookies(),
  ]);

  const requestedMode = overrideMode ?? cookieStore.get(DATA_MODE_COOKIE)?.value ?? null;
  return resolveDataMode(accounts, requestedMode);
}
