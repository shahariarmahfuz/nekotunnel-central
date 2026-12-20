"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  Blocks,
  BookOpen,
  Clapperboard,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  PanelLeft,
  Radio,
  Server,
  Settings,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";
import {
  AnimatedSidebar,
  AnimatedSidebarClose,
  AnimatedSidebarContent,
  AnimatedSidebarFooter,
  AnimatedSidebarGroup,
  AnimatedSidebarGroupContent,
  AnimatedSidebarGroupLabel,
  AnimatedSidebarHeader,
  AnimatedSidebarInset,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuButton,
  AnimatedSidebarMenuItem,
  AnimatedSidebarMenuSub,
  AnimatedSidebarMenuSubButton,
  AnimatedSidebarMenuSubItem,
  AnimatedSidebarProvider,
  AnimatedSidebarRail,
  AnimatedSidebarTrigger,
} from "@/components/ui/animated-sidebar";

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

const SIDEBAR_OPEN_KEY = "nekotunnel-admin-sidebar-open";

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
  const [currentHash, setCurrentHash] = useState("");
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [openGroup, setOpenGroup] = useState<string | null>(() => {
    return findActiveGroupId(pathname) ?? "tunnel";
  });

  // Restore desktop sidebar expanded/collapsed rail preference
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_OPEN_KEY);
      if (saved === "0") setDesktopOpen(false);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleDesktopOpenChange = (next: boolean) => {
    setDesktopOpen(next);
    try {
      window.localStorage.setItem(SIDEBAR_OPEN_KEY, next ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
  };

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

  useEffect(() => {
    const syncHash = () => setCurrentHash(window.location.hash || "");
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [pathname]);

  useEffect(() => {
    const activeGroup = findActiveGroupId(pathname);
    if (activeGroup) {
      setOpenGroup(activeGroup);
    }
  }, [pathname]);

  const navigateInternal = (href: string) => {
    const { path, hash } = splitHref(href);
    setCurrentHash(hash);
    if (pathname === path && hash) {
      const el = document.getElementById(hash.slice(1));
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        window.history.replaceState(null, "", href);
        return;
      }
    }
    router.push(href);
  };

  const handleLogout = async () => {
    await fetch("/api/admin/logout", {
      method: "POST",
      credentials: "same-origin",
    });
    router.replace("/admin/login");
  };

  if (!checkedAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-2.5 text-xs font-medium text-muted-foreground">
          <span className="h-2 w-2 animate-ping rounded-full bg-foreground" />
          Loading workspace...
        </div>
      </div>
    );
  }

  const activeGroupId = findActiveGroupId(pathname);

  return (
    <AnimatedSidebarProvider
      open={desktopOpen}
      onOpenChange={handleDesktopOpenChange}
      className="bg-background text-foreground"
    >
      <AnimatedSidebar
        ariaLabel="NekoTunnel Admin"
        collapsible="icon"
        variant="sidebar"
      >
        <AnimatedSidebarHeader className="border-b border-border p-3">
          <div className="flex min-h-9 items-center gap-2.5 overflow-hidden px-1.5">
            <Link
              href="/admin"
              className="grid size-8 shrink-0 place-items-center rounded-xl bg-foreground text-background shadow-2xs"
            >
              <Radio aria-hidden="true" className="size-4" />
            </Link>
            <div className="min-w-0 flex-1 leading-tight group-data-[state=collapsed]/sidebar:hidden">
              <div className="truncate text-sm font-semibold tracking-tight text-foreground">
                NekoTunnel
              </div>
              <div className="truncate text-[10px] font-medium text-muted-foreground">
                Admin Control Plane
              </div>
            </div>
            <AnimatedSidebarClose className="ml-auto size-8 text-muted-foreground hover:bg-muted hover:text-foreground md:hidden">
              <X aria-hidden="true" className="size-4" />
            </AnimatedSidebarClose>
          </div>
        </AnimatedSidebarHeader>

        <AnimatedSidebarContent>
          {/* Primary Platform links */}
          <AnimatedSidebarGroup>
            <AnimatedSidebarGroupLabel>Platform</AnimatedSidebarGroupLabel>
            <AnimatedSidebarGroupContent>
              <AnimatedSidebarMenu>
                {PRIMARY_LINKS.map((item) => {
                  const Icon = item.icon;
                  const active = isItemActive(pathname, currentHash, item);
                  return (
                    <AnimatedSidebarMenuItem key={item.href}>
                      <AnimatedSidebarMenuButton
                        isActive={active}
                        icon={<Icon className="size-4" />}
                        onSelect={() => navigateInternal(item.href)}
                      >
                        {item.label}
                      </AnimatedSidebarMenuButton>
                    </AnimatedSidebarMenuItem>
                  );
                })}
              </AnimatedSidebarMenu>
            </AnimatedSidebarGroupContent>
          </AnimatedSidebarGroup>

          {/* Collapsible Services with animated sub-buttons */}
          <AnimatedSidebarGroup>
            <AnimatedSidebarGroupLabel>Services</AnimatedSidebarGroupLabel>
            <AnimatedSidebarGroupContent>
              <AnimatedSidebarMenu>
                {SERVICE_GROUPS.map((group) => {
                  const GroupIcon = group.icon;
                  const isOpen = openGroup === group.id;
                  const hasActiveChild = activeGroupId === group.id;
                  return (
                    <AnimatedSidebarMenuItem key={group.id}>
                      <AnimatedSidebarMenuButton
                        isActive={hasActiveChild}
                        ariaExpanded={isOpen}
                        icon={<GroupIcon className="size-4" />}
                        onSelect={() => {
                          setOpenGroup((current) =>
                            current === group.id ? null : group.id,
                          );
                        }}
                      >
                        {group.label}
                      </AnimatedSidebarMenuButton>

                      <AnimatedSidebarMenuSub open={isOpen}>
                        {group.items.map((sub) => {
                          const SubIcon = sub.icon;
                          const active = isItemActive(pathname, currentHash, sub);
                          return (
                            <AnimatedSidebarMenuSubItem key={sub.href}>
                              <AnimatedSidebarMenuSubButton
                                isActive={active}
                                icon={<SubIcon className="size-3.5" />}
                                href={sub.external ? sub.href : undefined}
                                target={sub.external ? "_blank" : undefined}
                                onSelect={
                                  sub.external
                                    ? undefined
                                    : () => navigateInternal(sub.href)
                                }
                              >
                                {sub.label}
                              </AnimatedSidebarMenuSubButton>
                            </AnimatedSidebarMenuSubItem>
                          );
                        })}
                      </AnimatedSidebarMenuSub>
                    </AnimatedSidebarMenuItem>
                  );
                })}
              </AnimatedSidebarMenu>
            </AnimatedSidebarGroupContent>
          </AnimatedSidebarGroup>

          {/* System links */}
          <AnimatedSidebarGroup>
            <AnimatedSidebarGroupLabel>System</AnimatedSidebarGroupLabel>
            <AnimatedSidebarGroupContent>
              <AnimatedSidebarMenu>
                {SYSTEM_LINKS.map((item) => {
                  const Icon = item.icon;
                  const active = isItemActive(pathname, currentHash, item);
                  return (
                    <AnimatedSidebarMenuItem key={item.href}>
                      <AnimatedSidebarMenuButton
                        isActive={active}
                        icon={<Icon className="size-4" />}
                        onSelect={() => navigateInternal(item.href)}
                      >
                        {item.label}
                      </AnimatedSidebarMenuButton>
                    </AnimatedSidebarMenuItem>
                  );
                })}
              </AnimatedSidebarMenu>
            </AnimatedSidebarGroupContent>
          </AnimatedSidebarGroup>
        </AnimatedSidebarContent>

        <AnimatedSidebarFooter>
          <AnimatedSidebarMenu>
            <AnimatedSidebarMenuItem>
              <AnimatedSidebarMenuButton
                icon={<ExternalLink className="size-4" />}
                href="/"
                target="_blank"
              >
                Public Portal
              </AnimatedSidebarMenuButton>
            </AnimatedSidebarMenuItem>
          </AnimatedSidebarMenu>

          <div className="flex items-center justify-between px-2.5 py-1 group-data-[state=collapsed]/sidebar:justify-center group-data-[state=collapsed]/sidebar:px-0">
            <span className="text-xs text-muted-foreground group-data-[state=collapsed]/sidebar:hidden">
              Appearance
            </span>
            <ThemeToggle compact />
          </div>

          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="flex min-h-9 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-300 group-data-[state=collapsed]/sidebar:justify-center group-data-[state=collapsed]/sidebar:px-0"
          >
            <LogOut className="size-4 shrink-0" />
            <span className="truncate group-data-[state=collapsed]/sidebar:hidden">
              Sign out
            </span>
          </button>
        </AnimatedSidebarFooter>

        <AnimatedSidebarRail />
      </AnimatedSidebar>

      <AnimatedSidebarInset className="bg-background">
        {/* Minimal Translucent Top Bar (borderless icon controls) */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-background/75 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <AnimatedSidebarTrigger className="border-0 bg-transparent text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground">
              <PanelLeft aria-hidden="true" className="size-[18px]" />
            </AnimatedSidebarTrigger>

            {/* Mobile: clean brand identity (avoids repeating page h1 below) */}
            <Link
              href="/admin"
              className="flex min-w-0 items-center gap-2 sm:hidden"
            >
              <span className="relative flex size-2 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
              </span>
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                NekoTunnel
              </span>
            </Link>

            {/* Desktop: crisp breadcrumb */}
            <div className="hidden min-w-0 items-center gap-2 text-xs sm:flex">
              <Link
                href="/admin"
                className="font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                NekoTunnel
              </Link>
              <span className="text-muted-foreground/40">/</span>
              <span className="truncate font-semibold text-foreground">
                {title}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <kbd className="hidden rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground lg:inline-block">
              ⌘B
            </kbd>
            <ThemeToggle compact />
          </div>
        </header>

        {/* Main Page Content */}
        <div className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pb-10 sm:px-6 lg:px-8 lg:py-7">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  {subtitle}
                </p>
              )}
            </div>
            {actions && (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-0.5">
                {actions}
              </div>
            )}
          </div>
          {children}
        </div>
      </AnimatedSidebarInset>
    </AnimatedSidebarProvider>
  );
}
