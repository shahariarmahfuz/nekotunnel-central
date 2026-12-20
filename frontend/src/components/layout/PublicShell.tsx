"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  Clapperboard,
  Download,
  LayoutGrid,
  Lock,
  Menu,
  NotebookPen,
  Radio,
  Wrench,
  X,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";
import { ProfileMenu } from "@/components/layout/ProfileMenu";

const PUBLIC_NAV = [
  { href: "/", label: "Services", icon: LayoutGrid },
  { href: "/tools/live-board", label: "Live Board", icon: NotebookPen },
  { href: "/tools/fb-downloader", label: "FB Downloader", icon: Download },
  { href: "/tools/ig-downloader", label: "IG Downloader", icon: Clapperboard },
  { href: "/docs", label: "Tunnel Docs", icon: BookOpen },
];

const PUBLIC_GROUPS = [
  {
    id: "collab",
    label: "Real-Time Tools",
    icon: NotebookPen,
    items: [
      { href: "/tools/live-board", label: "Live Shared Board", icon: NotebookPen },
    ],
  },
  {
    id: "downloaders",
    label: "Video Downloaders",
    icon: Wrench,
    items: [
      { href: "/tools/fb-downloader", label: "Facebook Downloader", icon: Download },
      { href: "/tools/ig-downloader", label: "Instagram Downloader", icon: Clapperboard },
    ],
  },
  {
    id: "tunnel",
    label: "NekoTunnel",
    icon: Radio,
    items: [{ href: "/docs", label: "CLI Setup & Docs", icon: BookOpen }],
  },
];

export function PublicShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    collab: true,
    downloaders: true,
    tunnel: true,
  });

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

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

  return (
    <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              aria-expanded={drawerOpen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border-0 bg-transparent text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground active:scale-95 md:hidden"
            >
              <Menu className="h-[18px] w-[18px]" />
            </button>
            <Link href="/" className="flex shrink-0 items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-foreground text-background">
                <Radio className="h-3.5 w-3.5" />
              </div>
              <span className="text-sm font-semibold tracking-tight">
                NekoTunnel
              </span>
              <span className="hidden rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline-flex">
                Services
              </span>
            </Link>
          </div>

          <nav className="hidden items-center gap-1 md:flex">
            {PUBLIC_NAV.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle compact />
            <ProfileMenu mode="public" />
          </div>
        </div>
      </header>

      {/* Mobile Slide-in Drawer */}
      <div
        className={`fixed inset-0 z-50 md:hidden ${
          drawerOpen ? "pointer-events-auto" : "pointer-events-none"
        }`}
        aria-hidden={!drawerOpen}
      >
        <div
          onClick={() => setDrawerOpen(false)}
          className={`absolute inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity duration-200 ${
            drawerOpen ? "opacity-100" : "opacity-0"
          }`}
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Services menu"
          className={`absolute inset-y-0 left-0 flex w-[80vw] max-w-[290px] flex-col border-r border-border bg-background shadow-2xl transition-transform duration-250 ease-out ${
            drawerOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-border/70 px-4">
            <Link
              href="/"
              onClick={() => setDrawerOpen(false)}
              className="flex items-center gap-2.5"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-foreground text-background">
                <Radio className="h-4 w-4" />
              </div>
              <div className="leading-tight">
                <div className="text-sm font-semibold tracking-tight">NekoTunnel</div>
                <div className="text-[10px] font-medium text-muted-foreground">
                  Public Services
                </div>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav aria-label="Public Navigation" className="flex-1 space-y-4 overflow-y-auto p-3">
            <Link
              href="/"
              onClick={() => setDrawerOpen(false)}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                pathname === "/"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <LayoutGrid className="h-4 w-4 shrink-0" />
              <span>All Services</span>
            </Link>

            <div className="space-y-1.5">
              <div className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Tools &amp; Services
              </div>
              {PUBLIC_GROUPS.map((group) => {
                const GroupIcon = group.icon;
                const isOpen = Boolean(openGroups[group.id]);
                const panelId = `public-group-${group.id}`;
                return (
                  <div key={group.id}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[13px] font-medium text-foreground transition hover:bg-muted"
                    >
                      <span className="flex items-center gap-2.5">
                        <GroupIcon className="h-4 w-4 shrink-0" />
                        <span>{group.label}</span>
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
                          isOpen ? "rotate-180" : ""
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
                        <div className="ml-5 mt-1 space-y-0.5 border-l border-border pl-2.5">
                          {group.items.map((sub) => {
                            const SubIcon = sub.icon;
                            const active = pathname.startsWith(sub.href);
                            return (
                              <Link
                                key={sub.href}
                                href={sub.href}
                                onClick={() => setDrawerOpen(false)}
                                className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                                  active
                                    ? "bg-foreground text-background"
                                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                }`}
                              >
                                <SubIcon className="h-3.5 w-3.5 shrink-0" />
                                <span>{sub.label}</span>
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
          </nav>

          <div className="shrink-0 border-t border-border/70 p-3">
            <Link
              href="/admin/login"
              onClick={() => setDrawerOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-xl bg-foreground px-3 py-2.5 text-[13px] font-medium text-background transition hover:opacity-90"
            >
              <Lock className="h-4 w-4" />
              <span>Admin Login</span>
            </Link>
          </div>
        </aside>
      </div>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>

      <footer className="border-t border-border/60 bg-card/40 py-5">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <span>NekoTunnel Central — Multi-Service Hub</span>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/tools/live-board"
              className="transition hover:text-foreground"
            >
              Live Board
            </Link>
            <Link
              href="/tools/fb-downloader"
              className="transition hover:text-foreground"
            >
              FB Downloader
            </Link>
            <Link
              href="/tools/ig-downloader"
              className="transition hover:text-foreground"
            >
              IG Downloader
            </Link>
            <Link
              href="/docs"
              className="transition hover:text-foreground"
            >
              CLI Docs
            </Link>
            <Link
              href="/admin/login"
              className="transition hover:text-foreground"
            >
              Admin
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
