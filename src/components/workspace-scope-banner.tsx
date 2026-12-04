import { getServerDataScope } from "@/lib/accounts/server-scope";
import { DataModeSwitcher } from "@/components/data-mode-switcher";

export async function WorkspaceScopeBanner() {
  const scope = await getServerDataScope();

  return (
    <DataModeSwitcher
      mode={scope.mode}
      hasRealAccounts={scope.hasRealAccounts}
      hasDemoAccounts={scope.hasDemoAccounts}
      realUsernames={scope.realAccounts.map((a) => a.username)}
    />
  );
}
