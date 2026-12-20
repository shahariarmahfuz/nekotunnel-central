"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ExternalLink, RefreshCw, Settings2 } from "lucide-react";
import { AdminShell } from "@/components/layout/AdminShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Button, Card, CardContent, Notice } from "@/components/ui/primitives";
import {
  getServiceAdminManagePath,
  getServiceIcon,
  type AdminService,
} from "@/config/services";
import { apiFetch, formatTime } from "@/lib/api";

export default function AdminServicesPage() {
  const [services, setServices] = useState<AdminService[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ services: AdminService[] }>(
        "/api/admin/services"
      );
      setServices(res.services || []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load services");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleService = async (svc: AdminService) => {
    setBusySlug(svc.slug);
    setError(null);
    try {
      const res = await apiFetch<{ service: AdminService }>(
        `/api/admin/services/${svc.slug}`,
        {
          method: "PATCH",
          body: JSON.stringify({ enabled: !svc.enabled }),
        }
      );
      setServices((prev) =>
        prev.map((item) => (item.slug === svc.slug ? res.service : item))
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to toggle service");
    } finally {
      setBusySlug(null);
    }
  };

  return (
    <AdminShell
      title="All Services"
      subtitle="Unified registry for every public tool and core service on this platform"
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

      <div className="grid gap-4 sm:grid-cols-2">
        {services.map((svc) => {
          const Icon = getServiceIcon(svc.slug);
          return (
            <Card key={svc.slug}>
              <CardContent className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {svc.name}
                      </h2>
                      <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {svc.slug}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge
                      status={svc.enabled ? "enabled" : "maintenance"}
                      label={svc.enabled ? "Enabled" : "Maintenance"}
                    />
                    {!svc.api_key_configured && (
                      <StatusBadge status="unconfigured" label="API Key Missing" />
                    )}
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {svc.description}
                </p>

                <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50 p-3 text-center text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
                  <div>
                    <div className="text-[10px] text-zinc-400">Requests</div>
                    <div className="mt-0.5 font-semibold tabular-nums">
                      {svc.total_requests}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-400">Success</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {svc.success_requests}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-400">Rate Limit</div>
                    <div className="mt-0.5 font-semibold tabular-nums">
                      {svc.rate_limit_per_min}/m
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-zinc-400">
                  Last request: {formatTime(svc.last_request_at)}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800/80">
                  <Link
                    href={getServiceAdminManagePath(svc.slug)}
                    className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Manage
                  </Link>
                  <Link
                    href={svc.public_path}
                    target="_blank"
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open
                  </Link>
                  <Button
                    size="sm"
                    variant={svc.enabled ? "danger" : "secondary"}
                    disabled={busySlug === svc.slug}
                    onClick={() => toggleService(svc)}
                  >
                    {svc.enabled ? "Disable" : "Enable"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </AdminShell>
  );
}
