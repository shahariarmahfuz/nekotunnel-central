"use client";

import { RefreshCw, Rocket, Terminal, Trash2, Unlock } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { AgentPlan, type PlanStatus, type PlanTask } from "@/components/ui/agent-plan";
import { Button } from "@/components/ui/primitives";

export type TunnelSlotItem = {
  id: string;
  account_label: string | null;
  project_name: string;
  service_name: string;
  server_addr: string | null;
  server_port: number | null;
  remote_port: number;
  status: string;
  last_error: string | null;
};

function mapSlotStatus(status: string): PlanStatus {
  switch (status) {
    case "free":
      return "completed";
    case "busy":
    case "deploying":
      return "in-progress";
    case "tcp_pending":
      return "need-help";
    case "failed":
      return "failed";
    default:
      return "pending";
  }
}

export function TunnelSlotsPlan({
  slots,
  inspectingId,
  onAction,
  onInspect,
}: {
  slots: TunnelSlotItem[];
  inspectingId: string | null;
  onAction: (id: string, action: "refresh" | "redeploy" | "free" | "delete") => void;
  onInspect: (slot: TunnelSlotItem) => void;
}) {
  const tasks: PlanTask[] = slots.map((s) => {
    const planStatus = mapSlotStatus(s.status);
    const hasProxy = Boolean(s.server_addr && s.server_port);
    const isFailed = s.status === "failed";
    const isPendingTcp = s.status === "tcp_pending";

    const subtasks = [
      {
        id: "project",
        title: "Railway Project & Service",
        description: `Project "${s.project_name}" attached to ${s.account_label || "manual setup"} targeting service "${s.service_name}".`,
        status: isFailed && s.last_error?.toLowerCase().includes("project")
          ? "failed"
          : "completed",
        priority: "step 1",
        tools: [s.account_label ? "railway-cli" : "manual", s.service_name],
      },
      {
        id: "container",
        title: "FRP / SSLH Multiplexer Container",
        description: isFailed
          ? s.last_error || "Container deployment failed. Check Inspect logs or Redeploy."
          : s.status === "deploying"
          ? "Building and starting sslh-select + frps container on internal port 8080..."
          : "Runs sslh-select multiplexing TLS-wrapped frpc tunnels (:7000) and SSH/TCP (:6000).",
        status: isFailed
          ? "failed"
          : s.status === "deploying"
          ? "in-progress"
          : "completed",
        priority: "step 2",
        tools: ["sslh-select", "frps", "port:8080"],
      },
      {
        id: "tcp",
        title: "Public TCP Proxy Endpoint",
        description: hasProxy
          ? `Listening publicly at ${s.server_addr}:${s.server_port}`
          : "No TCP Proxy endpoint synced yet. Enable TCP Proxy on port 8080 in Railway and click Refresh TCP.",
        status: hasProxy ? "completed" : isFailed ? "failed" : "need-help",
        priority: "step 3",
        tools: hasProxy ? [`port:${s.server_port}`, "tcp-proxy"] : ["tcp_pending"],
        content:
          s.server_addr && s.server_port ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/60 px-2.5 py-2">
              <code className="break-all font-mono text-[11px] text-foreground">
                {s.server_addr}:{s.server_port}
              </code>
              <CopyButton
                text={`ssh user@${s.server_addr} -p ${s.server_port}`}
                label="Copy SSH"
              />
            </div>
          ) : undefined,
      },
      {
        id: "pool",
        title: "Pool Availability",
        description:
          s.status === "free"
            ? "Ready and idle in the pool. Clients running `nekotunnel tcp <port>` can claim this slot."
            : s.status === "busy"
            ? "Currently serving an active tunnel session."
            : isPendingTcp
            ? "Waiting for Railway TCP Proxy provisioning."
            : isFailed
            ? "Unavailable until redeployed or removed."
            : "Preparing slot...",
        status: planStatus,
        priority: s.status,
        tools: [`remote:${s.remote_port || 6000}`],
      },
    ];

    return {
      id: s.id,
      title: s.project_name,
      subtitle: `${s.account_label || "manual"} • ${s.service_name}${
        hasProxy ? ` • ${s.server_addr}:${s.server_port}` : ""
      }`,
      status: planStatus,
      statusLabel: s.status.replace(/_/g, " "),
      dependencies: s.account_label ? ["cli"] : ["manual"],
      subtasks,
      footer: (
        <div className="flex flex-wrap items-center gap-2">
          {s.account_label && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onAction(s.id, "refresh")}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh TCP
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onAction(s.id, "redeploy")}
              >
                <Rocket className="h-3.5 w-3.5" />
                Redeploy
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={inspectingId === s.id}
                onClick={() => onInspect(s)}
              >
                <Terminal className="h-3.5 w-3.5" />
                {inspectingId === s.id ? "Loading..." : "Inspect"}
              </Button>
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => onAction(s.id, "free")}
          >
            <Unlock className="h-3.5 w-3.5" />
            Free
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => onAction(s.id, "delete")}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </Button>
        </div>
      ),
    };
  });

  // Auto-expand the first slot (or failed slots) for quick visibility
  const defaultExpanded = slots
    .filter((s, idx) => idx === 0 || s.status === "failed" || s.status === "tcp_pending")
    .map((s) => s.id);

  return <AgentPlan tasks={tasks} defaultExpanded={defaultExpanded} className="rounded-none border-0 shadow-none" />;
}
