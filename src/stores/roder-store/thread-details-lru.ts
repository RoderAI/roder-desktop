import { isThreadRunning } from "@/lib/roder-thread";
import type { ThreadHistoryState } from "@/lib/thread-history-state";
import type { PendingWaitRequestsByThread, RoderThread } from "@/types/roder";

export const MAX_CACHED_THREAD_DETAILS = 24;

export type ThreadDetailPinContext = {
  activeThreadId: string;
  threads: readonly RoderThread[];
  steeringThreadIds: Record<string, true>;
  pendingWaitRequestsByThread: PendingWaitRequestsByThread;
};

export type ThreadDetailsLruInput = ThreadDetailPinContext & {
  threadDetails: Record<string, RoderThread>;
  threadDetailsOrder: readonly string[];
  threadHistoryByThread?: Record<string, ThreadHistoryState>;
};

export type ThreadDetailsLruPatch = {
  threadDetails: Record<string, RoderThread>;
  threadDetailsOrder: string[];
  threadHistoryByThread?: Record<string, ThreadHistoryState>;
};

function hasStreamingTurnOrItem(thread: RoderThread | undefined): boolean {
  if (!thread?.turns?.length) {
    return false;
  }
  for (const turn of thread.turns) {
    if (turn.status === "inProgress") {
      return true;
    }
    for (const item of turn.items) {
      if (item.status === "inProgress") {
        return true;
      }
    }
  }
  return false;
}

export function isThreadDetailPinned(
  threadId: string,
  thread: RoderThread | undefined,
  context: ThreadDetailPinContext,
  runningSummaryIds?: ReadonlySet<string>,
): boolean {
  if (context.activeThreadId && threadId === context.activeThreadId) {
    return true;
  }
  if (isThreadRunning(thread)) {
    return true;
  }
  if (
    runningSummaryIds
      ? runningSummaryIds.has(threadId)
      : context.threads.some((t) => t.id === threadId && isThreadRunning(t))
  ) {
    return true;
  }
  if (context.steeringThreadIds[threadId]) {
    return true;
  }
  if ((context.pendingWaitRequestsByThread[threadId]?.length ?? 0) > 0) {
    return true;
  }
  if ((thread?.status.activeFlags?.length ?? 0) > 0) {
    return true;
  }
  return hasStreamingTurnOrItem(thread);
}

export function reconcileThreadDetailsOrder(
  threadDetails: Record<string, RoderThread>,
  order: readonly string[],
): string[] {
  const existingKeys = Object.keys(threadDetails);
  if (existingKeys.length === 0) {
    return order.length === 0 ? (order as string[]) : [];
  }

  const seen = new Set<string>();
  const kept: string[] = [];
  let matchesInputOrder = order.length === existingKeys.length;
  for (const id of order) {
    if (Object.hasOwn(threadDetails, id) && !seen.has(id)) {
      seen.add(id);
      kept.push(id);
    } else {
      matchesInputOrder = false;
    }
  }

  const untracked: string[] = [];
  for (const id of existingKeys) {
    if (!seen.has(id)) {
      untracked.push(id);
      matchesInputOrder = false;
    }
  }

  if (matchesInputOrder) {
    return order as string[];
  }
  return untracked.length > 0 ? [...untracked, ...kept] : kept;
}

export function touchThreadDetailOrder(order: readonly string[], threadId: string): string[] {
  if (!threadId) {
    return order as string[];
  }
  if (order.length > 0 && order[order.length - 1] === threadId) {
    return order as string[];
  }
  const next = order.filter((id) => id !== threadId);
  next.push(threadId);
  return next;
}

export function pruneThreadDetailsCache(
  input: ThreadDetailsLruInput,
  maxEntries = MAX_CACHED_THREAD_DETAILS,
): ThreadDetailsLruPatch {
  const order = reconcileThreadDetailsOrder(input.threadDetails, input.threadDetailsOrder);
  if (order.length <= maxEntries) {
    return {
      threadDetails: input.threadDetails,
      threadDetailsOrder: order,
      ...(input.threadHistoryByThread ? { threadHistoryByThread: input.threadHistoryByThread } : {}),
    };
  }

  const runningSummaryIds = new Set<string>();
  for (const thread of input.threads) {
    if (isThreadRunning(thread)) {
      runningSummaryIds.add(thread.id);
    }
  }

  let excess = order.length - maxEntries;
  const evicted = new Set<string>();
  const nextOrder: string[] = [];

  for (const id of order) {
    if (excess > 0 && !isThreadDetailPinned(id, input.threadDetails[id], input, runningSummaryIds)) {
      evicted.add(id);
      excess -= 1;
    } else {
      nextOrder.push(id);
    }
  }

  if (evicted.size === 0) {
    return {
      threadDetails: input.threadDetails,
      threadDetailsOrder: order,
      ...(input.threadHistoryByThread ? { threadHistoryByThread: input.threadHistoryByThread } : {}),
    };
  }

  const nextDetails: Record<string, RoderThread> = {};
  for (const id of nextOrder) {
    const detail = input.threadDetails[id];
    if (detail) {
      nextDetails[id] = detail;
    }
  }

  let nextHistory = input.threadHistoryByThread;
  if (nextHistory) {
    let historyChanged = false;
    for (const id of evicted) {
      if (Object.hasOwn(nextHistory, id)) {
        historyChanged = true;
        break;
      }
    }
    if (historyChanged) {
      const prunedHistory: Record<string, ThreadHistoryState> = {};
      for (const [id, value] of Object.entries(nextHistory)) {
        if (!evicted.has(id)) {
          prunedHistory[id] = value;
        }
      }
      nextHistory = prunedHistory;
    }
  }

  return {
    threadDetails: nextDetails,
    threadDetailsOrder: nextOrder,
    ...(nextHistory ? { threadHistoryByThread: nextHistory } : {}),
  };
}

export type ThreadDetailsLruOverrides = Partial<
  Pick<
    ThreadDetailsLruInput,
    "activeThreadId" | "threads" | "steeringThreadIds" | "pendingWaitRequestsByThread" | "threadHistoryByThread"
  >
> & {
  threadDetails?: Record<string, RoderThread>;
  threadDetailsOrder?: readonly string[];
  /** Whether to move `threadId` to the most-recently-used position when already cached. Defaults to true. */
  touch?: boolean;
};

export function upsertThreadDetailCache(
  state: ThreadDetailsLruInput,
  threadId: string,
  thread: RoderThread,
  overrides: ThreadDetailsLruOverrides = {},
): ThreadDetailsLruPatch {
  const baseDetails = overrides.threadDetails ?? state.threadDetails;
  const baseOrder = overrides.threadDetailsOrder ?? state.threadDetailsOrder;
  const alreadyPresent = Object.hasOwn(baseDetails, threadId);
  const nextDetails = { ...baseDetails, [threadId]: thread };
  const reconciled = reconcileThreadDetailsOrder(baseDetails, baseOrder);
  const touchedOrder =
    overrides.touch === false && alreadyPresent ? reconciled : touchThreadDetailOrder(reconciled, threadId);
  return pruneThreadDetailsCache({
    activeThreadId: overrides.activeThreadId ?? state.activeThreadId,
    threads: overrides.threads ?? state.threads,
    steeringThreadIds: overrides.steeringThreadIds ?? state.steeringThreadIds,
    pendingWaitRequestsByThread: overrides.pendingWaitRequestsByThread ?? state.pendingWaitRequestsByThread,
    threadHistoryByThread: overrides.threadHistoryByThread ?? state.threadHistoryByThread,
    threadDetails: nextDetails,
    threadDetailsOrder: touchedOrder,
  });
}

export function removeThreadDetailCache(
  threadDetails: Record<string, RoderThread>,
  threadDetailsOrder: readonly string[],
  threadId: string,
): { threadDetails: Record<string, RoderThread>; threadDetailsOrder: string[] } {
  const { [threadId]: _removed, ...rest } = threadDetails;
  return {
    threadDetails: rest,
    threadDetailsOrder: threadDetailsOrder.filter((id) => id !== threadId),
  };
}
