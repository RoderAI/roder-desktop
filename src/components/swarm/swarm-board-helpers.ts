import { issueStatusLabel } from "@/components/swarm/swarm-ui-format";
import { cn } from "@/lib/utils";
import type {
  SwarmBoardEntry,
  SwarmBoardEntryKind,
  SwarmIssue,
  SwarmIssueSource,
  SwarmIssueStatus,
  SwarmOwner,
  SwarmSnapshot,
} from "@/types/swarm";

export type BoardKindFilter = "all" | "dispatches" | "messages" | "claims" | "final";
export type BoardOrder = "newest" | "oldest";

export type StatusIssueGroup = {
  status: SwarmIssueStatus;
  issues: SwarmIssue[];
};

export type OwnerIssueGroup = {
  key: string;
  owner: SwarmOwner | null;
  fallbackHandle?: string;
  fallbackName?: string;
  issues: SwarmIssue[];
};

export const UNASSIGNED_FILTER = "unassigned";
export const LONG_POST_CHAR_LIMIT = 420;
export const LONG_POST_LINE_LIMIT = 6;

export const KIND_FILTERS: readonly { id: BoardKindFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "dispatches", label: "Dispatches" },
  { id: "messages", label: "Messages" },
  { id: "claims", label: "Claims" },
  { id: "final", label: "Final" },
];

export const STATUS_PRIORITY_ORDER: readonly SwarmIssueStatus[] = [
  "blocked",
  "in_progress",
  "open",
  "failed",
  "completed",
];

const pillBaseClass =
  "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function filterPillClass(active: boolean): string {
  return cn(
    pillBaseClass,
    active
      ? "bg-accent/75 font-semibold text-foreground ring-1 ring-border/70"
      : "bg-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground",
  );
}

export function normalizeHandle(handle: string): string {
  return handle.trim().replace(/^@+/u, "");
}

export function formatHandle(handle: string): string {
  const normalized = normalizeHandle(handle);
  return normalized ? `@${normalized}` : "@unknown";
}

export function normalizeChannel(channel: string): string {
  return channel.trim().replace(/^#+/u, "");
}

export function formatChannel(channel: string): string {
  const normalized = normalizeChannel(channel);
  return normalized ? `#${normalized}` : "#general";
}

export function formatIssueKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "#";
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}

export function ownerInitials(label: string): string {
  const cleaned = normalizeHandle(label)
    .replace(/[^a-zA-Z0-9]+/gu, " ")
    .trim();
  if (!cleaned) return "?";
  const parts = cleaned.split(/\s+/u);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function boardKindLabel(kind: SwarmBoardEntryKind): string {
  switch (kind) {
    case "task":
      return "Task";
    case "message":
      return "Message";
    case "handoff":
      return "Handoff";
    case "claim":
      return "Claim";
    case "final_answer":
      return "Final answer";
    case "lifecycle":
      return "Lifecycle";
  }
}

export function boardKindChipClass(kind: SwarmBoardEntryKind): string | undefined {
  switch (kind) {
    case "task":
      return "bg-sky-500/10 text-sky-700 dark:text-sky-400";
    case "handoff":
      return "bg-violet-500/10 text-violet-700 dark:text-violet-400";
    case "claim":
      return "bg-amber-500/10 text-amber-700 dark:text-amber-400";
    case "final_answer":
      return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
    case "message":
    case "lifecycle":
      return undefined;
  }
}

export function issueSourceLabel(source: SwarmIssueSource): string {
  switch (source) {
    case "board_work":
      return "Board work";
    case "team_task":
      return "Team task";
    case "task_ledger":
      return "Task ledger";
    case "agent_swarm":
      return "Swarm fanout";
    case "delegation":
      return "Delegation";
  }
}

export function workStatusToIssueStatus(workStatus: "open" | "claimed" | "completed"): SwarmIssueStatus {
  if (workStatus === "claimed") return "in_progress";
  if (workStatus === "completed") return "completed";
  return "open";
}

export function isLongBoardText(text: string): boolean {
  return text.length > LONG_POST_CHAR_LIMIT || text.split("\n").length > LONG_POST_LINE_LIMIT;
}

export function previewBoardText(text: string): string {
  const lines = text.trim().split("\n");
  const clippedLines = lines.slice(0, LONG_POST_LINE_LIMIT).join("\n");
  if (clippedLines.length <= LONG_POST_CHAR_LIMIT) {
    return lines.length > LONG_POST_LINE_LIMIT ? `${clippedLines}…` : clippedLines;
  }
  return `${clippedLines.slice(0, LONG_POST_CHAR_LIMIT - 3).trimEnd()}…`;
}

export function deduplicateHandles(handles: string[]): { key: string; handle: string }[] {
  const seen = new Set<string>();
  const result: { key: string; handle: string }[] = [];
  for (const raw of handles) {
    const handle = normalizeHandle(raw);
    const key = handle.toLowerCase();
    if (!handle || seen.has(key)) continue;
    seen.add(key);
    result.push({ key, handle });
  }
  return result;
}

export function buildOwnerIndexes(owners: SwarmOwner[]): {
  ownerById: Map<string, SwarmOwner>;
  ownerByHandle: Map<string, SwarmOwner>;
} {
  const ownerById = new Map<string, SwarmOwner>();
  const ownerByHandle = new Map<string, SwarmOwner>();
  for (const owner of owners) {
    ownerById.set(owner.id, owner);
    ownerByHandle.set(normalizeHandle(owner.handle).toLowerCase(), owner);
  }
  return { ownerById, ownerByHandle };
}

export function resolveIssueOwner(
  issue: SwarmIssue,
  ownerById: Map<string, SwarmOwner>,
  ownerByHandle: Map<string, SwarmOwner>,
): SwarmOwner | null {
  if (issue.ownerId) {
    const byId = ownerById.get(issue.ownerId);
    if (byId) return byId;
  }
  if (issue.ownerHandle) {
    const byHandle = ownerByHandle.get(normalizeHandle(issue.ownerHandle).toLowerCase());
    if (byHandle) return byHandle;
  }
  return null;
}

function isIssueUnassigned(issue: SwarmIssue, resolvedOwner: SwarmOwner | null): boolean {
  return !resolvedOwner && !issue.ownerHandle?.trim() && !issue.ownerId?.trim();
}

export function buildBoardIndexes(snapshot: SwarmSnapshot): {
  ownerById: Map<string, SwarmOwner>;
  ownerByHandle: Map<string, SwarmOwner>;
  entrySeqByPostId: Map<string, number>;
  normalizedChannels: string[];
  lifecycleCount: number;
} {
  const { ownerById, ownerByHandle } = buildOwnerIndexes(snapshot.owners);
  const entrySeqByPostId = new Map<string, number>();
  let lifecycleCount = 0;

  for (const entry of snapshot.board) {
    entrySeqByPostId.set(entry.id, entry.seq);
    if (entry.postId) entrySeqByPostId.set(entry.postId, entry.seq);
    if (entry.kind === "lifecycle") lifecycleCount += 1;
  }

  const channelSet = new Set<string>();
  const normalizedChannels: string[] = [];
  for (const rawChannel of snapshot.channels) {
    const normalized = normalizeChannel(rawChannel);
    const key = normalized.toLowerCase();
    if (normalized && !channelSet.has(key)) {
      channelSet.add(key);
      normalizedChannels.push(normalized);
    }
  }

  return { ownerById, ownerByHandle, entrySeqByPostId, normalizedChannels, lifecycleCount };
}

export function collectBoardHandles(snapshot: SwarmSnapshot, ownerFilter: string | null): string[] {
  const present = new Map<string, string>();
  for (const entry of snapshot.board) {
    const candidates = [entry.fromHandle, ...entry.toHandles, entry.workOwnerHandle ?? ""];
    for (const raw of candidates) {
      const normalized = normalizeHandle(raw);
      const key = normalized.toLowerCase();
      if (!normalized || key === "all") continue;
      if (!present.has(key)) present.set(key, normalized);
    }
  }
  const ordered: string[] = [];
  const added = new Set<string>();
  for (const owner of snapshot.owners) {
    const normalized = normalizeHandle(owner.handle);
    const key = normalized.toLowerCase();
    if (present.has(key) && !added.has(key)) {
      ordered.push(normalized);
      added.add(key);
    }
  }
  for (const [key, handle] of present) {
    if (!added.has(key)) {
      ordered.push(handle);
      added.add(key);
    }
  }
  if (ownerFilter) {
    const normalized = normalizeHandle(ownerFilter);
    const key = normalized.toLowerCase();
    if (normalized && key !== UNASSIGNED_FILTER && !added.has(key)) {
      ordered.push(normalized);
    }
  }
  return ordered;
}

function matchesBoardKindFilter(entry: SwarmBoardEntry, filter: BoardKindFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "dispatches":
      return entry.kind === "task" || entry.kind === "handoff";
    case "messages":
      return entry.kind === "message";
    case "claims":
      return entry.kind === "claim" || Boolean(entry.workStatus);
    case "final":
      return entry.kind === "final_answer";
  }
}

function matchesBoardOwnerFilter(entry: SwarmBoardEntry, ownerFilter: string | null): boolean {
  if (!ownerFilter) return true;
  const normalizedFilter = normalizeHandle(ownerFilter).toLowerCase();
  if (normalizedFilter === UNASSIGNED_FILTER) {
    return entry.workStatus === "open" && !entry.workOwnerHandle;
  }
  if (normalizeHandle(entry.fromHandle).toLowerCase() === normalizedFilter) return true;
  if (entry.toHandles.some((handle) => normalizeHandle(handle).toLowerCase() === normalizedFilter)) return true;
  if (entry.workOwnerHandle && normalizeHandle(entry.workOwnerHandle).toLowerCase() === normalizedFilter) return true;
  return false;
}

function matchesBoardSearchQuery(entry: SwarmBoardEntry, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    `#${entry.seq}`,
    entry.fromHandle,
    ...entry.toHandles,
    entry.channel ?? "",
    boardKindLabel(entry.kind),
    entry.text,
    entry.workStatus ?? "",
    entry.workOwnerHandle ?? "",
    entry.workEvidence ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}

export function filterAndSortBoardEntries(
  board: SwarmBoardEntry[],
  options: {
    ownerFilter: string | null;
    activeChannel: string | null;
    kindFilter: BoardKindFilter;
    query: string;
    showLifecycle: boolean;
    order: BoardOrder;
  },
): { orderedEntries: SwarmBoardEntry[]; hiddenLifecycleMatches: number } {
  const matched = board.filter((entry) => {
    if (!matchesBoardOwnerFilter(entry, options.ownerFilter)) return false;
    if (
      options.activeChannel &&
      normalizeChannel(entry.channel ?? "").toLowerCase() !== options.activeChannel.toLowerCase()
    ) {
      return false;
    }
    return matchesBoardKindFilter(entry, options.kindFilter) && matchesBoardSearchQuery(entry, options.query);
  });

  const visible = matched.filter((entry) => (entry.kind === "lifecycle" ? options.showLifecycle : true));
  const orderedEntries =
    options.order === "newest"
      ? [...visible].sort((a, b) => b.seq - a.seq || b.timestamp - a.timestamp)
      : [...visible].sort((a, b) => a.seq - b.seq || a.timestamp - b.timestamp);

  return { orderedEntries, hiddenLifecycleMatches: matched.length - visible.length };
}

export function filterSwarmIssues(
  issues: SwarmIssue[],
  ownerById: Map<string, SwarmOwner>,
  ownerByHandle: Map<string, SwarmOwner>,
  ownerFilter: string | null,
  query: string,
): SwarmIssue[] {
  const needle = query.trim().toLowerCase();
  const normalizedFilter = ownerFilter ? normalizeHandle(ownerFilter).toLowerCase() : null;

  return issues.filter((issue) => {
    const resolved = resolveIssueOwner(issue, ownerById, ownerByHandle);
    if (normalizedFilter) {
      if (normalizedFilter === UNASSIGNED_FILTER) {
        if (!isIssueUnassigned(issue, resolved)) return false;
      } else {
        const effectiveHandle = normalizeHandle(resolved?.handle ?? issue.ownerHandle ?? "").toLowerCase();
        if (effectiveHandle !== normalizedFilter) return false;
      }
    }
    if (!needle) return true;
    const haystack = [
      formatIssueKey(issue.key),
      issue.title,
      issue.description ?? "",
      issue.evidence ?? "",
      issue.channel ?? "",
      issueSourceLabel(issue.source),
      issueStatusLabel(issue.status),
      resolved?.name ?? issue.ownerName ?? "",
      resolved?.handle ?? issue.ownerHandle ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function collectIssueOwnerHandles(
  snapshot: SwarmSnapshot,
  ownerById: Map<string, SwarmOwner>,
  ownerByHandle: Map<string, SwarmOwner>,
  ownerFilter: string | null,
): { handles: string[]; hasUnassigned: boolean } {
  const present = new Map<string, string>();
  let hasUnassigned = false;

  for (const issue of snapshot.issues) {
    const resolved = resolveIssueOwner(issue, ownerById, ownerByHandle);
    if (isIssueUnassigned(issue, resolved)) {
      hasUnassigned = true;
      continue;
    }
    const handle = normalizeHandle(resolved?.handle ?? issue.ownerHandle ?? "");
    const key = handle.toLowerCase();
    if (handle && !present.has(key)) {
      present.set(key, handle);
    }
  }

  const ordered: string[] = [];
  const added = new Set<string>();
  for (const owner of snapshot.owners) {
    const handle = normalizeHandle(owner.handle);
    const key = handle.toLowerCase();
    if (present.has(key) && !added.has(key)) {
      ordered.push(handle);
      added.add(key);
    }
  }
  for (const [key, handle] of present) {
    if (!added.has(key)) {
      ordered.push(handle);
      added.add(key);
    }
  }
  if (ownerFilter) {
    const normalized = normalizeHandle(ownerFilter);
    const key = normalized.toLowerCase();
    if (key === UNASSIGNED_FILTER) {
      hasUnassigned = true;
    } else if (normalized && !added.has(key)) {
      ordered.push(normalized);
    }
  }
  return { handles: ordered, hasUnassigned };
}

export function buildStatusGroups(issues: SwarmIssue[]): StatusIssueGroup[] {
  return STATUS_PRIORITY_ORDER.map((status) => ({
    status,
    issues: issues.filter((issue) => issue.status === status),
  })).filter((group) => group.issues.length > 0);
}

export function buildOwnerGroups(
  issues: SwarmIssue[],
  owners: SwarmOwner[],
  ownerById: Map<string, SwarmOwner>,
  ownerByHandle: Map<string, SwarmOwner>,
): OwnerIssueGroup[] {
  const byKey = new Map<string, OwnerIssueGroup>();
  const unassignedIssues: SwarmIssue[] = [];

  for (const issue of issues) {
    const resolved = resolveIssueOwner(issue, ownerById, ownerByHandle);
    if (resolved) {
      const key = `owner:${resolved.id}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.issues.push(issue);
      } else {
        byKey.set(key, { key, owner: resolved, issues: [issue] });
      }
      continue;
    }
    const rawHandle = normalizeHandle(issue.ownerHandle ?? "");
    if (rawHandle) {
      const key = `handle:${rawHandle.toLowerCase()}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.issues.push(issue);
      } else {
        byKey.set(key, {
          key,
          owner: null,
          fallbackHandle: rawHandle,
          fallbackName: issue.ownerName ?? undefined,
          issues: [issue],
        });
      }
      continue;
    }
    unassignedIssues.push(issue);
  }

  const ordered: OwnerIssueGroup[] = [];
  const added = new Set<string>();
  for (const owner of owners) {
    const key = `owner:${owner.id}`;
    const group = byKey.get(key);
    if (group) {
      ordered.push(group);
      added.add(key);
    }
  }
  for (const [key, group] of byKey) {
    if (!added.has(key)) {
      ordered.push(group);
    }
  }
  if (unassignedIssues.length > 0) {
    ordered.push({ key: "unassigned", owner: null, issues: unassignedIssues });
  }
  return ordered;
}

export function findRelatedBoardEntries(
  issue: SwarmIssue,
  resolvedOwner: SwarmOwner | null,
  board: SwarmBoardEntry[],
): SwarmBoardEntry[] {
  const exactPostMatches: SwarmBoardEntry[] = [];
  const ownerMatches: SwarmBoardEntry[] = [];
  const ownerHandleLower = normalizeHandle(resolvedOwner?.handle ?? issue.ownerHandle ?? "").toLowerCase();

  for (const entry of board) {
    if (
      issue.postId &&
      (entry.postId === issue.postId || entry.id === issue.postId || entry.replyToId === issue.postId)
    ) {
      exactPostMatches.push(entry);
      continue;
    }
    if (!ownerHandleLower || entry.kind === "lifecycle") continue;
    const involvesOwner =
      normalizeHandle(entry.fromHandle).toLowerCase() === ownerHandleLower ||
      normalizeHandle(entry.workOwnerHandle ?? "").toLowerCase() === ownerHandleLower ||
      entry.toHandles.some((handle) => normalizeHandle(handle).toLowerCase() === ownerHandleLower);
    if (involvesOwner) {
      ownerMatches.push(entry);
    }
  }

  if (exactPostMatches.length > 0) {
    return exactPostMatches.slice(-6).reverse();
  }
  return ownerMatches.slice(-5).reverse();
}
