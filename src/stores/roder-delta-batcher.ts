import type { RoderNotification } from "@/types/roder";

const DEFAULT_FALLBACK_FRAME_MS = 16;

export const BATCHABLE_DELTA_METHODS = new Set<string>([
  "item/agentMessage/delta",
  "item/reasoning/delta",
  "item/reasoning/textDelta",
  "item/reasoning/summaryTextDelta",
  "item/commandExecution/outputDelta",
]);

export type DeltaBatcherScheduler = {
  schedule: (callback: () => void) => () => void;
};

export type RoderDeltaBatcherOptions = {
  onFlush: (notifications: RoderNotification[]) => void;
  scheduler?: DeltaBatcherScheduler;
  fallbackDelayMs?: number;
};

export type RoderDeltaBatcher = {
  /**
   * Buffers batchable streaming delta notifications for the next animation frame.
   * Returns `true` when buffered. For any non-delta notification, flushes all
   * pending deltas synchronously first and returns `false` so ordering is preserved.
   */
  push: (notification: RoderNotification) => boolean;
  /** Synchronously flushes any buffered deltas and cancels the scheduled frame. */
  flush: () => void;
  /** Drops buffered deltas and cancels any scheduled frame without flushing. */
  cancel: () => void;
  /** Number of coalesced notifications currently buffered. */
  pendingCount: () => number;
};

export function isBatchableDeltaNotification(notification: RoderNotification): boolean {
  return BATCHABLE_DELTA_METHODS.has(notification.method);
}

export function createRoderDeltaBatcher(options: RoderDeltaBatcherOptions): RoderDeltaBatcher {
  const { onFlush, scheduler, fallbackDelayMs = DEFAULT_FALLBACK_FRAME_MS } = options;
  let pending: RoderNotification[] = [];
  let cancelScheduled: (() => void) | null = null;

  function scheduleFlush(): void {
    if (cancelScheduled !== null) {
      return;
    }
    const run = () => {
      cancelScheduled = null;
      flush();
    };
    if (scheduler) {
      cancelScheduled = scheduler.schedule(run);
      return;
    }
    if (typeof globalThis.requestAnimationFrame === "function") {
      const frameId = globalThis.requestAnimationFrame(run);
      cancelScheduled = () => {
        globalThis.cancelAnimationFrame?.(frameId);
      };
      return;
    }
    const timer = setTimeout(run, fallbackDelayMs);
    (timer as { unref?: () => void }).unref?.();
    cancelScheduled = () => {
      clearTimeout(timer);
    };
  }

  function flush(): void {
    if (cancelScheduled !== null) {
      const stop = cancelScheduled;
      cancelScheduled = null;
      stop();
    }
    if (pending.length === 0) {
      return;
    }
    const batch = pending;
    pending = [];
    onFlush(batch);
  }

  function cancel(): void {
    if (cancelScheduled !== null) {
      const stop = cancelScheduled;
      cancelScheduled = null;
      stop();
    }
    pending = [];
  }

  function push(notification: RoderNotification): boolean {
    if (!isBatchableDeltaNotification(notification)) {
      flush();
      return false;
    }
    coalescePendingDelta(pending, notification);
    scheduleFlush();
    return true;
  }

  return {
    push,
    flush,
    cancel,
    pendingCount: () => pending.length,
  };
}

function coalescePendingDelta(pending: RoderNotification[], incoming: RoderNotification): void {
  if (pending.length === 0) {
    pending.push(incoming);
    return;
  }
  const merged = tryMergeDeltaNotification(pending[pending.length - 1], incoming);
  if (merged) {
    pending[pending.length - 1] = merged;
  } else {
    pending.push(incoming);
  }
}

function tryMergeDeltaNotification(previous: RoderNotification, incoming: RoderNotification): RoderNotification | null {
  if (previous.method !== incoming.method) {
    return null;
  }
  if (!isRecord(previous.params) || !isRecord(incoming.params)) {
    return null;
  }

  const mergedEnvelope = tryMergeItemDeltaEnvelope(previous.params, incoming.params);
  if (mergedEnvelope) {
    return { method: incoming.method, params: mergedEnvelope };
  }

  const mergedFlat = tryMergeFlatDelta(previous.params, incoming.params);
  if (mergedFlat) {
    return { method: incoming.method, params: mergedFlat };
  }

  return null;
}

function tryMergeItemDeltaEnvelope(
  previous: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> | null {
  if (!isRecord(previous.event) || !isRecord(incoming.event)) {
    return null;
  }
  if (
    previous.threadId !== incoming.threadId ||
    previous.turnId !== incoming.turnId ||
    previous.event.type !== "itemDelta" ||
    incoming.event.type !== "itemDelta" ||
    previous.event.itemId !== incoming.event.itemId
  ) {
    return null;
  }
  const prevDelta = previous.event.delta;
  const nextDelta = incoming.event.delta;
  if (!isRecord(prevDelta) || !isRecord(nextDelta)) {
    return null;
  }
  if (prevDelta.type !== nextDelta.type || typeof prevDelta.delta !== "string" || typeof nextDelta.delta !== "string") {
    return null;
  }
  if (prevDelta.phase !== nextDelta.phase || prevDelta.summaryIndex !== nextDelta.summaryIndex) {
    return null;
  }
  return {
    ...incoming,
    event: {
      ...incoming.event,
      delta: {
        ...nextDelta,
        delta: prevDelta.delta + nextDelta.delta,
      },
    },
  };
}

function tryMergeFlatDelta(
  previous: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> | null {
  if ("event" in previous || "event" in incoming) {
    return null;
  }
  if (
    previous.threadId !== incoming.threadId ||
    previous.turnId !== incoming.turnId ||
    previous.itemId !== incoming.itemId ||
    typeof previous.delta !== "string" ||
    typeof incoming.delta !== "string"
  ) {
    return null;
  }
  return {
    ...incoming,
    delta: previous.delta + incoming.delta,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}
