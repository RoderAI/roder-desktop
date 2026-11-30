import { roderIpc } from "@/lib/roder-ipc";
import { resolveReasoningEffort, visibleModelsFor } from "@/lib/roder-models";
import { patchThread, sortThreadsByUpdatedAt } from "@/lib/roder-thread";
import type {
  AgentBackendId,
  PolicyMode,
  QueuedPrompt,
  ReasoningEffort,
  RoderModel,
  RoderNotification,
  RoderThread,
  RoderThreadGoal,
  RoderThreadItemEvent,
  RoderTurn,
} from "@/types/roder";
import type { RoderStore, RoderStoreSet } from "./types";

export function threadBackendFor(thread: RoderThread | undefined): AgentBackendId {
  if (thread?.agentBackend) {
    return thread.agentBackend;
  }
  if (thread?.modelProvider === "pi") return "pi";
  if (thread?.modelProvider === "antigravity") {
    return "antigravity";
  }
  return "roder";
}

export function modelsForBackend(
  state: Pick<RoderStore, "models" | "hiddenModelIds" | "agentBackends">,
  backend: AgentBackendId,
): RoderModel[] {
  if (backend === "roder") {
    return visibleModelsFor(state.models, state.hiddenModelIds);
  }
  return state.agentBackends[backend]?.models ?? [];
}

export function defaultModelForBackend(
  state: Pick<RoderStore, "models" | "hiddenModelIds" | "agentBackends" | "defaultModel" | "defaultModelProvider">,
  backend: AgentBackendId,
): RoderModel | undefined {
  const candidates = modelsForBackend(state, backend);
  if (backend === "roder") {
    return (
      candidates.find(
        (model) => model.id === state.defaultModel && model.modelProvider === state.defaultModelProvider,
      ) ??
      candidates.find((model) => model.isDefault) ??
      candidates[0]
    );
  }
  return candidates.find((model) => model.isDefault) ?? candidates[0];
}

export function settleRunningThread(thread: RoderThread): RoderThread {
  if (thread.status.type !== "running") {
    return thread;
  }
  return { ...thread, status: { type: "idle", activeTurnId: null, activeFlags: [] } };
}

export function settleRunningThreads(threads: RoderThread[]): RoderThread[] {
  return threads.map(settleRunningThread);
}

// Keeps the effort name the engine reported (none, minimal, max, ultra, ...). Whether a model accepts
// it is decided per model by resolveReasoningEffort when a request is sent.
export function normalizeReasoningEffort(value: string | undefined | null): ReasoningEffort {
  const trimmed = value?.trim();
  return trimmed ? trimmed : "medium";
}

export function reasoningForModel(
  models: RoderModel[],
  provider: string,
  model: string,
  requested: string | null | undefined,
): ReasoningEffort | null {
  const record = models.find((candidate) => candidate.id === model && candidate.modelProvider === provider);
  return resolveReasoningEffort(record, requested);
}

export function normalizePolicyMode(value: string | undefined): PolicyMode {
  if (value === "default" || value === "accept_all" || value === "plan" || value === "bypass") {
    return value;
  }
  if (value === "accept_edits" || value === "accept-edits" || value === "accept-all") {
    return "accept_all";
  }
  return "accept_all";
}

export function realThreads(threads: RoderThread[]): RoderThread[] {
  const deduped = new Map<string, RoderThread>();
  for (const thread of threads) {
    if (thread.id.startsWith("demo-")) {
      continue;
    }
    const existing = deduped.get(thread.id);
    if (!existing || thread.updatedAt >= existing.updatedAt) {
      deduped.set(thread.id, thread);
    }
  }
  return sortThreadsByUpdatedAt([...deduped.values()]);
}

export function firstThreadId(threads: RoderThread[], fallback: string): string {
  return threads[0]?.id ?? fallback;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function notificationParams(notification: RoderNotification): Record<string, unknown> {
  return isRecord(notification.params) ? notification.params : {};
}

export function isItemEventNotification(method: string): boolean {
  return (
    method === "item/started" ||
    method === "item/completed" ||
    method === "item/agentMessage/delta" ||
    method === "item/reasoning/textDelta" ||
    method === "item/reasoning/summaryPartAdded" ||
    method === "item/reasoning/summaryTextDelta"
  );
}

export function threadItemEventParam(params: Record<string, unknown>): RoderThreadItemEvent | null {
  if (
    typeof params.seq !== "number" ||
    typeof params.eventId !== "string" ||
    typeof params.threadId !== "string" ||
    typeof params.turnId !== "string" ||
    typeof params.timestamp !== "string" ||
    !isRecord(params.event) ||
    typeof params.event.type !== "string"
  ) {
    return null;
  }
  return params as RoderThreadItemEvent;
}

export function threadForState(state: RoderStore, threadId: string): RoderThread | undefined {
  return state.threadDetails[threadId] ?? state.threads.find((thread) => thread.id === threadId);
}

export function upsertTurn(thread: RoderThread | undefined, incoming: RoderTurn): RoderThread | undefined {
  if (!thread) {
    return thread;
  }
  const turns = thread.turns ? [...thread.turns] : [];
  const index = turns.findIndex((turn) => turn.id === incoming.id);
  if (index === -1) {
    turns.push(incoming);
  } else {
    turns[index] = {
      ...turns[index],
      ...incoming,
      items: incoming.items.length ? incoming.items : turns[index].items,
    };
  }
  return { ...thread, turns };
}

export function completeTurn(
  thread: RoderThread | undefined,
  turnId: string,
  turnPatch: Record<string, unknown>,
): RoderThread | undefined {
  if (!thread) {
    return thread;
  }
  const turns = thread.turns ? [...thread.turns] : [];
  const index = turns.findIndex((turn) => turn.id === turnId);
  const status = turnStatusParam(turnPatch.status);
  const error = turnErrorParam(turnPatch.error);
  const completedAt = typeof turnPatch.completedAt === "number" ? turnPatch.completedAt : null;
  const durationMs = typeof turnPatch.durationMs === "number" ? turnPatch.durationMs : null;
  const nextStatus = status === "failed" ? "failed" : "completed";
  const existing =
    index === -1
      ? {
          id: turnId,
          items: [],
          itemsView: "default",
          status: nextStatus,
          error,
          completedAt,
          durationMs,
        }
      : turns[index];
  const nextTurn: RoderTurn = {
    ...existing,
    workingStatus: undefined,
    status: nextStatus,
    error,
    completedAt,
    durationMs,
    ...(isRecord(turnPatch.usage) &&
    typeof turnPatch.usage.prompt_tokens === "number" &&
    typeof turnPatch.usage.completion_tokens === "number" &&
    typeof turnPatch.usage.total_tokens === "number"
      ? { usage: turnPatch.usage as RoderTurn["usage"] }
      : {}),
    items: existing.items.map((item) => (item.status === "inProgress" ? { ...item, status: nextStatus } : item)),
  };
  if (index === -1) {
    turns.push(nextTurn);
  } else {
    turns[index] = nextTurn;
  }
  return { ...thread, turns };
}

function turnStatusParam(value: unknown): RoderTurn["status"] {
  return value === "failed" ? "failed" : value === "inProgress" ? "inProgress" : "completed";
}

function turnErrorParam(value: unknown): RoderTurn["error"] {
  if (isRecord(value) && typeof value.message === "string") {
    return { message: value.message };
  }
  if (typeof value === "string" && value.trim()) {
    return { message: value };
  }
  return null;
}

export function markThreadDetailStatus(
  threadDetails: Record<string, RoderThread>,
  threadId: string,
  status: RoderThread["status"],
): Record<string, RoderThread> {
  const thread = threadDetails[threadId];
  if (!thread) {
    return threadDetails;
  }
  return { ...threadDetails, [threadId]: { ...thread, status } };
}

export function patchThreadDetails(
  threadDetails: Record<string, RoderThread>,
  threadId: string,
  patch: Partial<RoderThread>,
): Record<string, RoderThread> {
  const thread = threadDetails[threadId];
  if (!thread) {
    return threadDetails;
  }
  return { ...threadDetails, [threadId]: { ...thread, ...patch } };
}

export async function readThreadGoal(threadId: string): Promise<{ goal: RoderThreadGoal | null | undefined }> {
  try {
    const result = await roderIpc.threadGoal(threadId);
    if (result.goal && result.goal.threadId !== threadId) {
      return { goal: null };
    }
    return { goal: result.goal };
  } catch {
    return { goal: undefined };
  }
}

export async function syncThreadGoal(threadId: string, set: RoderStoreSet): Promise<void> {
  if (!threadId) {
    return;
  }
  const result = await readThreadGoal(threadId);
  set((state) => ({
    threadGoalsByThread: updateThreadGoal(state.threadGoalsByThread, threadId, result.goal),
  }));
}

export function updateThreadGoal(
  goalsByThread: Record<string, RoderThreadGoal>,
  threadId: string,
  goal: RoderThreadGoal | null | undefined,
): Record<string, RoderThreadGoal> {
  if (goal === undefined) {
    return goalsByThread;
  }
  if (goal === null || goal.threadId !== threadId || !isVisibleThreadGoal(goal)) {
    return removeThreadGoal(goalsByThread, threadId);
  }
  return {
    ...goalsByThread,
    [threadId]: goal,
  };
}

export function removeThreadGoal(
  goalsByThread: Record<string, RoderThreadGoal>,
  threadId: string,
): Record<string, RoderThreadGoal> {
  if (!goalsByThread[threadId]) {
    return goalsByThread;
  }
  const { [threadId]: _removed, ...remaining } = goalsByThread;
  return remaining;
}

export function roderThreadGoalParam(value: unknown): RoderThreadGoal | null {
  if (!isRecord(value) || typeof value.threadId !== "string" || typeof value.objective !== "string") {
    return null;
  }
  return value as RoderThreadGoal;
}

function isVisibleThreadGoal(goal: RoderThreadGoal): boolean {
  return (
    goal.status === "active" ||
    goal.status === "paused" ||
    goal.status === "blocked" ||
    goal.status === "usageLimited" ||
    goal.status === "budgetLimited"
  );
}

export function queueKeyForThread(threadId: string): string {
  return threadId || "new-thread";
}

export function removeQueuedPrompt(
  queuedPromptsByThread: Record<string, QueuedPrompt[]>,
  threadId: string,
  queuedPromptId: string,
): Record<string, QueuedPrompt[]> {
  // A new-thread send can finish after thread creation has migrated its queue.
  const queueKey =
    threadId === queueKeyForThread("") &&
    !queuedPromptsByThread[threadId]?.some((queuedPrompt) => queuedPrompt.id === queuedPromptId)
      ? Object.keys(queuedPromptsByThread).find((key) =>
          queuedPromptsByThread[key].some((queuedPrompt) => queuedPrompt.id === queuedPromptId),
        )
      : threadId;
  if (!queueKey || !queuedPromptsByThread[queueKey]?.some((queuedPrompt) => queuedPrompt.id === queuedPromptId)) {
    return queuedPromptsByThread;
  }
  const nextQueue = queuedPromptsByThread[queueKey].filter((queuedPrompt) => queuedPrompt.id !== queuedPromptId);
  if (nextQueue.length === 0) {
    const { [queueKey]: _removed, ...remaining } = queuedPromptsByThread;
    return remaining;
  }
  return {
    ...queuedPromptsByThread,
    [queueKey]: nextQueue,
  };
}

export function moveNewThreadQueuedPrompts(
  queuedPromptsByThread: Record<string, QueuedPrompt[]>,
  threadId: string,
): Record<string, QueuedPrompt[]> {
  const queuedPrompts = queuedPromptsByThread[queueKeyForThread("")] ?? [];
  if (!threadId || queuedPrompts.length === 0) {
    return queuedPromptsByThread;
  }

  const { [queueKeyForThread("")]: _removed, ...remaining } = queuedPromptsByThread;
  return {
    ...remaining,
    [threadId]: [...(remaining[threadId] ?? []), ...queuedPrompts],
  };
}

export function patchThreadPreviewFromPrompt(state: RoderStore, threadId: string, prompt: string): Partial<RoderStore> {
  const thread = threadForState(state, threadId);
  if (!thread || !isUntitledThread(thread)) {
    return {};
  }
  const preview = optimisticThreadPreview(prompt);
  if (!preview) {
    return {};
  }
  return {
    threads: patchThread(state.threads, threadId, { name: preview, preview }),
    threadDetails: patchThreadDetails(state.threadDetails, threadId, { name: preview, preview }),
  };
}

export function threadWithPromptPreview(thread: RoderThread, prompt: string): RoderThread {
  if (!isUntitledThread(thread)) {
    return thread;
  }
  const preview = optimisticThreadPreview(prompt);
  return preview ? { ...thread, name: preview, preview } : thread;
}

export function preserveOptimisticThreadTitle(incoming: RoderThread, existing: RoderThread | undefined): RoderThread {
  if (!existing || isUntitledThread(existing) || !isUntitledThread(incoming)) {
    return incoming;
  }
  return {
    ...incoming,
    name: existing.name ?? existing.preview,
    preview: existing.preview,
  };
}

export function isUntitledThread(thread: RoderThread): boolean {
  const label = (thread.name ?? thread.preview).trim().toLowerCase();
  return !label || label === "untitled thread" || label === "untitled agent";
}

export function optimisticThreadPreview(prompt: string): string {
  const normalized = prompt.replace(/\s+/g, " ").trim();
  if (normalized.length <= 80) {
    return normalized;
  }
  return `${normalized.slice(0, 77).trimEnd()}...`;
}
