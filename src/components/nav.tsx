"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AtSign,
  BarChart3,
  CalendarDays,
  Clapperboard,
  Lightbulb,
  LogOut,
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

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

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
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const wasOpenRef = useRef(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setMobileOpen(false);
      router.push("/login");
      router.refresh();
      setSigningOut(false);
    }
  }

  useEffect(() => {
    if (!mobileOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        openButtonRef.current?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
        return;
      }

      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusable = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => el.offsetParent !== null);

      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !drawerRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !drawerRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  if (pathname === "/login") {
    return null;
  }

  return (
    <>
      <header className="md:hidden sticky top-0 z-30 h-14 border-b border-border bg-sidebar/95 backdrop-blur-sm px-4 shrink-0 flex items-center justify-between gap-3">
        <Link
          href="/today"
          className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <BrandMark />
        </Link>
        <button
          ref={openButtonRef}
          type="button"
          aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav-drawer"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-surface-low focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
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
          <aside
            ref={drawerRef}
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation drawer"
            className="relative z-50 flex h-full w-72 max-w-[82vw] flex-col border-r border-border bg-sidebar px-4 py-5"
          >
            <div className="flex items-center justify-between mb-6 px-2">
              <Link
                href="/today"
                onClick={() => setMobileOpen(false)}
                className="rounded-md focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <BrandMark />
              </Link>
              <button
                ref={closeButtonRef}
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileOpen(false)}
                className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-surface-low focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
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
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 min-h-10 px-3 py-2 rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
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
            <div className="mt-auto pt-4 border-t border-border">
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="flex w-full items-center gap-2.5 min-h-10 px-3 py-2 rounded-lg text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <LogOut className="size-4 shrink-0" aria-hidden="true" />
                <span>{signingOut ? "Signing out..." : "Sign out"}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      <aside className="hidden md:flex md:flex-col md:sticky md:top-0 md:h-screen md:w-56 md:border-r md:border-border md:bg-sidebar md:px-4 md:py-6 md:shrink-0">
        <div className="px-2 mb-6">
          <Link
            href="/today"
            className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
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
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 min-h-9 px-2.5 py-1.5 rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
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
        <div className="mt-auto pt-4 border-t border-border">
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="flex w-full items-center gap-2.5 min-h-9 px-2.5 py-1.5 rounded-lg text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <LogOut className="size-4 shrink-0" aria-hidden="true" />
            <span>{signingOut ? "Signing out..." : "Sign out"}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
