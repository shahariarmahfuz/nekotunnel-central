"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Lock, Sparkles } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { Card, CardContent } from "@/components/ui/primitives";
import {
  FALLBACK_PUBLIC_SERVICES,
  getServiceIcon,
  type PublicService,
} from "@/config/services";

export default function PublicPortalPage() {
  const [services, setServices] = useState<PublicService[]>(
    FALLBACK_PUBLIC_SERVICES
  );

  useEffect(() => {
    let active = true;
    fetch("/api/services", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.services)) return;
        if (data.services.length > 0) {
          setServices(data.services);
        }
      })
      .catch(() => {
        // Keep static catalog fallback if backend is briefly unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="rounded-3xl border border-zinc-200/90 bg-white p-6 shadow-2xs dark:border-zinc-800/80 dark:bg-zinc-900/50 sm:p-8">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-[11px] font-medium text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
          <Sparkles className="h-3 w-3" />
          <span>All-in-one public tools &amp; tunnel hub</span>
        </div>

        <h1 className="mt-4 max-w-2xl text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-3xl">
          Fast public utilities and self-hosted tunnel tools in one place
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
          Pick a service below to get started. Administrators can enable, configure,
          and monitor every service from the unified control plane.
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <Link
            href="/tools/live-board"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white shadow-2xs transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          >
            <span>Open Live Board</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/tools/fb-downloader"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <span>Facebook Downloader</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/tools/ig-downloader"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <span>Instagram Downloader</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/docs"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <span>Tunnel CLI Docs</span>
          </Link>
          <Link
            href="/admin/login"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Admin Login</span>
          </Link>
        </div>
      </section>

      {/* Services Grid */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Available Services
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Live status synced with the admin control plane
            </p>
          </div>
          <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
            {services.length} service{services.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {services.map((service) => {
            const Icon = getServiceIcon(service.slug);
            const badgeStatus = !service.enabled
              ? "maintenance"
              : !service.configured
              ? "unconfigured"
              : "active";
            const badgeLabel = !service.enabled
              ? "Maintenance"
              : !service.configured
              ? "Setup needed"
              : "Live";

            return (
              <Link key={service.slug} href={service.public_path} className="group block">
                <Card className="h-full transition group-hover:border-zinc-400 dark:group-hover:border-zinc-600">
                  <CardContent className="flex h-full flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
                          <Icon className="h-5 w-5" />
                        </div>
                        <StatusBadge status={badgeStatus} label={badgeLabel} />
                      </div>
                      <h3 className="mt-4 text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                        {service.name}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                        {service.description}
                      </p>
                    </div>

                    <div className="flex items-center justify-between border-t border-zinc-100 pt-3 text-xs font-medium dark:border-zinc-800/80">
                      <span className="capitalize text-zinc-400 dark:text-zinc-500">
                        {service.category}
                      </span>
                      <span className="inline-flex items-center gap-1 text-zinc-900 transition group-hover:translate-x-0.5 dark:text-zinc-100">
                        Open
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
