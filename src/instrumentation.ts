/**
 * Next.js server startup hook: runs strict production environment verification
 * before serving requests in production Node.js runtime.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { env, isStrictProductionRuntime } = await import("@/lib/env");

  if (!isStrictProductionRuntime()) return;

  // Access env to guarantee production schema, PostgreSQL URL, auth, and secret
  // validation executed at startup.
  void env.APP_BASE_URL;
}
