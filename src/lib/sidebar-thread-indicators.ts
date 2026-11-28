import { isThreadRunning } from "@/lib/roder-thread";
import { waitRequestsForThread } from "@/lib/roder-wait-requests";
import type { PendingWaitRequestsByThread, RoderThread, SubagentTraceView } from "@/types/roder";

export type ThreadNotificationDot = "attention" | "finished" | null;
export type UnreadFinishedThreads = Record<string, true>;

const attentionFlags = new Set(["approvalRequired", "userInputRequired", "planExitRequired"]);

export function threadNeedsAttention({
  thread,
  pendingWaitRequestsByThread,
  subagentTracesByThread,
}: {
  thread: Pick<RoderThread, "id" | "status"> | undefined;
  pendingWaitRequestsByThread?: PendingWaitRequestsByThread;
  subagentTracesByThread?: Record<string, readonly Pick<SubagentTraceView, "status">[]>;
}): boolean {
  if (!thread) {
    return false;
  }
  if (pendingWaitRequestsByThread && waitRequestsForThread(pendingWaitRequestsByThread, thread.id).length > 0) {
    return true;
  }
  if (thread.status.activeFlags.some((flag) => attentionFlags.has(flag))) {
    return true;
  }
  if (subagentTracesByThread?.[thread.id]?.some((trace) => trace.status === "waiting_for_approval")) {
    return true;
  }
  return false;
}

export function threadNotificationDot({
  thread,
  pendingWaitRequestsByThread,
  subagentTracesByThread,
  unreadFinishedThreads,
}: {
  thread: Pick<RoderThread, "id" | "status"> | undefined;
  pendingWaitRequestsByThread?: PendingWaitRequestsByThread;
  subagentTracesByThread?: Record<string, readonly Pick<SubagentTraceView, "status">[]>;
  unreadFinishedThreads?: UnreadFinishedThreads;
}): ThreadNotificationDot {
  if (!thread) {
    return null;
  }
  if (threadNeedsAttention({ thread, pendingWaitRequestsByThread, subagentTracesByThread })) {
    return "attention";
  }
  if (isThreadRunning(thread as RoderThread)) {
    return null;
  }
  if (unreadFinishedThreads?.[thread.id]) {
    return "finished";
  }
  return null;
}

export function markThreadUnreadFinished(unread: UnreadFinishedThreads, threadId: string): UnreadFinishedThreads {
  if (!threadId || unread[threadId]) {
    return unread;
  }
  return { ...unread, [threadId]: true };
}

export function clearThreadUnreadFinished(unread: UnreadFinishedThreads, threadId: string): UnreadFinishedThreads {
  if (!threadId || !unread[threadId]) {
    return unread;
  }
  const { [threadId]: _removed, ...rest } = unread;
  return rest;
}

export function viewedThreadIdForPathname(pathname: string): string {
  const normalized = pathname.replace(/\/+$/u, "");
  const match = /^\/threads\/([^/]+)$/u.exec(normalized);
  if (!match) {
    return "";
  }
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}
