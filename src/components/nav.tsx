"use client";

import { useState, type ComponentType } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, CalendarDays, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface NavLinkItem {
  href: string;
  label: string;
  icon?: ComponentType<{ className?: string }>;
}

const LINKS: NavLinkItem[] = [
  { href: "/today", label: "Today" },
  { href: "/opportunities", label: "Ideas" },
  { href: "/studio", label: "Studio" },
  { href: "/studio/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/comments", label: "Comments" },
  { href: "/accounts", label: "Instagram" },
];

function isLinkActive(pathname: string, href: string): boolean {
  if (href === "/today") {
    return pathname === "/" || pathname === "/today" || pathname.startsWith("/today/");
  }
  if (href === "/studio") {
    return (
      pathname === "/studio" ||
      (pathname.startsWith("/studio/") &&
        pathname !== "/studio/calendar" &&
        !pathname.startsWith("/studio/calendar/"))
    );
  }
  if (href === "/analytics") {
    return pathname === "/analytics" || pathname.startsWith("/analytics/");
  }
  return pathname === href || pathname.startsWith(href + "/");
}

export function Nav() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <header className="md:hidden border-b bg-card px-4 py-3 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <Link href="/today" className="font-semibold text-base tracking-tight">
            Creator OS
          </Link>
          <button
            type="button"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex items-center justify-center rounded-md border p-1.5 text-sm hover:bg-accent"
          >
            {mobileOpen ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>

        {mobileOpen && (
          <nav aria-label="Mobile navigation" className="mt-3 flex flex-col gap-1 border-t pt-2">
            {LINKS.map((link) => {
              const isActive = isLinkActive(pathname, link.href);
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    "flex items-center gap-2 px-2 py-1.5 rounded-md text-sm hover:bg-accent",
                    isActive && "bg-accent font-medium"
                  )}
                >
                  {Icon && <Icon className="size-4 shrink-0 text-muted-foreground" />}
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      <nav className="hidden md:flex md:flex-col md:gap-1 md:p-4 md:w-56 md:border-r md:shrink-0">
        <div className="font-semibold text-lg px-2 mb-4">Creator OS</div>
        {LINKS.map((link) => {
          const isActive = isLinkActive(pathname, link.href);
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                "flex items-center gap-2 px-2 py-1.5 rounded-md text-sm hover:bg-accent",
                isActive && "bg-accent font-medium"
              )}
            >
              {Icon && <Icon className="size-4 shrink-0 text-muted-foreground" />}
              <span>{link.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
