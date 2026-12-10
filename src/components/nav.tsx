"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// ponytail: only nav items with a working page are listed — see spec §27 for
// the full future nav (Audience Insights, Leads, Automations, etc.); add each
// link when its phase actually ships instead of linking to empty pages now.
const LINKS = [
  { href: "/today", label: "Today" },
  { href: "/", label: "Dashboard" },
  { href: "/opportunities", label: "Opportunities" },
  { href: "/studio", label: "Content Studio" },
  { href: "/content", label: "Content" },
  { href: "/comments", label: "Comments" },
  { href: "/leads", label: "Leads" },
  { href: "/accounts", label: "Accounts" },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1 p-4 w-56 border-r shrink-0">
      <div className="font-semibold text-lg px-2 mb-4">Creator OS</div>
      {LINKS.map((link) => {
        const isActive =
          pathname === link.href ||
          (link.href !== "/" && pathname.startsWith(link.href + "/"));
        return (
          <Link
            key={link.href}
            href={link.href}
            className={cn(
              "px-2 py-1.5 rounded-md text-sm hover:bg-accent",
              isActive && "bg-accent font-medium"
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
