"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  AlertTriangle,
  Clapperboard,
  ClipboardPaste,
  Clock,
  Download,
  ExternalLink,
  Film,
  Loader2,
  X,
} from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Input,
  Notice,
} from "@/components/ui/primitives";
import type { PublicService } from "@/config/services";

type IgMediaItem = {
  id: string | null;
  media_type: string;
  download_url: string;
  thumbnail_url: string | null;
  width: number | null;
  height: number | null;
  duration: number | null;
};

type IgMediaResult = {
  id: string | null;
  source_url: string;
  media_type: string;
  caption: string | null;
  thumbnail_url: string | null;
  width: number | null;
  height: number | null;
  duration: number | null;
  download_url: string;
  items: IgMediaItem[];
};

function formatDuration(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function IgDownloaderTool() {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IgMediaResult | null>(null);
  const [serviceInfo, setServiceInfo] = useState<PublicService | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/services/ig-downloader/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) {
          setServiceInfo(data as PublicService);
        }
      })
      .catch(() => {
        // Ignore transient status fetch issues
      });
    return () => {
      active = false;
    };
  }, []);

  const isDisabled = serviceInfo !== null && !serviceInfo.enabled;
  const isUnconfigured = serviceInfo !== null && !serviceInfo.configured;

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        setError(null);
      }
    } catch {
      setError("Clipboard access was blocked. Please paste the link manually.");
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError("Please paste an Instagram reel, video, or post link.");
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch("/api/services/ig-downloader/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.media) {
        setError(data?.detail || `Failed to fetch Instagram media (HTTP ${res.status}).`);
        return;
      }

      setResult(data.media as IgMediaResult);
    } catch {
      setError("Network error while reaching the downloader service.");
    } finally {
      setLoading(false);
    }
  };

  const durationText = formatDuration(result?.duration);

  return (
    <div className="space-y-5">
      {/* Status banners */}
      {isDisabled && (
        <Notice tone="warning" className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-medium">Service temporarily unavailable</div>
            <p className="mt-0.5 opacity-90">
              {serviceInfo?.maintenance_message ||
                "Instagram Video Downloader is currently disabled for maintenance. Please check back later."}
            </p>
          </div>
        </Notice>
      )}

      {!isDisabled && isUnconfigured && (
        <Notice tone="info" className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-medium">API key not configured yet</div>
            <p className="mt-0.5 opacity-90">
              An administrator needs to configure the RapidAPI key in{" "}
              <span className="font-mono text-xs">Admin → Services → IG Downloader</span>{" "}
              before media can be fetched.
            </p>
          </div>
        </Notice>
      )}

      {/* Input Card */}
      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Clapperboard className="h-4 w-4 text-zinc-500" />
              Paste Instagram Reel, Video, or Post URL
            </span>
          }
          description="Supports public instagram.com/reel/..., instagram.com/p/..., and instagr.am/... links"
          action={
            serviceInfo ? (
              <StatusBadge
                status={
                  !serviceInfo.enabled
                    ? "maintenance"
                    : !serviceInfo.configured
                    ? "unconfigured"
                    : "active"
                }
                label={
                  !serviceInfo.enabled
                    ? "Maintenance"
                    : !serviceInfo.configured
                    ? "Setup Needed"
                    : "Online"
                }
              />
            ) : null
          }
        />
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  disabled={loading || isDisabled}
                  placeholder="https://www.instagram.com/reel/DhInpQWTz3z/"
                  className="pr-20"
                />
                <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                  {url ? (
                    <button
                      type="button"
                      onClick={() => {
                        setUrl("");
                        setError(null);
                      }}
                      title="Clear"
                      aria-label="Clear URL"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePaste}
                      disabled={loading || isDisabled}
                      title="Paste from clipboard"
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-[11px] font-medium text-zinc-600 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      <ClipboardPaste className="h-3 w-3" />
                      <span>Paste</span>
                    </button>
                  )}
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading || isDisabled}
                className="sm:w-44"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Fetching...</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" />
                    <span>Get Video</span>
                  </>
                )}
              </Button>
            </div>

            {error && <Notice tone="error">{error}</Notice>}
          </form>
        </CardContent>
      </Card>

      {/* Result Card */}
      {result && (
        <Card className="overflow-hidden">
          <CardHeader
            title={
              result.id
                ? `Instagram ${result.media_type === "image" ? "Media" : "Video"} · ${result.id}`
                : "Instagram Media"
            }
            description="Download directly from Instagram CDN with zero re-encoding"
            action={
              <a
                href={result.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <span>Source</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            }
          />
          <CardContent>
            <div className="grid gap-5 md:grid-cols-12">
              {/* Thumbnail */}
              <div className="md:col-span-5">
                <div className="relative overflow-hidden rounded-2xl border border-zinc-200/80 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950">
                  {result.thumbnail_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={result.thumbnail_url}
                      alt={result.caption || "Instagram preview"}
                      referrerPolicy="no-referrer"
                      className="max-h-96 w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-56 items-center justify-center text-zinc-400">
                      <Film className="h-10 w-10" />
                    </div>
                  )}

                  <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
                    {durationText && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-950/80 px-2 py-1 font-mono text-[11px] font-medium text-white backdrop-blur-sm">
                        <Clock className="h-3 w-3" />
                        {durationText}
                      </span>
                    )}
                    {result.width && result.height && (
                      <span className="rounded-lg bg-zinc-950/80 px-2 py-1 font-mono text-[11px] font-medium text-white backdrop-blur-sm">
                        {result.width}×{result.height}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Caption & Download Actions */}
              <div className="flex flex-col justify-center space-y-4 md:col-span-7">
                {result.caption && (
                  <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Caption
                    </div>
                    <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                      {result.caption}
                    </p>
                  </div>
                )}

                <div className="space-y-2.5">
                  <div className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    {result.items.length > 1
                      ? `Media Items (${result.items.length})`
                      : "Download Ready"}
                  </div>

                  {result.items.map((item, idx) => {
                    const itemDuration = formatDuration(item.duration);
                    const resolution =
                      item.width && item.height ? `${item.width}×${item.height}` : null;
                    return (
                      <div
                        key={`${item.id ?? "item"}-${idx}`}
                        className="rounded-2xl border border-zinc-200/90 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white dark:bg-zinc-100 dark:text-zinc-950">
                              {item.media_type}
                            </span>
                            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {result.items.length > 1
                                ? `Item #${idx + 1}`
                                : item.media_type === "image"
                                ? "Original Photo"
                                : "Original Quality (MP4)"}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                            {resolution && <span>{resolution}</span>}
                            {itemDuration && <span>· {itemDuration}</span>}
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <a
                            href={item.download_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            download
                            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white shadow-2xs transition hover:bg-zinc-800 active:scale-[0.99] dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                          >
                            <Download className="h-4 w-4" />
                            <span>
                              Download {item.media_type === "image" ? "Photo" : "Video"}
                            </span>
                          </a>
                          <CopyButton text={item.download_url} label="Copy Link" />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Tip: Direct CDN links are temporary and expire automatically. If a
                  video opens in the browser player, tap the three dots or right-click →
                  Save video as.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Supported Formats Info */}
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          {
            title: "Instagram Reels",
            example: "https://www.instagram.com/reel/DhInpQWTz3z/",
          },
          {
            title: "Video & Photo Posts",
            example: "https://www.instagram.com/p/ABC123xyz/",
          },
          {
            title: "Short Share Links",
            example: "https://instagr.am/reel/ABC123xyz/",
          },
        ].map((item) => (
          <div
            key={item.title}
            className="rounded-2xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-900/40"
          >
            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {item.title}
            </div>
            <div className="mt-1 truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              {item.example}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
