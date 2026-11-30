import { useSyncExternalStore } from "react";
import type { InferenceRoutingDecisionEvent, RoderNotification } from "@/types/roder";

const latestByThread = new Map<string, InferenceRoutingDecisionEvent>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function recordRoutingDecision(event: InferenceRoutingDecisionEvent): void {
  if (!event.threadId) {
    return;
  }
  latestByThread.set(event.threadId, event);
  emit();
}

export function recordRoutingDecisionFromNotification(notification: RoderNotification): boolean {
  if (notification.method !== "inference/routing/decision") {
    return false;
  }
  const params = notification.params;
  if (!params || typeof params !== "object") {
    return false;
  }
  const record = params as Record<string, unknown>;
  const threadId = typeof record.threadId === "string" ? record.threadId : "";
  const selectedSelection = record.selectedSelection;
  const decision = record.decision;
  if (
    !threadId ||
    !selectedSelection ||
    typeof selectedSelection !== "object" ||
    !decision ||
    typeof decision !== "object"
  ) {
    return false;
  }
  recordRoutingDecision(params as InferenceRoutingDecisionEvent);
  return true;
}

export function getLatestRoutingDecision(threadId: string): InferenceRoutingDecisionEvent | null {
  return threadId ? (latestByThread.get(threadId) ?? null) : null;
}

export function clearRoutingDecisions(threadId?: string): void {
  if (threadId) {
    if (latestByThread.delete(threadId)) {
      emit();
    }
    return;
  }
  if (latestByThread.size > 0) {
    latestByThread.clear();
    emit();
  }
}

export function subscribeRoutingDecisions(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLatestRoutingDecision(threadId: string): InferenceRoutingDecisionEvent | null {
  return useSyncExternalStore(
    subscribeRoutingDecisions,
    () => getLatestRoutingDecision(threadId),
    () => getLatestRoutingDecision(threadId),
  );
}
