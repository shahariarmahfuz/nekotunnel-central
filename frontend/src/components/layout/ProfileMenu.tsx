"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Blocks,
  BookOpen,
  ExternalLink,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Radio,
  Settings,
  User,
} from "lucide-react";

export function ProfileMenu({
  mode,
}: {
  mode: "admin" | "public";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(mode === "admin");
  const containerRef = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion() ?? false;

  useEffect(() => {
    if (mode === "admin") {
      setIsAdmin(true);
      return;
    }
    let active = true;
    fetch("/api/admin/me", { credentials: "same-origin" })
      .then((res) => {
        if (active) setIsAdmin(res.ok);
      })
      .catch(() => {
        if (active) setIsAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [mode]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleLogout = async () => {
    setOpen(false);
    await fetch("/api/admin/logout", {
      method: "POST",
      credentials: "same-origin",
    });
    setIsAdmin(false);
    router.replace(mode === "admin" ? "/admin/login" : "/");
  };

  const itemClass =
    "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted";

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Account menu"
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex size-8.5 cursor-pointer items-center justify-center rounded-full bg-muted text-foreground outline-none transition hover:bg-muted/80 focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-95"
      >
        <User className="size-4" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="absolute right-0 top-11 z-50 w-60 origin-top-right overflow-hidden rounded-2xl border border-border bg-card p-1.5 shadow-xl"
          >
            {/* Account header */}
            <div className="mb-1 flex items-center gap-2.5 rounded-xl bg-muted/60 px-3 py-2.5">
              <div className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-background">
                <User className="size-4" />
              </div>
              <div className="min-w-0 leading-tight">
                <div className="truncate text-xs font-semibold text-foreground">
                  {isAdmin ? "Administrator" : "Guest Visitor"}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span
                    className={`size-1.5 rounded-full ${
                      isAdmin ? "bg-emerald-500" : "bg-zinc-400"
                    }`}
                  />
                  <span>{isAdmin ? "Signed in · Argon2id DB" : "Public access"}</span>
                </div>
              </div>
            </div>

            {isAdmin ? (
              <>
                <div className="space-y-0.5">
                  <Link
                    href="/admin"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <LayoutDashboard className="size-3.5 text-muted-foreground" />
                    <span>Dashboard Overview</span>
                  </Link>
                  <Link
                    href="/admin/settings"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <Settings className="size-3.5 text-muted-foreground" />
                    <span>Manage Account &amp; Settings</span>
                  </Link>
                  <Link
                    href="/admin/settings#change-token"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <KeyRound className="size-3.5 text-muted-foreground" />
                    <span>Change Admin Token</span>
                  </Link>
                </div>

                <div className="my-1 border-t border-border/70" />

                <div className="space-y-0.5">
                  <Link
                    href="/admin/services"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <Blocks className="size-3.5 text-muted-foreground" />
                    <span>All Services</span>
                  </Link>
                  <Link
                    href="/admin/docs"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <BookOpen className="size-3.5 text-muted-foreground" />
                    <span>Docs &amp; Guide</span>
                  </Link>
                  <Link
                    href="/"
                    target="_blank"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <ExternalLink className="size-3.5 text-muted-foreground" />
                    <span>Public Portal</span>
                  </Link>
                </div>

                <div className="my-1 border-t border-border/70" />

                <div className="space-y-0.5">
                  <Link
                    href="/admin/login"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <LogIn className="size-3.5 text-muted-foreground" />
                    <span>Login Page</span>
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/10 dark:text-rose-400"
                  >
                    <LogOut className="size-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-0.5">
                  <Link
                    href="/admin/login"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <LogIn className="size-3.5 text-muted-foreground" />
                    <span>Admin Login</span>
                  </Link>
                  <Link
                    href="/"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <Blocks className="size-3.5 text-muted-foreground" />
                    <span>All Services</span>
                  </Link>
                  <Link
                    href="/tools/live-board"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <Radio className="size-3.5 text-muted-foreground" />
                    <span>Live Shared Board</span>
                  </Link>
                  <Link
                    href="/docs"
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={itemClass}
                  >
                    <BookOpen className="size-3.5 text-muted-foreground" />
                    <span>Tunnel CLI Docs</span>
                  </Link>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
