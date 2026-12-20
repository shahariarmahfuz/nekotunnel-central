"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { AdminShell } from "@/components/layout/AdminShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  FieldLabel,
  Input,
  Notice,
} from "@/components/ui/primitives";
import {
  getServiceIcon,
  type AdminService,
  type ServiceRequestLog,
} from "@/config/services";
import { apiFetch, formatTime } from "@/lib/api";

type ServiceDetailResponse = {
  service: AdminService;
  logs: ServiceRequestLog[];
};

export function ServiceAdminPanel({ slug }: { slug: string }) {
  const [service, setService] = useState<AdminService | null>(null);
  const [logs, setLogs] = useState<ServiceRequestLog[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);

  // Editable fields
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [rateLimit, setRateLimit] = useState("15");
  const [apiHost, setApiHost] = useState("");
  const [apiKey, setApiKey] = useState("");

  const applyService = useCallback((svc: AdminService) => {
    setService(svc);
    setName(svc.name);
    setDescription(svc.description);
    setEnabled(svc.enabled);
    setMaintenanceMessage(svc.maintenance_message || "");
    setRateLimit(String(svc.rate_limit_per_min));
    setApiHost(svc.api_host || "");
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<ServiceDetailResponse>(
        `/api/admin/services/${slug}`
      );
      applyService(res.service);
      setLogs(res.logs || []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load service");
    }
  }, [slug, applyService]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        description: description.trim(),
        enabled,
        maintenance_message: maintenanceMessage.trim(),
        rate_limit_per_min: Math.max(1, Math.min(600, Number(rateLimit) || 15)),
      };
      if (isApiBacked) {
        payload.api_host = apiHost.trim();
        if (apiKey.trim()) {
          payload.api_key = apiKey.trim();
        }
      }

      const res = await apiFetch<{ service: AdminService }>(
        `/api/admin/services/${slug}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      );
      applyService(res.service);
      setApiKey("");
      setSuccess("Service settings saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleQuick = async () => {
    if (!service) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ service: AdminService }>(
        `/api/admin/services/${slug}`,
        {
          method: "PATCH",
          body: JSON.stringify({ enabled: !service.enabled }),
        }
      );
      applyService(res.service);
      setSuccess(
        res.service.enabled ? "Service enabled." : "Service moved to maintenance."
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to toggle service");
    } finally {
      setSaving(false);
    }
  };

  const handleClearDbKey = async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ service: AdminService }>(
        `/api/admin/services/${slug}`,
        {
          method: "PATCH",
          body: JSON.stringify({ clear_api_key: true }),
        }
      );
      applyService(res.service);
      setApiKey("");
      setSuccess(
        res.service.has_env_api_key
          ? "Saved DB API key removed; falling back to RAPIDAPI_KEY env var."
          : "Saved API key cleared."
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to clear API key");
    } finally {
      setSaving(false);
    }
  };

  const handleClearLogs = async () => {
    setClearingLogs(true);
    setError(null);
    try {
      await apiFetch(`/api/admin/services/${slug}/logs/clear`, {
        method: "DELETE",
      });
      setLogs([]);
      setSuccess("Request logs cleared.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to clear logs");
    } finally {
      setClearingLogs(false);
    }
  };

  const isApiBacked = slug === "fb-downloader" || slug === "ig-downloader";
  const hostPlaceholder =
    slug === "ig-downloader"
      ? "instagram-downloader-download-instagram-videos-stories1.p.rapidapi.com"
      : "facebook-reel-and-video-downloader.p.rapidapi.com";
  const Icon = getServiceIcon(slug);

  const successRate =
    service && service.total_requests > 0
      ? Math.round((service.success_requests / service.total_requests) * 100)
      : null;

  return (
    <AdminShell
      title={service ? service.name : "Service Management"}
      subtitle={
        service
          ? `Unified management panel · ${service.public_path}`
          : "Loading service configuration and telemetry"
      }
      actions={
        <>
          <Link
            href="/admin/services"
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Services
          </Link>
          {service && (
            <Link
              href={service.public_path}
              target="_blank"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Page
            </Link>
          )}
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </>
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

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-zinc-200/90 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-900/50">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Status</span>
            <Icon className="h-3.5 w-3.5" />
          </div>
          <div className="mt-2">
            {service ? (
              <StatusBadge
                status={service.enabled ? "enabled" : "maintenance"}
                label={service.enabled ? "Enabled" : "Maintenance"}
              />
            ) : (
              "—"
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-200/90 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-900/50">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Total Requests</span>
            <Activity className="h-3.5 w-3.5" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">
            {service ? service.total_requests : "—"}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-200/90 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-900/50">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Successful</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-emerald-700 dark:text-emerald-400">
            {service ? service.success_requests : "—"}
            {successRate !== null && (
              <span className="ml-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                ({successRate}%)
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-200/90 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-900/50">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Failed</span>
            <XCircle className="h-3.5 w-3.5 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-rose-700 dark:text-rose-400">
            {service ? service.failed_requests : "—"}
          </div>
        </div>
      </div>

      {/* Quick Tunnel Admin Link when managing 'tunnel' */}
      {slug === "tunnel" && (
        <Notice tone="info" className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span>
            Manage tunnel slots, Railway CLI accounts, user tokens, and live sessions in
            the dedicated NekoTunnel workspace.
          </span>
          <Link
            href="/admin/tunnel/slots"
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          >
            Open Tunnel Slots
          </Link>
        </Notice>
      )}

      {/* Configuration Form */}
      <form
        id="settings"
        onSubmit={handleSave}
        className="mt-4 grid scroll-mt-20 gap-4 lg:grid-cols-12"
      >
        <Card className={isApiBacked ? "lg:col-span-7" : "lg:col-span-12"}>
          <CardHeader
            title="General Settings"
            description="Public portal listing, availability switch, and per-IP rate limiting"
            action={
              service && (
                <Button
                  type="button"
                  variant={service.enabled ? "danger" : "secondary"}
                  size="sm"
                  disabled={saving}
                  onClick={handleToggleQuick}
                >
                  {service.enabled ? "Disable Service" : "Enable Service"}
                </Button>
              )
            }
          />
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel>Display Name</FieldLabel>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div>
                <FieldLabel>Rate Limit (requests / min / IP)</FieldLabel>
                <Input
                  type="number"
                  min={1}
                  max={600}
                  value={rateLimit}
                  onChange={(e) => setRateLimit(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <FieldLabel>Public Description</FieldLabel>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Shown on the public portal card"
              />
            </div>

            <div>
              <FieldLabel>Maintenance Message (shown when disabled)</FieldLabel>
              <Input
                value={maintenanceMessage}
                onChange={(e) => setMaintenanceMessage(e.target.value)}
                placeholder="Optional message shown to visitors during downtime"
              />
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200/80 bg-zinc-50 px-3.5 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
              <div>
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  Service Enabled
                </div>
                <div className="text-zinc-500 dark:text-zinc-400">
                  Turn off to put the public page and API into maintenance mode
                </div>
              </div>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 accent-zinc-900 dark:accent-zinc-100"
              />
            </label>

            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                <Save className="h-4 w-4" />
                <span>{saving ? "Saving..." : "Save Settings"}</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Encrypted API Credentials Card (for RapidAPI-backed services) */}
        {isApiBacked && (
          <Card className="lg:col-span-5">
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-zinc-500" />
                  RapidAPI Credentials
                </span>
              }
              description="Encrypted with AES-256-GCM before saving to PostgreSQL"
              action={
                service ? (
                  <StatusBadge
                    status={service.api_key_configured ? "configured" : "unconfigured"}
                    label={
                      service.api_key_source === "admin"
                        ? "Saved (DB)"
                        : service.api_key_source === "env"
                        ? "Using ENV"
                        : "Missing Key"
                    }
                  />
                ) : null
              }
            />
            <CardContent className="space-y-4">
              <div>
                <FieldLabel>RapidAPI Host</FieldLabel>
                <Input
                  value={apiHost}
                  onChange={(e) => setApiHost(e.target.value)}
                  placeholder={hostPlaceholder}
                  className="font-mono text-xs"
                />
              </div>

              <div>
                <FieldLabel>
                  {service?.has_db_api_key
                    ? "Rotate RapidAPI Key (leave blank to keep current)"
                    : "RapidAPI Key"}
                </FieldLabel>
                <Input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Paste x-rapidapi-key"
                  autoComplete="new-password"
                  className="font-mono text-xs"
                />
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 text-[11px] leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  Keys are never returned in API responses. Priority order: saved
                  encrypted DB key, then <code className="font-mono">RAPIDAPI_KEY</code>{" "}
                  environment variable.
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                {service?.has_db_api_key ? (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={saving}
                    onClick={handleClearDbKey}
                  >
                    Remove DB Key
                  </Button>
                ) : (
                  <span />
                )}
                <Button type="submit" disabled={saving}>
                  <Save className="h-4 w-4" />
                  <span>{saving ? "Saving..." : "Save Credentials"}</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </form>

      {/* Request Logs */}
      <div id="logs" className="mt-4 scroll-mt-20">
      <Card className="overflow-hidden">
        <CardHeader
          title="Recent Request Logs"
          description={
            service?.last_request_at
              ? `Last request: ${formatTime(service.last_request_at)}`
              : "IP addresses are hashed before storage"
          }
          action={
            logs.length > 0 ? (
              <Button
                variant="outline"
                size="sm"
                disabled={clearingLogs}
                onClick={handleClearLogs}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Logs
              </Button>
            ) : null
          }
        />

        {!logs.length ? (
          <EmptyState
            icon={<Activity className="h-4 w-4" />}
            title="No requests yet"
            description="Public requests to this service will appear here with status and latency."
          />
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80 md:hidden">
              {logs.map((log) => (
                <div key={log.id} className="space-y-1.5 p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge status={log.status} />
                    <span className="text-[11px] text-zinc-400">
                      {formatTime(log.created_at)}
                    </span>
                  </div>
                  <div className="truncate font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                    {log.target_summary || "—"}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span>HTTP {log.http_status ?? "—"}</span>
                    <span>{log.latency_ms != null ? `${log.latency_ms}ms` : "—"}</span>
                  </div>
                  {log.error_message && (
                    <div className="break-words text-[11px] text-rose-600 dark:text-rose-400">
                      {log.error_message}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200/80 bg-zinc-50/80 text-zinc-500 dark:border-zinc-800/80 dark:bg-zinc-900/80 dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Time</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Target</th>
                    <th className="px-4 py-2.5 font-medium">HTTP</th>
                    <th className="px-4 py-2.5 font-medium">Latency</th>
                    <th className="px-4 py-2.5 font-medium">Note / Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/60 dark:divide-zinc-800/60">
                  {logs.map((log) => (
                    <tr
                      key={log.id}
                      className="hover:bg-zinc-50/80 dark:hover:bg-zinc-900/40"
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 text-zinc-500 dark:text-zinc-400">
                        {formatTime(log.created_at)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <StatusBadge status={log.status} />
                      </td>
                      <td className="max-w-xs truncate px-4 py-2.5 font-mono text-zinc-700 dark:text-zinc-300">
                        {log.target_summary || "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-zinc-500 dark:text-zinc-400">
                        {log.http_status ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-zinc-500 dark:text-zinc-400">
                        {log.latency_ms != null ? `${log.latency_ms}ms` : "—"}
                      </td>
                      <td className="max-w-sm truncate px-4 py-2.5 text-zinc-500 dark:text-zinc-400">
                        {log.error_message || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
      </div>
    </AdminShell>
  );
}
