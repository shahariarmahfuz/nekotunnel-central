"use client";

import { useParams } from "next/navigation";
import { ServiceAdminPanel } from "@/features/admin/ServiceAdminPanel";

export default function AdminServiceDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = Array.isArray(params.slug) ? params.slug[0] : params.slug;

  return <ServiceAdminPanel slug={slug} />;
}
