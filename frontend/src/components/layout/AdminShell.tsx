"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  Blocks,
  BookOpen,
  ChevronDown,
  Clapperboard,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  Server,
  Settings,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";

type IconType = React.ComponentType<{ className?: string }>;

type SubNavItem = {
  href: string;
  label: string;
  icon: IconType;
  matchPrefix?: boolean;
  external?: boolean;
};

type ServiceGroup = {
  id: string;
  label: string;
  icon: IconType;
  items: SubNavItem[];
};

const PRIMARY_LINKS: SubNavItem[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/services", label: "All Services", icon: Blocks },
];

const SERVICE_GROUPS: ServiceGroup[] = [
  {
    id: "tunnel",
    label: "NekoTunnel",
    icon: Radio,
    items: [
      {
        href: "/admin/tunnel/slots",
        label: "Tunnel Slots",
        icon: Server,
        matchPrefix: true,
      },
      {
        href: "/admin/tunnel/accounts",
        label: "Railway CLI",
        icon: Cloud,
        matchPrefix: true,
      },
      {
        href: "/admin/tunnel/users",
        label: "User Tokens",
        icon: KeyRound,
        matchPrefix: true,
      },
      {
        href: "/admin/tunnel/sessions",
        label: "Sessions",
        icon: Activity,
        matchPrefix: true,
      },
      {
        href: "/admin/services/tunnel",
        label: "Limits & Toggle",
        icon: SlidersHorizontal,
      },
      {
        href: "/admin/docs",
        label: "Docs & Guide",
        icon: BookOpen,
      },
    ],
  },
  {
    id: "fb-downloader",
    label: "FB Downloader",
    icon: Download,
    items: [
      {
        href: "/admin/services/fb-downloader#settings",
        label: "Settings & API Key",
        icon: SlidersHorizontal,
      },
      {
        href: "/admin/services/fb-downloader#logs",
        label: "Request Logs",
        icon: FileText,
      },
      {
        href: "/tools/fb-downloader",
        label: "Open Public Page",
        icon: ExternalLink,
        external: true,
      },
    ],
  },
  {
    id: "ig-downloader",
    label: "IG Downloader",
    icon: Clapperboard,
    items: [
      {
        href: "/admin/services/ig-downloader#settings",
        label: "Settings & API Key",
        icon: SlidersHorizontal,
      },
      {
        href: "/admin/services/ig-downloader#logs",
        label: "Request Logs",
        icon: FileText,
      },
      {
        href: "/tools/ig-downloader",
        label: "Open Public Page",
        icon: ExternalLink,
        external: true,
      },
    ],
  },
];

const SYSTEM_LINKS: SubNavItem[] = [
  {
    href: "/admin/settings",
    label: "Admin Settings",
    icon: Settings,
    matchPrefix: true,
  },
];

function splitHref(href: string): { path: string; hash: string } {
  const idx = href.indexOf("#");
  if (idx === -1) return { path: href, hash: "" };
  return { path: href.slice(0, idx), hash: href.slice(idx) };
}

function isItemActive(pathname: string, currentHash: string, item: SubNavItem): boolean {
  if (item.external) return false;
  const { path, hash } = splitHref(item.href);
  const pathMatch = item.matchPrefix
    ? pathname === path || pathname.startsWith(`${path}/`)
    : pathname === path;

  if (!pathMatch) return false;
  if (!hash) return true;
  if (hash === "#settings") {
    return currentHash === "" || currentHash === "#settings";
  }
  return currentHash === hash;
}

function findActiveGroupId(pathname: string): string | null {
  for (const group of SERVICE_GROUPS) {
    if (
      group.items.some((item) => {
        if (item.external) return false;
        const { path } = splitHref(item.href);
        return item.matchPrefix
          ? pathname === path || pathname.startsWith(`${path}/`)
          : pathname === path;
      })
    ) {
      return group.id;
    }
  }
  return null;
}

export function AdminShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [checkedAuth, setCheckedAuth] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [currentHash, setCurrentHash] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const activeGroup = findActiveGroupId(pathname);
    return {
      tunnel: activeGroup === null || activeGroup === "tunnel",
      "fb-downloader": activeGroup === "fb-downloader",
      "ig-downloader": activeGroup === "ig-downloader",
    };
  });

  useEffect(() => {
    let active = true;
    fetch("/api/admin/me", { credentials: "same-origin" })
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          router.replace("/admin/login");
        } else {
          setCheckedAuth(true);
        }
      })
      .catch(() => {
        if (active) router.replace("/admin/login");
      });
    return () => {
      active = false;
    };
  }, [router]);

  // Track URL hash for active sub-button highlight
  useEffect(() => {
    const syncHash = () => setCurrentHash(window.location.hash || "");
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [pathname]);

  // Auto-expand the active service group and close mobile drawer on route change
  useEffect(() => {
    const activeGroup = findActiveGroupId(pathname);
    if (activeGroup) {
      setOpenGroups((prev) => (prev[activeGroup] ? prev : { ...prev, [activeGroup]: true }));
    }
    setDrawerOpen(false);
  }, [pathname]);

  // Escape key and body scroll lock for mobile drawer
  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen]);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleLinkClick = (href: string) => {
    const { hash } = splitHref(href);
    setCurrentHash(hash);
    setDrawerOpen(false);
  };

  const handleLogout = async () => {
    setDrawerOpen(false);
    await fetch("/api/admin/logout", {
      method: "POST",
      credentials: "same-origin",
    });
    router.replace("/admin/login");
  };

  if (!checkedAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 dark:bg-zinc-950">
        <div className="flex items-center gap-2.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
          <span className="h-2 w-2 animate-ping rounded-full bg-zinc-900 dark:bg-zinc-200" />
          Loading workspace...
        </div>
      </div>
    );
  }

  const activeGroupId = findActiveGroupId(pathname);

  const renderSidebarContent = (showClose: boolean) => (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-200/80 px-4 dark:border-zinc-800/80">
        <Link
          href="/admin"
          onClick={() => handleLinkClick("/admin")}
          className="flex items-center gap-2.5"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950">
            <Radio className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight">NekoTunnel</div>
            <div className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
              Admin Control Plane
            </div>
          </div>
        </Link>
        {showClose && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Scrollable Navigation */}
      <nav aria-label="Admin Navigation" className="flex-1 space-y-5 overflow-y-auto p-3">
        {/* Primary Links */}
        <div className="space-y-1">
          <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            Platform
          </div>
          {PRIMARY_LINKS.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(pathname, currentHash, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => handleLinkClick(item.href)}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                  active
                    ? "bg-zinc-900 text-white shadow-2xs dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>

        {/* Collapsible Services & Sub-Buttons */}
        <div className="space-y-1.5">
          <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            Services
          </div>
          {SERVICE_GROUPS.map((group) => {
            const GroupIcon = group.icon;
            const isOpen = Boolean(openGroups[group.id]);
            const hasActiveChild = activeGroupId === group.id;
            const panelId = `nav-group-${showClose ? "mobile" : "desktop"}-${group.id}`;

            return (
              <div key={group.id} className="rounded-xl">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                    hasActiveChild
                      ? "bg-zinc-100 text-zinc-950 dark:bg-zinc-900 dark:text-white"
                      : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <GroupIcon className="h-4 w-4 shrink-0" />
                    <span>{group.label}</span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-zinc-600 dark:text-zinc-300" : ""
                    }`}
                  />
                </button>

                <div
                  id={panelId}
                  className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                    isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="ml-5 mt-1 space-y-0.5 border-l border-zinc-200 pl-2.5 dark:border-zinc-800">
                      {group.items.map((sub) => {
                        const SubIcon = sub.icon;
                        const active = isItemActive(pathname, currentHash, sub);
                        const classes = `flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                          active
                            ? "bg-zinc-900 text-white shadow-2xs dark:bg-zinc-800 dark:text-white"
                            : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                        }`;

                        if (sub.external) {
                          return (
                            <Link
                              key={sub.href}
                              href={sub.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => setDrawerOpen(false)}
                              className={classes}
                            >
                              <span className="flex items-center gap-2">
                                <SubIcon className="h-3.5 w-3.5 shrink-0" />
                                <span>{sub.label}</span>
                              </span>
                            </Link>
                          );
                        }

                        return (
                          <Link
                            key={sub.href}
                            href={sub.href}
                            onClick={() => handleLinkClick(sub.href)}
                            className={classes}
                          >
                            <span className="flex items-center gap-2">
                              <SubIcon className="h-3.5 w-3.5 shrink-0" />
                              <span>{sub.label}</span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* System */}
        <div className="space-y-1">
          <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            System
          </div>
          {SYSTEM_LINKS.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(pathname, currentHash, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => handleLinkClick(item.href)}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                  active
                    ? "bg-zinc-900 text-white shadow-2xs dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Footer Actions */}
      <div className="shrink-0 space-y-2 border-t border-zinc-200/80 p-3 dark:border-zinc-800/80">
        <Link
          href="/"
          onClick={() => setDrawerOpen(false)}
          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
        >
          <span>Public Portal</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
        <div className="flex items-center justify-between px-3 py-0.5">
          <span className="text-xs text-zinc-500 dark:text-zinc-400">Appearance</span>
          <ThemeToggle />
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-zinc-600 transition hover:bg-rose-50 hover:text-rose-700 dark:text-zinc-400 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 lg:flex">
      {/* Desktop Sticky Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-zinc-200/80 lg:bg-white dark:lg:border-zinc-800/80 dark:lg:bg-zinc-950">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Slide-in Drawer */}
      <div
        className={`fixed inset-0 z-50 lg:hidden ${
          drawerOpen ? "pointer-events-auto" : "pointer-events-none"
        }`}
        aria-hidden={!drawerOpen}
      >
        <div
          onClick={() => setDrawerOpen(false)}
          className={`absolute inset-0 bg-zinc-950/50 backdrop-blur-[2px] transition-opacity duration-200 ${
            drawerOpen ? "opacity-100" : "opacity-0"
          }`}
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Admin menu"
          className={`absolute inset-y-0 left-0 w-[82vw] max-w-[300px] border-r border-zinc-200 bg-white shadow-2xl transition-transform duration-250 ease-out dark:border-zinc-800 dark:bg-zinc-950 ${
            drawerOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {renderSidebarContent(true)}
        </aside>
      </div>

      {/* Main Wrapper */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Mobile Top Header */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-zinc-200/80 bg-white/85 px-4 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/85 lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              aria-expanded={drawerOpen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 shadow-2xs transition hover:bg-zinc-50 active:scale-[0.97] dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <Link href="/admin" className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950">
                <Radio className="h-3.5 w-3.5" />
              </div>
              <span className="text-sm font-semibold tracking-tight">
                NekoTunnel Admin
              </span>
            </Link>
          </div>
          <ThemeToggle compact />
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pb-10 sm:px-6 lg:px-8 lg:py-8">
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-2xl">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 sm:text-sm">
                  {subtitle}
                </p>
              )}
            </div>
            {actions && (
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {actions}
              </div>
            )}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
