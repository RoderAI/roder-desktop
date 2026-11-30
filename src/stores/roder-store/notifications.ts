import { roderIpc } from "@/lib/roder-ipc";
import { applyThreadItemEvent, isThreadRunning, markThreadStatus, patchThread, upsertThread } from "@/lib/roder-thread";
import { reducePendingWaitRequests } from "@/lib/roder-wait-requests";
import { normalizeThreadCwd, upsertWorkspaceRecent } from "@/lib/roder-workspaces";
import { clearThreadUnreadFinished, markThreadUnreadFinished } from "@/lib/sidebar-thread-indicators";
import { recentThreadItems } from "@/lib/thread-history-state";
import { createRoderDeltaBatcher, type RoderDeltaBatcher } from "@/stores/roder-delta-batcher";
import type { AgentSwarmModeChangedNotification, RoderNotification, RoderThread } from "@/types/roder";
import {
  completeTurn,
  isItemEventNotification,
  isRecord,
  isUntitledThread,
  notificationParams,
  patchThreadDetails,
  preserveOptimisticThreadTitle,
  removeThreadGoal,
  roderThreadGoalParam,
  settleRunningThread,
  settleRunningThreads,
  threadBackendFor,
  threadForState,
  threadItemEventParam,
  updateThreadGoal,
  upsertTurn,
} from "./helpers";
import { setThreadControls } from "./model-helpers";
import { reduceSubagentAndSwarmNotification } from "./swarm";
import { pruneThreadDetailsCache, upsertThreadDetailCache } from "./thread-details-lru";
import type { RoderStore, RoderStoreGet, RoderStoreSet } from "./types";

let notificationDeltaBatcher: RoderDeltaBatcher | null = null;

export function flushNotificationDeltaBatcher(): void {
  notificationDeltaBatcher?.flush();
}

function finalizeWaitOnlyPatch(
  state: RoderStore,
  waitPatch: Partial<RoderStore>,
  pendingWaitRequestsByThread: RoderStore["pendingWaitRequestsByThread"],
): Partial<RoderStore> {
  if (pendingWaitRequestsByThread === state.pendingWaitRequestsByThread) {
    return waitPatch;
  }
  const pruned = pruneThreadDetailsCache({
    ...state,
    pendingWaitRequestsByThread,
  });
  if (pruned.threadDetails === state.threadDetails && pruned.threadDetailsOrder === state.threadDetailsOrder) {
    return waitPatch;
  }
  return { ...waitPatch, ...pruned };
}

export function reduceNotificationBatch(
  state: RoderStore,
  notifications: readonly RoderNotification[],
): Partial<RoderStore> {
  if (notifications.length === 1) {
    return reduceNotification(state, notifications[0]);
  }
  let current = state;
  const mergedPatch: Partial<RoderStore> = {};
  for (const notification of notifications) {
    const patch = reduceNotification(current, notification);
    if (Object.keys(patch).length > 0) {
      Object.assign(mergedPatch, patch);
      current = { ...current, ...patch };
    }
  }
  return mergedPatch;
}

export function reduceNotification(state: RoderStore, notification: RoderNotification): Partial<RoderStore> {
  const params = notificationParams(notification);
  const pendingWaitRequestsByThread = reducePendingWaitRequests(
    state.pendingWaitRequestsByThread,
    notification,
    state.activeThreadId,
  );
  const waitPatch =
    pendingWaitRequestsByThread === state.pendingWaitRequestsByThread ? {} : { pendingWaitRequestsByThread };

  if (notification.method === "thread/backendModelUpdated" && params.modelProvider === "pi") {
    const { threadId, model, reasoning } = params;
    if (typeof threadId !== "string" || typeof model !== "string" || typeof reasoning !== "string") {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    if (threadBackendFor(threadForState(state, threadId)) !== "pi") {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    const patch: Partial<RoderThread> = {
      model,
      modelProvider: "pi",
      selectionMode: { type: "manual", provider: "pi", model, reasoning },
    };
    return {
      ...waitPatch,
      threads: patchThread(state.threads, threadId, patch),
      threadDetails: patchThreadDetails(state.threadDetails, threadId, patch),
    };
  }

  if (notification.method === "thread/started" && isRecord(params.thread)) {
    const normalizedThread = normalizeThreadCwd(params.thread as RoderThread, state.status.cwd);
    const thread = recentThreadItems(
      preserveOptimisticThreadTitle(normalizedThread, threadForState(state, normalizedThread.id)),
    );
    const nextThreads = upsertThread(state.threads, { ...thread, turns: undefined });
    const nextActiveThreadId = state.activeThreadId || thread.id;
    const cached = upsertThreadDetailCache(state, thread.id, state.threadDetails[thread.id] ?? thread, {
      activeThreadId: nextActiveThreadId,
      threads: nextThreads,
      pendingWaitRequestsByThread,
    });
    return {
      ...waitPatch,
      threads: nextThreads,
      ...cached,
      threadGoalsByThread: removeThreadGoal(state.threadGoalsByThread, thread.id),
      activeThreadId: nextActiveThreadId,
      selectedWorkspaceCwd: thread.cwd,
      selectedWorkspaceId: thread.workspaceId ?? state.selectedWorkspaceId,
      selectedRootId: thread.rootId ?? state.selectedRootId,
      workspaceRecents: upsertWorkspaceRecent(state.workspaceRecents, thread.cwd),
    };
  }

  if (
    (notification.method === "thread/updated" || notification.method === "thread/renamed") &&
    isRecord(params.thread)
  ) {
    const normalizedThread = normalizeThreadCwd(params.thread as RoderThread, state.status.cwd);
    const metadata = preserveOptimisticThreadTitle(normalizedThread, threadForState(state, normalizedThread.id));
    const thread = { ...metadata, turns: state.threadDetails[metadata.id]?.turns ?? recentThreadItems(metadata).turns };
    const nextThreads = upsertThread(state.threads, { ...thread, turns: undefined });
    const cached = upsertThreadDetailCache(state, thread.id, thread, {
      threads: nextThreads,
      pendingWaitRequestsByThread,
    });
    return {
      ...waitPatch,
      threads: nextThreads,
      ...cached,
      selectedWorkspaceCwd: thread.id === state.activeThreadId ? thread.cwd : state.selectedWorkspaceCwd,
      selectedWorkspaceId:
        thread.id === state.activeThreadId
          ? (thread.workspaceId ?? state.selectedWorkspaceId)
          : state.selectedWorkspaceId,
      selectedRootId:
        thread.id === state.activeThreadId ? (thread.rootId ?? state.selectedRootId) : state.selectedRootId,
      workspaceRecents: upsertWorkspaceRecent(state.workspaceRecents, thread.cwd),
    };
  }

  if (notification.method === "thread/updated" || notification.method === "thread/renamed") {
    const threadId = String(params.threadId ?? "");
    const patch: Partial<RoderThread> = {};
    if ("name" in params && (typeof params.name === "string" || params.name === null)) {
      patch.name = params.name;
    }
    if (typeof params.preview === "string") {
      patch.preview = params.preview;
    }
    if (typeof params.updatedAt === "number") {
      patch.updatedAt = params.updatedAt;
    }
    if (!threadId || Object.keys(patch).length === 0) {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    return {
      ...waitPatch,
      threads: patchThread(state.threads, threadId, patch),
      threadDetails: patchThreadDetails(state.threadDetails, threadId, patch),
    };
  }

  if (notification.method === "thread/goal/updated") {
    const threadId = String(params.threadId ?? "");
    const goal = roderThreadGoalParam(params.goal);
    if (!threadId || !goal || goal.threadId !== threadId) {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    return {
      ...waitPatch,
      threadGoalsByThread: updateThreadGoal(state.threadGoalsByThread, threadId, goal),
    };
  }

  if (notification.method === "thread/goal/cleared") {
    const threadId = String(params.threadId ?? "");
    if (!threadId) {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    return {
      ...waitPatch,
      threadGoalsByThread: removeThreadGoal(state.threadGoalsByThread, threadId),
    };
  }

  if (notification.method === "turn/started") {
    const threadId = String(params.threadId ?? state.activeThreadId);
    const turn = isRecord(params.turn) ? params.turn : {};
    const turnId = String(turn.id ?? "");
    const nextThread = upsertTurn(threadForState(state, threadId), {
      id: turnId,
      items: [],
      itemsView: String(turn.itemsView ?? "default"),
      status: "inProgress",
      error: null,
      startedAt: typeof turn.startedAt === "number" ? turn.startedAt : null,
      completedAt: null,
      durationMs: null,
    });
    const status: RoderThread["status"] = {
      type: "running",
      activeTurnId: turnId || null,
      activeFlags: [],
    };
    const nextActiveThreadId = state.activeThreadId || threadId;
    const nextThreads = markThreadStatus(state.threads, threadId, status);
    const cached = nextThread
      ? upsertThreadDetailCache(
          state,
          threadId,
          { ...nextThread, status },
          {
            activeThreadId: nextActiveThreadId,
            threads: nextThreads,
            pendingWaitRequestsByThread,
          },
        )
      : {};
    return {
      ...waitPatch,
      activeThreadId: nextActiveThreadId,
      threads: nextThreads,
      ...cached,
      unreadFinishedThreads: clearThreadUnreadFinished(state.unreadFinishedThreads, threadId),
      busy: threadId === state.activeThreadId ? true : state.busy,
    };
  }

  if (notification.method === "turn/progress") {
    const { threadId, turnId, workingStatus } = params;
    if (typeof threadId !== "string" || typeof turnId !== "string" || typeof workingStatus !== "string") {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    const thread = threadForState(state, threadId);
    if (thread?.agentBackend !== "claude-code" || thread.status.activeTurnId !== turnId) {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    const updatedThread: RoderThread = {
      ...thread,
      turns: thread.turns?.map((turn) => (turn.id === turnId ? { ...turn, workingStatus } : turn)),
    };
    return {
      ...waitPatch,
      ...upsertThreadDetailCache(state, threadId, updatedThread, { pendingWaitRequestsByThread, touch: false }),
    };
  }

  if (isItemEventNotification(notification.method)) {
    const itemEvent = threadItemEventParam(params);
    if (!itemEvent) {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    const updated = applyThreadItemEvent(threadForState(state, itemEvent.threadId), itemEvent);
    if (!updated) {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    const thread = itemEvent.threadId === state.activeThreadId ? updated : recentThreadItems(updated);
    return {
      ...waitPatch,
      ...upsertThreadDetailCache(state, itemEvent.threadId, thread, {
        pendingWaitRequestsByThread,
        touch: itemEvent.threadId === state.activeThreadId,
      }),
    };
  }

  if (notification.method === "hunk/recorded" || notification.method === "workspace/changeObserved") {
    const payload =
      notification.method === "hunk/recorded"
        ? isRecord(params.hunk)
          ? params.hunk
          : {}
        : isRecord(params.change)
          ? params.change
          : {};
    const threadId = typeof payload.threadId === "string" ? payload.threadId : "";
    if (!threadId) {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    return {
      ...waitPatch,
      hunkRevisionByThread: {
        ...state.hunkRevisionByThread,
        [threadId]: (state.hunkRevisionByThread[threadId] ?? 0) + 1,
      },
    };
  }

  const subagentAndSwarm = reduceSubagentAndSwarmNotification(state, notification.method, params);
  if (subagentAndSwarm.handled) {
    if (!subagentAndSwarm.patch) {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    return { ...waitPatch, ...subagentAndSwarm.patch };
  }

  if (notification.method === "agentSwarm/modeChanged") {
    const event = params as AgentSwarmModeChangedNotification;
    const threadId = event.threadId ?? event.thread_id ?? "";
    const enabled = Boolean(event.enabled);
    const appliesToActiveThread = !threadId || threadId === "runtime" || threadId === state.activeThreadId;
    return {
      ...waitPatch,
      agentSwarmMode: appliesToActiveThread ? enabled : state.agentSwarmMode,
      agentSwarmModeAvailable: true,
      threadControlsByThread:
        threadId && threadId !== "runtime"
          ? setThreadControls(state.threadControlsByThread, threadId, {
              ...(state.threadControlsByThread[threadId] ?? {
                model: state.selectedModel,
                modelProvider: state.selectedModelProvider,
                reasoning: state.selectedReasoning,
                selectionMode: state.selectedSelectionMode,
              }),
              agentSwarmMode: enabled,
            })
          : state.threadControlsByThread,
    };
  }

  if (notification.method === "turn/completed") {
    const turn = isRecord(params.turn) ? params.turn : {};
    const threadId = String(params.threadId ?? state.activeThreadId);
    const turnId = String(turn.id ?? "");
    const nextThread = completeTurn(threadForState(state, threadId), turnId, turn);
    if (state.steeringThreadIds[threadId]) {
      return {
        ...waitPatch,
        ...(nextThread
          ? upsertThreadDetailCache(state, threadId, nextThread, { pendingWaitRequestsByThread, touch: false })
          : {}),
      };
    }
    const status: RoderThread["status"] = { type: "idle", activeTurnId: null, activeFlags: [] };
    const viewedThreadId = state.viewingThreadId !== null ? state.viewingThreadId : state.activeThreadId;
    const unreadFinishedThreads =
      threadId && threadId !== viewedThreadId
        ? markThreadUnreadFinished(state.unreadFinishedThreads, threadId)
        : state.unreadFinishedThreads;
    const nextThreads = markThreadStatus(state.threads, threadId, status);
    const cached = nextThread
      ? upsertThreadDetailCache(
          state,
          threadId,
          { ...nextThread, status },
          {
            threads: nextThreads,
            pendingWaitRequestsByThread,
            touch: false,
          },
        )
      : pruneThreadDetailsCache({
          ...state,
          threads: nextThreads,
          pendingWaitRequestsByThread,
        });
    return {
      ...waitPatch,
      ...cached,
      threads: nextThreads,
      unreadFinishedThreads,
      busy: threadId === state.activeThreadId ? false : state.busy,
    };
  }

  if (notification.method === "thread/status/changed") {
    const threadId = String(params.threadId ?? "");
    const status = isRecord(params.status)
      ? (params.status as RoderThread["status"])
      : { type: "idle", activeTurnId: null, activeFlags: [] };
    if (state.steeringThreadIds[threadId] && status.type !== "running") {
      return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
    }
    const wasRunning =
      isThreadRunning(state.threadDetails[threadId]) ||
      isThreadRunning(state.threads.find((thread) => thread.id === threadId));
    const viewedThreadId = state.viewingThreadId !== null ? state.viewingThreadId : state.activeThreadId;
    const unreadFinishedThreads =
      status.type === "running"
        ? clearThreadUnreadFinished(state.unreadFinishedThreads, threadId)
        : wasRunning && threadId && threadId !== viewedThreadId
          ? markThreadUnreadFinished(state.unreadFinishedThreads, threadId)
          : state.unreadFinishedThreads;
    const nextThreads = markThreadStatus(state.threads, threadId, status);
    const existingDetail = state.threadDetails[threadId];
    const cached = existingDetail
      ? upsertThreadDetailCache(
          state,
          threadId,
          { ...existingDetail, status },
          {
            threads: nextThreads,
            pendingWaitRequestsByThread,
            touch: false,
          },
        )
      : pruneThreadDetailsCache({
          ...state,
          threads: nextThreads,
          pendingWaitRequestsByThread,
        });
    return {
      ...waitPatch,
      threads: nextThreads,
      ...cached,
      unreadFinishedThreads,
      busy: threadId === state.activeThreadId ? status.type === "running" : state.busy,
    };
  }

  return finalizeWaitOnlyPatch(state, waitPatch, pendingWaitRequestsByThread);
}

export function createNotificationActions(
  set: RoderStoreSet,
  get: RoderStoreGet,
): Pick<RoderStore, "applyStatus" | "applyNotification"> {
  return {
    applyStatus: (status) => {
      notificationDeltaBatcher?.flush();
      set((state) => {
        const statusPatch = {
          status,
          selectedWorkspaceCwd: state.selectedWorkspaceCwd || status.cwd || "",
        };
        if (status.state !== "stopped" && status.state !== "error") {
          return {
            ...statusPatch,
            ...(typeof state.error === "string" && state.error.startsWith("Roder engine ") ? { error: null } : {}),
          };
        }
        // The engine process is gone, so no in-flight turn can finish. Clear busy so the composer stops
        // queueing prompts, and settle running threads so they are not shown as working forever.
        const nextThreads = settleRunningThreads(state.threads);
        const settledDetails = Object.fromEntries(
          Object.entries(state.threadDetails).map(([id, thread]) => [id, settleRunningThread(thread)]),
        );
        const cached = pruneThreadDetailsCache({
          ...state,
          threads: nextThreads,
          threadDetails: settledDetails,
        });
        return {
          ...statusPatch,
          busy: false,
          threads: nextThreads,
          ...cached,
          error: status.message
            ? `Roder engine ${status.state}: ${status.message}`
            : `Roder engine ${status.state}. Restart it to continue.`,
        };
      });
    },
    applyNotification: (notification) => {
      if (notification.method === "desktop/roders/changed") void get().refreshRoderThreadTitles();
      notificationDeltaBatcher ??= createRoderDeltaBatcher({
        onFlush: (notifications) => set((state) => reduceNotificationBatch(state, notifications)),
      });
      if (notificationDeltaBatcher.push(notification)) {
        return;
      }
      set((state) => reduceNotification(state, notification));
      // The engine titles a thread from its first message and sends no rename. A thread the main
      // process started (a Roder's worker) never had a prompt typed here, so it would stay
      // "Untitled thread" until the next launch. Take its title from the list when its turn
      // starts or ends, and leave every other thread's title as it is.
      if (notification.method !== "turn/started" && notification.method !== "turn/completed") return;
      const threadId = String(notificationParams(notification).threadId ?? "");
      const untitled = get().threads.find((entry) => entry.id === threadId);
      if (!untitled || !isUntitledThread(untitled)) return;
      void roderIpc
        .listThreads(50)
        .then((result) => {
          const listed = (result.data ?? []).find((entry) => entry.id === threadId);
          if (!listed || isUntitledThread(listed)) return;
          // The engine's title as it is; the subscription below the store puts on the app's own title.
          const patch = { name: listed.name ?? listed.preview, preview: listed.preview };
          set((state) => ({
            threads: patchThread(state.threads, threadId, patch),
            threadDetails: patchThreadDetails(state.threadDetails, threadId, patch),
          }));
        })
        .catch(() => undefined);
    },
  };
}
