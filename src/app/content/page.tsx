import { redirect } from "next/navigation";

export default function ContentRedirectPage() {
  redirect("/analytics?tab=content");
}
