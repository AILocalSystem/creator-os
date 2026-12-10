import { handleInstagramCallback } from "@/lib/social/instagram-oauth";

export async function GET(request: Request) {
  return handleInstagramCallback(request);
}
