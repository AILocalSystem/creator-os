import { handleInstagramConnect } from "@/lib/social/instagram-oauth";

// Redirects to Instagram's authorization screen after canonicalizing the
// origin to APP_BASE_URL. State is stored in an httpOnly cookie — never in
// client JS (spec §4: nothing token-related touches the browser's JS).
export async function GET(request: Request) {
  return handleInstagramConnect(request);
}
