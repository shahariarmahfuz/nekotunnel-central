"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, Clapperboard, Download, LayoutGrid, Lock, Radio } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";

const PUBLIC_NAV = [
  { href: "/", label: "Services", icon: LayoutGrid },
  { href: "/tools/fb-downloader", label: "FB Downloader", icon: Download },
  { href: "/tools/ig-downloader", label: "IG Downloader", icon: Clapperboard },
  { href: "/docs", label: "Tunnel Docs", icon: BookOpen },
];

export function PublicShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/85 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/85">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950">
              <Radio className="h-3.5 w-3.5" />
            </div>
            <span className="text-sm font-semibold tracking-tight">
              NekoTunnel
            </span>
            <span className="hidden rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 sm:inline-flex">
              Services
            </span>
          </Link>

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
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-zinc-900 text-white dark:bg-zinc-800 dark:text-white"
                      : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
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
            <Link
              href="/admin/login"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Admin</span>
            </Link>
          </div>
        </div>

        {/* Mobile sub-nav strip */}
        <nav className="flex items-center gap-1 overflow-x-auto border-t border-zinc-200/70 px-4 py-2 dark:border-zinc-800/70 md:hidden">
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
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-zinc-900 text-white dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>

      <footer className="border-t border-zinc-200/70 bg-white/60 py-5 dark:border-zinc-800/70 dark:bg-zinc-950/60">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 text-xs text-zinc-500 dark:text-zinc-400 sm:flex-row sm:px-6">
          <span>NekoTunnel Central — Multi-Service Hub</span>
          <div className="flex items-center gap-4">
            <Link
              href="/tools/fb-downloader"
              className="transition hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              FB Downloader
            </Link>
            <Link
              href="/tools/ig-downloader"
              className="transition hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              IG Downloader
            </Link>
            <Link
              href="/docs"
              className="transition hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              CLI Docs
            </Link>
            <Link
              href="/admin/login"
              className="transition hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              Admin Panel
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
