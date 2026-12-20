import type { LucideIcon } from "lucide-react";
import { Clapperboard, Download, NotebookPen, Radio, Wrench } from "lucide-react";

export type PublicService = {
  slug: string;
  name: string;
  description: string;
  category: string;
  public_path: string;
  enabled: boolean;
  maintenance_message: string | null;
  configured: boolean;
};

export type AdminService = {
  slug: string;
  name: string;
  description: string;
  category: string;
  public_path: string;
  admin_path: string;
  enabled: boolean;
  maintenance_message: string | null;
  rate_limit_per_min: number;
  api_host: string | null;
  has_db_api_key: boolean;
  has_env_api_key: boolean;
  api_key_configured: boolean;
  api_key_source: "admin" | "env" | "none" | string;
  total_requests: number;
  success_requests: number;
  failed_requests: number;
  last_request_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ServiceRequestLog = {
  id: string;
  service_slug: string;
  status: string;
  target_summary: string | null;
  client_ip_hash: string | null;
  http_status: number | null;
  latency_ms: number | null;
  error_message: string | null;
  created_at: string;
};

export function getServiceIcon(slug: string): LucideIcon {
  switch (slug) {
    case "fb-downloader":
      return Download;
    case "ig-downloader":
      return Clapperboard;
    case "live-board":
      return NotebookPen;
    case "tunnel":
      return Radio;
    default:
      return Wrench;
  }
}

export function getServiceAdminManagePath(slug: string): string {
  return `/admin/services/${slug}`;
}

export const FALLBACK_PUBLIC_SERVICES: PublicService[] = [
  {
    slug: "fb-downloader",
    name: "Facebook Video Downloader",
    description:
      "Download public Facebook videos and reels in Low (SD) and High (HD) quality.",
    category: "media",
    public_path: "/tools/fb-downloader",
    enabled: true,
    maintenance_message: null,
    configured: true,
  },
  {
    slug: "ig-downloader",
    name: "Instagram Video Downloader",
    description:
      "Download public Instagram reels, videos, and posts directly in HD.",
    category: "media",
    public_path: "/tools/ig-downloader",
    enabled: true,
    maintenance_message: null,
    configured: true,
  },
  {
    slug: "live-board",
    name: "Live Shared Board",
    description:
      "Real-time collaborative board — connect, write live together, and save notes for later.",
    category: "collaboration",
    public_path: "/tools/live-board",
    enabled: true,
    maintenance_message: null,
    configured: true,
  },
  {
    slug: "tunnel",
    name: "NekoTunnel",
    description:
      "Self-hosted Railway FRP/SSLH reverse TCP tunnel control plane and VM CLI docs.",
    category: "infrastructure",
    public_path: "/docs",
    enabled: true,
    maintenance_message: null,
    configured: true,
  },
];
