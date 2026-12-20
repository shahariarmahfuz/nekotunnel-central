"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  ArrowUpRight,
  Blocks,
  Clock,
  Cloud,
  ExternalLink,
  KeyRound,
  Radio,
  RefreshCw,
  Rocket,
  Server,
  Settings2,
  Terminal,
} from "lucide-react";
import { AdminShell } from "@/components/layout/AdminShell";
import { CopyButton } from "@/components/CopyButton";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  Notice,
} from "@/components/ui/primitives";
import {
  getServiceAdminManagePath,
  getServiceIcon,
  type AdminService,
} from "@/config/services";
import { apiFetch, formatTime } from "@/lib/api";

type OverviewResponse = {
  counts: {
    accounts: number;
    users: number;
    total_slots: number;
    free_slots: number;
    busy_slots: number;
    pending_slots: number;
    deploying_slots: number;
    failed_slots: number;
    active_sessions: number;
  };
  services?: AdminService[];
  service_summary?: {
    total: number;
    enabled: number;
    total_requests: number;
  };
  logs: {
    id: string;
    actor: string;
    action: string;
    details: string | null;
    created_at: string;
  }[];
  system: {
    railway_cli: boolean;
    session_ttl_seconds: number;
    tcp_internal_port: number;
    frp_version: string;
  };
};

function actionDotClass(action: string): string {
  const lower = action.toLowerCase();
  if (lower.includes("fail") || lower.includes("delete") || lower.includes("error")) {
    return "bg-rose-500";
  }
  if (lower.includes("free") || lower.includes("created") || lower.includes("initialized") || lower.includes("rotated")) {
    return "bg-emerald-500";
  }
  if (lower.includes("deploy") || lower.includes("session") || lower.includes("tcp")) {
    return "bg-sky-500";
  }
  return "bg-zinc-400 dark:bg-zinc-500";
}

export default function AdminOverviewPage() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [origin, setOrigin] = useState("https://your-app.onrender.com");
  const reduce = useReducedMotion() ?? false;

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await apiFetch<OverviewResponse>("/api/admin/overview");
      setData(res);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load overview");
    } finally {
      if (manual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
    load();
    const timer = setInterval(() => load(false), 10000);
    return () => clearInterval(timer);
  }, [load]);

  const vmInstall = `sudo curl -fsSL ${origin}/client/nekotunnel -o /usr/local/bin/nekotunnel && sudo chmod +x /usr/local/bin/nekotunnel`;

  const hasIssue = Boolean(data && data.counts.failed_slots > 0);
  const servicesLive = data?.service_summary
    ? `${data.service_summary.enabled}/${data.service_summary.total}`
    : "—";
  const allServicesEnabled =
    data?.service_summary != null &&
    data.service_summary.enabled === data.service_summary.total;

  const fadeUp = (delay = 0) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.28, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <AdminShell
      title="Overview"
      subtitle="Live platform services and tunnel capacity"
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => load(true)}
          disabled={refreshing}
          className="rounded-xl"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      }
    >
      {error && (
        <Notice tone="error" className="mb-4">
          {error}
        </Notice>
      )}

      {/* Compact Live Status Banner */}
      <motion.section
        {...fadeUp(0)}
        className={`relative overflow-hidden rounded-2xl border p-4 sm:p-5 ${
          hasIssue
            ? "border-amber-500/25 bg-gradient-to-br from-amber-500/[0.07] via-card to-card"
            : "border-border bg-gradient-to-br from-emerald-500/[0.06] via-card to-card"
        }`}
      >
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-foreground">
              <span className="relative flex size-2">
                <span
                  className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${
                    hasIssue ? "bg-amber-400" : "bg-emerald-400"
                  }`}
                />
                <span
                  className={`relative inline-flex size-2 rounded-full ${
                    hasIssue ? "bg-amber-500" : "bg-emerald-500"
                  }`}
                />
              </span>
              <span>
                {hasIssue
                  ? `${data?.counts.failed_slots} slot(s) need attention`
                  : allServicesEnabled
                  ? "All systems operational"
                  : "Control plane active"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {data
                ? `${data.counts.free_slots} free of ${data.counts.total_slots} tunnel slots · ${data.counts.active_sessions} active session(s) · ${data.service_summary?.total_requests ?? 0} total service hits`
                : "Syncing live cluster status..."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/tunnel/slots"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-foreground px-3.5 py-1.5 text-xs font-medium text-background shadow-2xs transition hover:opacity-90 active:scale-[0.98]"
            >
              <Rocket className="h-3.5 w-3.5" />
              <span>Deploy Slot</span>
            </Link>
            <Link
              href="/admin/services"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted"
            >
              <Blocks className="h-3.5 w-3.5" />
              <span>Services</span>
            </Link>
          </div>
        </div>
      </motion.section>

      {/* Primary KPI Grid (2×2 mobile, 4-col desktop) */}
      <motion.section
        {...fadeUp(0.05)}
        className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <div className="group rounded-2xl border border-border bg-card p-4 transition-colors hover:border-foreground/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Services Live
            </span>
            <span className="grid size-8 place-items-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Blocks className="size-4" />
            </span>
          </div>
          <div className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground sm:text-3xl">
            {servicesLive}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {data?.service_summary
              ? `${data.service_summary.enabled} enabled right now`
              : "Loading registry"}
          </div>
        </div>

        <div className="group rounded-2xl border border-border bg-card p-4 transition-colors hover:border-emerald-500/30">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Free Slots
            </span>
            <span className="grid size-8 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Server className="size-4" />
            </span>
          </div>
          <div className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums text-emerald-600 dark:text-emerald-400 sm:text-3xl">
            {data ? data.counts.free_slots : "—"}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {data
              ? `${data.counts.total_slots} total · ${data.counts.busy_slots} busy`
              : "Loading pool"}
          </div>
        </div>

        <div className="group rounded-2xl border border-border bg-card p-4 transition-colors hover:border-foreground/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Service Hits
            </span>
            <span className="grid size-8 place-items-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
              <Activity className="size-4" />
            </span>
          </div>
          <div className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground sm:text-3xl">
            {data?.service_summary ? data.service_summary.total_requests : "—"}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            Across all public tools
          </div>
        </div>

        <div className="group rounded-2xl border border-border bg-card p-4 transition-colors hover:border-foreground/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Active Tunnels
            </span>
            <span className="grid size-8 place-items-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400">
              <Radio className="size-4" />
            </span>
          </div>
          <div className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground sm:text-3xl">
            {data ? data.counts.active_sessions : "—"}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {data
              ? `${data.counts.users} token(s) · ${data.counts.accounts} Railway`
              : "Loading sessions"}
          </div>
        </div>
      </motion.section>

      {/* Secondary Compact Metrics Strip */}
      <motion.section
        {...fadeUp(0.08)}
        className="mt-3 grid grid-cols-2 divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-card/60 sm:grid-cols-4 sm:divide-x sm:divide-y-0"
      >
        <div className="flex items-center justify-between px-4 py-3 text-xs">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Cloud className="size-3.5" />
            Railway CLI
          </span>
          <span
            className={`font-medium ${
              data?.system.railway_cli
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-amber-600 dark:text-amber-400"
            }`}
          >
            {data ? (data.system.railway_cli ? "Ready" : "Missing") : "—"}
          </span>
        </div>

        <div className="flex items-center justify-between border-l border-border/70 px-4 py-3 text-xs sm:border-l-0">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <KeyRound className="size-3.5" />
            Tokens
          </span>
          <span className="font-semibold tabular-nums text-foreground">
            {data ? data.counts.users : "—"}
          </span>
        </div>

        <div className="flex items-center justify-between px-4 py-3 text-xs">
          <span className="text-muted-foreground">Pending / Failed</span>
          <span
            className={`font-semibold tabular-nums ${
              hasIssue ? "text-amber-600 dark:text-amber-400" : "text-foreground"
            }`}
          >
            {data
              ? `${data.counts.pending_slots + data.counts.deploying_slots} / ${data.counts.failed_slots}`
              : "—"}
          </span>
        </div>

        <div className="flex items-center justify-between border-l border-border/70 px-4 py-3 text-xs sm:border-l-0">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Clock className="size-3.5" />
            FRP / TTL
          </span>
          <span className="font-mono text-[11px] font-medium text-foreground">
            v{data?.system.frp_version ?? "0.57.0"} · {data?.system.session_ttl_seconds ?? 90}s
          </span>
        </div>
      </motion.section>

      {/* Registered Services */}
      {data?.services && data.services.length > 0 && (
        <motion.section {...fadeUp(0.11)} className="mt-5">
          <div className="mb-3 flex items-center justify-between px-0.5">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                Platform Services
              </h2>
              <p className="text-xs text-muted-foreground">
                Unified management for every connected service
              </p>
            </div>
            <Link
              href="/admin/services"
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <span>View all</span>
              <ArrowUpRight className="size-3.5" />
            </Link>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.services.map((svc) => {
              const Icon = getServiceIcon(svc.slug);
              const successPct =
                svc.total_requests > 0
                  ? Math.round((svc.success_requests / svc.total_requests) * 100)
                  : null;

              return (
                <div
                  key={svc.slug}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-foreground/20"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
                          <Icon className="size-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-foreground">
                            {svc.name}
                          </div>
                          <div className="text-[11px] capitalize text-muted-foreground">
                            {svc.category}
                          </div>
                        </div>
                      </div>
                      <StatusBadge
                        status={svc.enabled ? "enabled" : "maintenance"}
                        label={svc.enabled ? "Live" : "Paused"}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="tabular-nums">
                          {svc.total_requests} req · {svc.rate_limit_per_min}/min
                        </span>
                        <span className="font-mono">
                          {successPct !== null ? `${successPct}% ok` : "idle"}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                          style={{ width: `${successPct ?? (svc.enabled ? 100 : 0)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      href={getServiceAdminManagePath(svc.slug)}
                      className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-foreground px-3 py-1.5 text-xs font-medium text-background transition hover:opacity-90"
                    >
                      <Settings2 className="size-3.5" />
                      Manage
                    </Link>
                    <Link
                      href={svc.public_path}
                      target="_blank"
                      className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-xl border border-border bg-transparent px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted"
                    >
                      <ExternalLink className="size-3.5" />
                      <span>Open</span>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.section>
      )}

      {/* Bento Row: VM CLI Setup + Recent Activity */}
      <motion.section
        {...fadeUp(0.14)}
        className="mt-5 grid min-w-0 gap-4 lg:grid-cols-12"
      >
        <Card className="min-w-0 lg:col-span-5">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Terminal className="h-4 w-4 shrink-0 text-muted-foreground" />
                VM CLI Setup
              </span>
            }
            description="Install once, save token, forward any port"
            action={<CopyButton text={vmInstall} label="Copy" />}
          />
          <CardContent className="space-y-3">
            <pre className="w-full max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-[11px] leading-relaxed text-zinc-100">
              {vmInstall}
            </pre>
            <div className="space-y-2 text-xs">
              <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  1. Save token once
                </div>
                <code className="mt-0.5 block break-all text-foreground">
                  nekotunnel token YOUR_TOKEN {origin}
                </code>
              </div>
              <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-muted/50 px-3 py-2">
                <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  2. Forward any port
                </div>
                <code className="mt-0.5 block text-foreground">
                  nekotunnel tcp 22 <span className="text-muted-foreground">or</span> 3000
                </code>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden lg:col-span-7">
          <CardHeader
            title="Recent Activity"
            description="Latest control plane, service, and tunnel events"
          />
          {!data?.logs.length ? (
            <EmptyState
              icon={<Activity className="h-4 w-4" />}
              title="No recent events"
              description="Slot deployments, service updates, and tunnel connections will appear here."
            />
          ) : (
            <div className="divide-y divide-border/70">
              {data.logs.slice(0, 8).map((log) => (
                <div
                  key={log.id}
                  className="flex items-start gap-3 px-4 py-3 text-xs transition-colors hover:bg-muted/40 sm:px-5"
                >
                  <span
                    className={`mt-1.5 size-2 shrink-0 rounded-full ${actionDotClass(
                      log.action,
                    )}`}
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                      <span className="font-mono font-medium text-foreground">
                        {log.action}
                      </span>
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        {formatTime(log.created_at)}
                      </span>
                    </div>
                    {log.details && (
                      <p className="break-all text-[11px] text-muted-foreground">
                        {log.details}
                      </p>
                    )}
                    <span className="inline-block rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {log.actor}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </motion.section>
    </AdminShell>
  );
}
