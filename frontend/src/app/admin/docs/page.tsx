"use client";

import { AdminShell } from "@/components/layout/AdminShell";
import { DocsGuide } from "@/features/tunnel/DocsGuide";

export default function AdminDocsPage() {
  return (
    <AdminShell
      title="Docs & User Guide"
      subtitle="Setup walkthrough, CLI reference, and troubleshooting"
    >
      <DocsGuide mode="admin" />
    </AdminShell>
  );
}
