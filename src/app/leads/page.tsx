import { redirect } from "next/navigation";

export default function LeadsRedirectPage() {
  redirect("/today?enquiries=all#enquiries");
}
