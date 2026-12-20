"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Database, KeyRound, RefreshCw, Save, ShieldCheck } from "lucide-react";
import { AdminShell } from "@/components/layout/AdminShell";
import { CopyButton } from "@/components/CopyButton";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  FieldLabel,
  Input,
  Notice,
} from "@/components/ui/primitives";
import { apiFetch, formatTime } from "@/lib/api";

type AuthInfo = {
  storage: string;
  table: string;
  key: string;
  algorithm: string;
  updated_at: string | null;
};

export default function AdminSettingsPage() {
  const [info, setInfo] = useState<AuthInfo | null>(null);
  const [currentToken, setCurrentToken] = useState("");
  const [newToken, setNewToken] = useState("");
  const [confirmToken, setConfirmToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<AuthInfo>("/api/admin/auth/info");
      setInfo(res);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load security info");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleChangeToken = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newToken.trim().length < 8) {
      setError("New admin token must be at least 8 characters long.");
      return;
    }
    if (newToken !== confirmToken) {
      setError("New admin tokens do not match.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/api/admin/auth/change-token", {
        method: "POST",
        body: JSON.stringify({
          current_token: currentToken,
          new_token: newToken,
        }),
      });
      setCurrentToken("");
      setNewToken("");
      setConfirmToken("");
      setSuccess("Admin token updated in PostgreSQL. Use the new token for future sign-ins.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update admin token");
    } finally {
      setSaving(false);
    }
  };

  const resetSql = "DELETE FROM app_settings WHERE key = 'admin_token_hash';";

  return (
    <AdminShell
      title="Settings"
      subtitle="Database-backed admin authentication and security controls"
      actions={
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      }
    >
      {error && (
        <Notice tone="error" className="mb-4">
          {error}
        </Notice>
      )}
      {success && (
        <Notice tone="success" className="mb-4">
          {success}
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Rotate Token Form */}
        <Card className="scroll-mt-20 lg:col-span-7">
          <div id="change-token" className="scroll-mt-20" />
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-zinc-500" />
                Change Admin Token
              </span>
            }
            description="Stored hashed in PostgreSQL (app_settings) — no env var redeploy needed"
          />
          <CardContent>
            <form onSubmit={handleChangeToken} className="space-y-4">
              <div>
                <FieldLabel>Current Admin Token</FieldLabel>
                <Input
                  type="password"
                  required
                  value={currentToken}
                  onChange={(e) => setCurrentToken(e.target.value)}
                  placeholder="Enter current admin token"
                  autoComplete="current-password"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel>New Admin Token</FieldLabel>
                  <Input
                    type="password"
                    required
                    minLength={8}
                    value={newToken}
                    onChange={(e) => setNewToken(e.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                  />
                </div>
                <div>
                  <FieldLabel>Confirm New Token</FieldLabel>
                  <Input
                    type="password"
                    required
                    minLength={8}
                    value={confirmToken}
                    onChange={(e) => setConfirmToken(e.target.value)}
                    placeholder="Re-enter new token"
                    autoComplete="new-password"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button type="submit" disabled={saving}>
                  <Save className="h-4 w-4" />
                  <span>{saving ? "Updating..." : "Update Admin Token"}</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Storage & Recovery Info */}
        <Card className="lg:col-span-5">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Database className="h-4 w-4 text-zinc-500" />
                Token Storage
              </span>
            }
            description="Where your admin token lives"
            action={<StatusBadge status="active" label="PostgreSQL" />}
          />
          <CardContent className="space-y-3 text-xs">
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="text-zinc-500 dark:text-zinc-400">Table / Key</div>
              <div className="mt-1 font-mono text-zinc-900 dark:text-zinc-100">
                {info ? `${info.table} → ${info.key}` : "app_settings → admin_token_hash"}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="text-zinc-500 dark:text-zinc-400">Hash Algorithm</div>
              <div className="mt-1 font-mono font-medium text-zinc-900 dark:text-zinc-100">
                {info?.algorithm === "argon2id"
                  ? "Argon2id (19 MiB, t=2, p=1)"
                  : info?.algorithm === "sha256-legacy"
                  ? "SHA-256 (auto-upgrades to Argon2id on login)"
                  : info?.algorithm || "Argon2id"}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="text-zinc-500 dark:text-zinc-400">Last Updated</div>
              <div className="mt-1 font-medium text-zinc-900 dark:text-zinc-100">
                {formatTime(info?.updated_at)}
              </div>
            </div>
            <div className="flex items-start gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 text-[11px] leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                The plaintext token is never saved. It is hashed with memory-hard{" "}
                <code className="font-mono">Argon2id</code> and a random per-hash salt
                before storing in PostgreSQL.
              </span>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Forgot token? Reset via SQL:
                </span>
                <CopyButton text={resetSql} label="Copy SQL" />
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-xl border border-zinc-200 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-100 dark:border-zinc-800">
                {resetSql}
              </pre>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                After deleting that row, visit <code className="font-mono">/admin/login</code>{" "}
                to set a new token immediately.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
