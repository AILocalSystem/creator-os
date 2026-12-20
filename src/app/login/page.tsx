import { redirect } from "next/navigation";
import { getOwnerSession, isOwnerAuthEnforced, sanitizeNextPath } from "@/lib/auth/guard";
import { LoginForm } from "@/components/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage(props: PageProps<"/login">) {
  const searchParams = await props.searchParams;
  const nextRaw = typeof searchParams.next === "string" ? searchParams.next : undefined;
  const nextPath = sanitizeNextPath(nextRaw);

  if (isOwnerAuthEnforced()) {
    const session = await getOwnerSession();
    if (session) {
      redirect(nextPath);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <LoginForm nextPath={nextPath} />
    </main>
  );
}
