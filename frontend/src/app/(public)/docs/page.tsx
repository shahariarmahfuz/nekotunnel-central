"use client";

import { DocsGuide } from "@/features/tunnel/DocsGuide";

export default function PublicDocsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-2xl">
          User Guide &amp; CLI Documentation
        </h1>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 sm:text-sm">
          Everything you need to install nekotunnel on your VM and forward any TCP port
        </p>
      </div>

      <DocsGuide mode="public" />
    </div>
  );
}
