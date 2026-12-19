"use client";

import { useState, type ComponentType } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AtSign,
  BarChart3,
  CalendarDays,
  Clapperboard,
  Lightbulb,
  Menu,
  MessageSquare,
  Sun,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface NavLinkItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const LINKS: NavLinkItem[] = [
  { href: "/today", label: "Today", icon: Sun },
  { href: "/opportunities", label: "Ideas", icon: Lightbulb },
  { href: "/studio", label: "Studio", icon: Clapperboard },
  { href: "/studio/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/comments", label: "Comments", icon: MessageSquare },
  { href: "/accounts", label: "Instagram", icon: AtSign },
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

function BrandMark() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="inline-flex size-6 items-center justify-center rounded-md bg-primary text-[11px] font-semibold text-primary-foreground tracking-tight">
        CO
      </span>
      <span className="font-semibold text-base tracking-[-0.02em] text-foreground">
        Creator OS
      </span>
    </div>
  );
}

export function Nav() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <header className="md:hidden sticky top-0 z-30 h-14 border-b border-border bg-sidebar/95 backdrop-blur-sm px-4 shrink-0 flex items-center justify-between gap-3">
        <Link href="/today" className="inline-flex items-center">
          <BrandMark />
        </Link>
        <button
          type="button"
          aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-surface-low"
        >
          {mobileOpen ? <X className="size-4" /> : <Menu className="size-4" />}
        </button>
      </header>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-40 flex">
          <div
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-foreground/25 backdrop-blur-[1px]"
          />
          <aside className="relative z-50 flex h-full w-72 max-w-[82vw] flex-col border-r border-border bg-sidebar px-4 py-5">
            <div className="flex items-center justify-between mb-6 px-2">
              <Link href="/today" onClick={() => setMobileOpen(false)}>
                <BrandMark />
              </Link>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileOpen(false)}
                className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-surface-low"
              >
                <X className="size-4" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {LINKS.map((link) => {
                const isActive = isLinkActive(pathname, link.href);
                const Icon = link.icon;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 min-h-10 px-3 py-2 rounded-lg text-sm transition-colors",
                      isActive
                        ? "bg-card text-foreground font-medium ring-1 ring-border"
                        : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        isActive ? "text-foreground" : "text-muted-foreground"
                      )}
                    />
                    <span>{link.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      <aside className="hidden md:flex md:flex-col md:sticky md:top-0 md:h-screen md:w-56 md:border-r md:border-border md:bg-sidebar md:px-4 md:py-6 md:shrink-0">
        <div className="px-2 mb-6">
          <Link href="/today" className="inline-flex items-center">
            <BrandMark />
          </Link>
        </div>
        <nav aria-label="Primary navigation" className="flex flex-col gap-1">
          {LINKS.map((link) => {
            const isActive = isLinkActive(pathname, link.href);
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "flex items-center gap-2.5 min-h-9 px-2.5 py-1.5 rounded-lg text-sm transition-colors",
                  isActive
                    ? "bg-card text-foreground font-medium ring-1 ring-border"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    isActive ? "text-foreground" : "text-muted-foreground"
                  )}
                />
                <span>{link.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
