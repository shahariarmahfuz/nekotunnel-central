"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Lock,
  Radio,
  ShieldPlus,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeProvider";
import { Button, Input, Notice } from "@/components/ui/primitives";

export default function AdminLoginPage() {
  const router = useRouter();
  const [adminToken, setAdminToken] = useState("");
  const [confirmToken, setConfirmToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const meRes = await fetch("/api/admin/me", { credentials: "same-origin" });
        if (!active) return;
        if (meRes.ok) {
          router.replace("/admin");
          return;
        }
        const setupRes = await fetch("/api/admin/setup-status", {
          cache: "no-store",
        });
        if (!active) return;
        if (setupRes.ok) {
          const data = await setupRes.json().catch(() => ({}));
          setNeedsSetup(Boolean(data.needs_setup));
        }
      } catch {
        // Keep login form available on transient network issues
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsSetup) {
      if (adminToken.trim().length < 8) {
        setError("Admin token must be at least 8 characters long.");
        return;
      }
      if (adminToken !== confirmToken) {
        setError("Tokens do not match.");
        return;
      }
    }

    setLoading(true);
    try {
      const endpoint = needsSetup ? "/api/admin/setup" : "/api/admin/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ admin_token: adminToken }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data?.needs_setup) {
          setNeedsSetup(true);
        }
        setError(
          data.detail || (needsSetup ? "Failed to save admin token" : "Invalid admin token")
        );
        return;
      }
      router.replace("/admin");
    } catch {
      setError("Could not reach internal backend");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-10 dark:bg-zinc-950">
      <div className="absolute left-4 top-4">
        <Link
          href="/"
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Public Portal</span>
        </Link>
      </div>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-900 text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-950">
            {needsSetup ? (
              <ShieldPlus className="h-5 w-5" />
            ) : (
              <Radio className="h-5 w-5" />
            )}
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {needsSetup ? "Create Admin Token" : "NekoTunnel Admin"}
          </h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {needsSetup
              ? "First-time setup — stored securely with Argon2id in PostgreSQL"
              : "Sign in to manage tunnels and all platform services"}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200/90 bg-white p-6 shadow-xs dark:border-zinc-800/80 dark:bg-zinc-900/60">
          {needsSetup && !error && (
            <Notice tone="info" className="mb-4">
              No admin token is set in the database yet. Create one below (minimum 8
              characters). You can rotate it anytime under Admin Settings.
            </Notice>
          )}

          {error && (
            <Notice tone="error" className="mb-4">
              {error}
            </Notice>
          )}

          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                {needsSetup ? "New Admin Token" : "Admin Token"}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <Input
                  type="password"
                  required
                  autoFocus
                  minLength={needsSetup ? 8 : undefined}
                  disabled={checking || loading}
                  value={adminToken}
                  onChange={(e) => setAdminToken(e.target.value)}
                  placeholder={
                    needsSetup ? "At least 8 characters" : "Enter admin token"
                  }
                  className="pl-9"
                />
              </div>
            </div>

            {needsSetup && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Confirm Admin Token
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <Input
                    type="password"
                    required
                    minLength={8}
                    disabled={checking || loading}
                    value={confirmToken}
                    onChange={(e) => setConfirmToken(e.target.value)}
                    placeholder="Re-enter admin token"
                    className="pl-9"
                  />
                </div>
              </div>
            )}

            <Button
              type="submit"
              disabled={checking || loading}
              className="w-full"
            >
              <span>
                {loading
                  ? needsSetup
                    ? "Saving..."
                    : "Signing in..."
                  : needsSetup
                  ? "Save & Continue"
                  : "Continue"}
              </span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
        </div>

        <div className="mt-4 text-center">
          <Link
            href="/docs"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Read User Guide &amp; CLI Docs</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
