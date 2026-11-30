import { normalizedTimestamp } from "@/lib/relative-age";
import type { SwarmIssueStatus, SwarmOwnerRole, SwarmOwnerStatus } from "@/types/swarm";

export type SwarmStatusValue = SwarmOwnerStatus | SwarmIssueStatus;

export type SwarmOwnerAccent = {
  badgeClass: string;
  pillClass: string;
  dotClass: string;
  textClass: string;
  strokeClass: string;
};

const COORDINATOR_ACCENT: SwarmOwnerAccent = {
  badgeClass: "bg-foreground/[0.07] text-foreground ring-foreground/15 dark:bg-foreground/10 dark:ring-foreground/20",
  pillClass: "bg-foreground/[0.06] text-foreground ring-1 ring-foreground/15 dark:bg-foreground/10",
  dotClass: "bg-foreground/70",
  textClass: "text-foreground",
  strokeClass: "stroke-foreground/30",
};

const WORKER_ACCENT_PALETTE: readonly SwarmOwnerAccent[] = [
  {
    badgeClass:
      "bg-indigo-500/14 text-indigo-700 ring-indigo-500/25 dark:bg-indigo-400/16 dark:text-indigo-200 dark:ring-indigo-400/25",
    pillClass:
      "bg-secondary/55 text-foreground/90 ring-1 ring-inset ring-border/80 dark:bg-white/[0.045] dark:ring-white/[0.09]",
    dotClass: "bg-indigo-500 dark:bg-indigo-400",
    textClass: "text-indigo-700 dark:text-indigo-300",
    strokeClass: "stroke-indigo-500/60 dark:stroke-indigo-400/55",
  },
  {
    badgeClass:
      "bg-teal-500/14 text-teal-700 ring-teal-500/25 dark:bg-teal-400/16 dark:text-teal-200 dark:ring-teal-400/25",
    pillClass:
      "bg-secondary/55 text-foreground/90 ring-1 ring-inset ring-border/80 dark:bg-white/[0.045] dark:ring-white/[0.09]",
    dotClass: "bg-teal-500 dark:bg-teal-400",
    textClass: "text-teal-700 dark:text-teal-300",
    strokeClass: "stroke-teal-500/60 dark:stroke-teal-400/55",
  },
  {
    badgeClass: "bg-sky-500/14 text-sky-700 ring-sky-500/25 dark:bg-sky-400/16 dark:text-sky-200 dark:ring-sky-400/25",
    pillClass:
      "bg-secondary/55 text-foreground/90 ring-1 ring-inset ring-border/80 dark:bg-white/[0.045] dark:ring-white/[0.09]",
    dotClass: "bg-sky-500 dark:bg-sky-400",
    textClass: "text-sky-700 dark:text-sky-300",
    strokeClass: "stroke-sky-500/60 dark:stroke-sky-400/55",
  },
  {
    badgeClass:
      "bg-violet-500/14 text-violet-700 ring-violet-500/25 dark:bg-violet-400/16 dark:text-violet-200 dark:ring-violet-400/25",
    pillClass:
      "bg-secondary/55 text-foreground/90 ring-1 ring-inset ring-border/80 dark:bg-white/[0.045] dark:ring-white/[0.09]",
    dotClass: "bg-violet-500 dark:bg-violet-400",
    textClass: "text-violet-700 dark:text-violet-300",
    strokeClass: "stroke-violet-500/60 dark:stroke-violet-400/55",
  },
  {
    badgeClass:
      "bg-cyan-500/14 text-cyan-700 ring-cyan-500/25 dark:bg-cyan-400/16 dark:text-cyan-200 dark:ring-cyan-400/25",
    pillClass:
      "bg-secondary/55 text-foreground/90 ring-1 ring-inset ring-border/80 dark:bg-white/[0.045] dark:ring-white/[0.09]",
    dotClass: "bg-cyan-500 dark:bg-cyan-400",
    textClass: "text-cyan-700 dark:text-cyan-300",
    strokeClass: "stroke-cyan-500/60 dark:stroke-cyan-400/55",
  },
  {
    badgeClass:
      "bg-slate-500/14 text-slate-700 ring-slate-500/25 dark:bg-slate-400/16 dark:text-slate-200 dark:ring-slate-400/25",
    pillClass:
      "bg-secondary/55 text-foreground/90 ring-1 ring-inset ring-border/80 dark:bg-white/[0.045] dark:ring-white/[0.09]",
    dotClass: "bg-slate-500 dark:bg-slate-400",
    textClass: "text-slate-700 dark:text-slate-300",
    strokeClass: "stroke-slate-500/60 dark:stroke-slate-400/55",
  },
];

export function ownerAccent(handle: string, role: SwarmOwnerRole = "worker"): SwarmOwnerAccent {
  if (role === "coordinator") {
    return COORDINATOR_ACCENT;
  }
  const normalized = handle.replace(/^@+/u, "").trim().toLowerCase();
  let hash = 2166136261;
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= normalized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return WORKER_ACCENT_PALETTE[(hash >>> 0) % WORKER_ACCENT_PALETTE.length]!;
}

const OWNER_STATUS_LABELS: Record<SwarmOwnerStatus, string> = {
  running: "Running",
  queued: "Queued",
  waiting_for_approval: "Waiting approval",
  blocked: "Blocked",
  idle: "Idle",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

const ISSUE_STATUS_LABELS: Record<SwarmIssueStatus, string> = {
  blocked: "Blocked",
  in_progress: "In progress",
  open: "Open",
  completed: "Completed",
  failed: "Failed",
};

export function issueStatusLabel(status: SwarmIssueStatus): string {
  return ISSUE_STATUS_LABELS[status];
}

export function ownerStatusLabel(status: SwarmOwnerStatus): string {
  return OWNER_STATUS_LABELS[status];
}

export function defaultStatusLabel(status: SwarmStatusValue): string {
  if (status in ISSUE_STATUS_LABELS) {
    return ISSUE_STATUS_LABELS[status as SwarmIssueStatus];
  }
  return OWNER_STATUS_LABELS[status as SwarmOwnerStatus];
}

export function isOwnerActiveStatus(status: SwarmOwnerStatus): boolean {
  return status === "running" || status === "queued" || status === "waiting_for_approval" || status === "blocked";
}

export function isOwnerAttentionStatus(status: SwarmOwnerStatus): boolean {
  return status === "waiting_for_approval" || status === "blocked" || status === "failed";
}

export function isIssueAttentionStatus(status: SwarmIssueStatus): boolean {
  return status === "blocked" || status === "failed";
}

export function computeOwnerInitials(name: string, handle: string): string {
  const cleanHandle = handle.replace(/^@+/u, "").trim();
  const source = name.trim() || cleanHandle;
  if (!source) {
    return "AG";
  }
  const parts = source
    .replace(/^@+/u, "")
    .split(/[\s\-_/.:]+/u)
    .map((part) => part.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/gu, ""))
    .filter((part) => /[a-zA-Z0-9]/u.test(part));
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  const compact = parts[0] ?? source.replace(/[^a-zA-Z0-9]/gu, "");
  return (compact || "AG").slice(0, 2).toUpperCase();
}

export function formatOwnerDisplayLabel(name?: string | null, handle?: string | null): string {
  const trimmedName = name?.trim();
  if (trimmedName) {
    return trimmedName;
  }
  const cleanHandle = (handle ?? "").replace(/^@+/u, "").trim();
  if (!cleanHandle) {
    return "Owner";
  }
  const words = cleanHandle.replace(/[_-]+/gu, " ").replace(/\s+/gu, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function statusDotClass(status: SwarmStatusValue): string {
  switch (status) {
    case "running":
    case "in_progress":
      return "bg-emerald-500";
    case "waiting_for_approval":
    case "queued":
    case "blocked":
      return "bg-amber-400 dark:bg-amber-400/90";
    case "open":
      return "bg-sky-500";
    case "completed":
      return "bg-emerald-500/55";
    case "failed":
    case "idle":
    case "cancelled":
      return "bg-muted-foreground/55";
  }
}

export function statusPillToneClass(status: SwarmStatusValue): string {
  switch (status) {
    case "running":
    case "in_progress":
      return "bg-emerald-500/10 text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:text-emerald-300";
    case "waiting_for_approval":
    case "queued":
    case "blocked":
      return "bg-amber-500/10 text-amber-700 ring-1 ring-inset ring-amber-500/20 dark:text-amber-300";
    case "open":
      return "bg-sky-500/10 text-sky-700 ring-1 ring-inset ring-sky-500/20 dark:text-sky-300";
    case "failed":
      return "bg-secondary/80 text-foreground/80 ring-1 ring-inset ring-border/80 dark:bg-white/[0.06] dark:text-foreground/85";
    case "idle":
    case "completed":
    case "cancelled":
      return "bg-muted/50 text-muted-foreground ring-1 ring-inset ring-border/50";
  }
}

export function formatSwarmDuration(ms?: number): string | null {
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) {
    return null;
  }
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  const totalSeconds = ms / 1000;
  if (totalSeconds < 60) {
    return totalSeconds < 10 ? `${totalSeconds.toFixed(1)}s` : `${Math.round(totalSeconds)}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`;
}

export function formatSwarmTime(timestamp: number): string {
  const ms = normalizedTimestamp(timestamp);
  if (ms <= 0) {
    return "";
  }
  const date = new Date(ms);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

export function formatCompactTokens(totalTokens: number): string {
  if (!Number.isFinite(totalTokens) || totalTokens <= 0) {
    return "0 tok";
  }
  if (totalTokens < 1000) {
    return `${Math.round(totalTokens)} tok`;
  }
  if (totalTokens < 1_000_000) {
    const k = totalTokens / 1000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(1)}k tok`;
  }
  return `${(totalTokens / 1_000_000).toFixed(2)}M tok`;
}
