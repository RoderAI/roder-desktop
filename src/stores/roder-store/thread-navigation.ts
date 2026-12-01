import { roderIpc } from "@/lib/roder-ipc";
import { isThreadRunning, upsertThread } from "@/lib/roder-thread";
import { normalizeThreadCwd, normalizeThreadsCwd, upsertWorkspaceRecent } from "@/lib/roder-workspaces";
import { clearThreadUnreadFinished } from "@/lib/sidebar-thread-indicators";
import { isFastModeTier } from "@/lib/unified-model-picker";
import {
  emptyThreadHistoryState,
  mergeInitialThreadHistory,
  mergeOlderThreadHistory,
  recentThreadItems,
} from "@/lib/thread-history-state";
import {
  firstThreadId,
  normalizeReasoningEffort,
  readThreadGoal,
  realThreads,
  syncThreadGoal,
  threadBackendFor,
  threadForState,
  updateThreadGoal,
} from "./helpers";
import {
  draftComposerControls,
  manualSelection,
  removeThreadControls,
  setThreadControls,
  threadComposerControls,
} from "./model-helpers";
import { flushNotificationDeltaBatcher } from "./notifications";
import { hydrateSubagentTracesForThread } from "./swarm";
import {
  pruneThreadDetailsCache,
  removeThreadDetailCache,
  touchThreadDetailOrder,
  upsertThreadDetailCache,
} from "./thread-details-lru";
import type { RoderStore, RoderStoreGet, RoderStoreSet } from "./types";
import { selectedThreadWorkspacePatch } from "./workspaces";

let threadHistoryRequestId = 0;

type ThreadNavigationActions = Pick<
  RoderStore,
  | "refreshThreads"
  | "loadMoreThreads"
  | "selectThread"
  | "loadOlderThreadHistory"
  | "refreshThreadModel"
  | "archiveThread"
  | "goBack"
  | "goForward"
>;

export function createThreadNavigationActions(set: RoderStoreSet, get: RoderStoreGet): ThreadNavigationActions {
  return {
    refreshThreads: async () => {
      const result = await roderIpc.listThreads(50);
      set({
        threads: realThreads(normalizeThreadsCwd(result.data ?? [], get().status.cwd)),
        nextThreadCursor: result.nextCursor ?? null,
      });
    },

    loadMoreThreads: async () => {
      const { nextThreadCursor, loadingMoreThreads, status } = get();
      if (!nextThreadCursor || loadingMoreThreads) {
        return;
      }
      set({ loadingMoreThreads: true });
      try {
        const result = await roderIpc.listThreads(50, nextThreadCursor);
        const incoming = realThreads(normalizeThreadsCwd(result.data ?? [], status.cwd));
        set((state) => {
          const byId = new Map(state.threads.map((thread) => [thread.id, thread]));
          for (const thread of incoming) {
            byId.set(thread.id, thread);
          }
          return {
            threads: realThreads(Array.from(byId.values())),
            nextThreadCursor: result.nextCursor ?? null,
            loadingMoreThreads: false,
          };
        });
      } catch (error) {
        set({ error: (error as Error).message, loadingMoreThreads: false });
      }
    },

    selectThread: async (threadId, options = { pushHistory: true }) => {
      const current = get();
      if (!threadId) {
        set((state) => ({
          activeThreadId: "",
          ...(current.activeThreadId ? { draftWorktree: null } : {}),
          busy: false,
          ...pruneThreadDetailsCache({ ...state, activeThreadId: "" }),
          ...draftComposerControls(state),
          backStack:
            options.pushHistory && current.activeThreadId
              ? [...current.backStack, { threadId: current.activeThreadId, at: Date.now() }].slice(-80)
              : current.backStack,
          forwardStack: options.pushHistory ? [] : current.forwardStack,
          error: null,
        }));
        return;
      }
      if (
        !options.refreshHistory &&
        threadId === current.activeThreadId &&
        current.threadHistoryByThread[threadId]?.loaded &&
        current.threadDetails[threadId]
      ) {
        if (current.unreadFinishedThreads[threadId] || current.threadDetailsOrder.at(-1) !== threadId) {
          set((state) => ({
            unreadFinishedThreads: clearThreadUnreadFinished(state.unreadFinishedThreads, threadId),
            threadDetailsOrder: touchThreadDetailOrder(state.threadDetailsOrder, threadId),
          }));
        }
        await syncThreadGoal(threadId, set);
        return;
      }
      if (
        !options.refreshHistory &&
        threadId === current.activeThreadId &&
        current.threadHistoryByThread[threadId]?.loading
      ) {
        if (current.unreadFinishedThreads[threadId]) {
          set((state) => ({
            unreadFinishedThreads: clearThreadUnreadFinished(state.unreadFinishedThreads, threadId),
          }));
        }
        return;
      }
      const selectedThread = threadForState(current, threadId);
      const selectedWorkspacePatch = selectedThreadWorkspacePatch(current, selectedThread);
      const requestId = ++threadHistoryRequestId;
      const baseline = selectedThread ? recentThreadItems(selectedThread) : undefined;

      set((state) => {
        const details = { ...state.threadDetails };
        const histories = { ...state.threadHistoryByThread };
        if (state.activeThreadId && state.activeThreadId !== threadId) {
          const previous = details[state.activeThreadId];
          if (previous) details[state.activeThreadId] = recentThreadItems(previous);
          delete histories[state.activeThreadId];
        }
        const nextHistories = {
          ...histories,
          [threadId]: { ...emptyThreadHistoryState, requestId, loading: !options.deferRead },
        };
        const cached = baseline
          ? upsertThreadDetailCache(state, threadId, baseline, {
              activeThreadId: threadId,
              threadDetails: details,
              threadHistoryByThread: nextHistories,
            })
          : pruneThreadDetailsCache({
              ...state,
              activeThreadId: threadId,
              threadDetails: details,
              threadDetailsOrder: Object.hasOwn(details, threadId)
                ? touchThreadDetailOrder(state.threadDetailsOrder, threadId)
                : state.threadDetailsOrder,
              threadHistoryByThread: nextHistories,
            });
        return {
          activeThreadId: threadId,
          activeBackend: threadBackendFor(selectedThread),
          busy: isThreadRunning(selectedThread),
          unreadFinishedThreads: clearThreadUnreadFinished(state.unreadFinishedThreads, threadId),
          ...threadComposerControls(state, threadId, selectedThread),
          ...selectedWorkspacePatch,
          threadHistoryByThread: nextHistories,
          ...cached,
          backStack:
            options.pushHistory && current.activeThreadId
              ? [...current.backStack, { threadId: current.activeThreadId, at: Date.now() }].slice(-80)
              : current.backStack,
          forwardStack: options.pushHistory ? [] : current.forwardStack,
          error: null,
        };
      });

      try {
        const [result, goalResult] = await Promise.all([
          options.deferRead
            ? roderIpc.readThread(threadId, false)
            : roderIpc.readThreadHistory(threadId, { limit: 160 }),
          readThreadGoal(threadId),
        ]);
        if (!result.thread) {
          throw new Error("roder app-server did not return a thread");
        }
        const incoming = normalizeThreadCwd(result.thread, get().status.cwd);
        set((state) => {
          if (state.threadHistoryByThread[threadId]?.requestId !== requestId) return {};
          const thread = mergeInitialThreadHistory(incoming, state.threadDetails[threadId], baseline);
          const threadIsActive = threadId === state.activeThreadId;
          const nextThreads = upsertThread(state.threads, { ...thread, turns: undefined });
          const nextHistories = {
            ...state.threadHistoryByThread,
            [threadId]: {
              ...emptyThreadHistoryState,
              requestId,
              loaded: !options.deferRead,
              before: "before" in result ? (result.before as string | null) : null,
              hasMore: "hasMore" in result && Boolean(result.hasMore),
            },
          };
          const cached = upsertThreadDetailCache(state, threadId, thread, {
            threads: nextThreads,
            threadHistoryByThread: nextHistories,
          });
          return {
            busy: threadIsActive ? isThreadRunning(thread) : state.busy,
            ...(threadIsActive ? { activeBackend: threadBackendFor(thread) } : {}),
            threads: nextThreads,
            threadHistoryByThread: nextHistories,
            ...cached,
            threadGoalsByThread: updateThreadGoal(state.threadGoalsByThread, threadId, goalResult.goal),
            selectedWorkspaceCwd: threadIsActive ? thread.cwd : state.selectedWorkspaceCwd,
            selectedWorkspaceId: threadIsActive
              ? (thread.workspaceId ?? state.selectedWorkspaceId)
              : state.selectedWorkspaceId,
            selectedRootId: threadIsActive ? (thread.rootId ?? state.selectedRootId) : state.selectedRootId,
            ...(threadIsActive ? threadComposerControls(state, threadId, thread) : {}),
            workspaceRecents: upsertWorkspaceRecent(state.workspaceRecents, thread.cwd),
          };
        });
        if (!options.deferRead && get().threadHistoryByThread[threadId]?.requestId === requestId) {
          void hydrateSubagentTracesForThread(threadId, incoming.turns ?? [], get, set);
          void get().hydrateSwarmForThread(threadId);
        }
      } catch (error) {
        set((state) => {
          const history = state.threadHistoryByThread[threadId];
          if (history?.requestId !== requestId) return {};
          const message = (error as Error).message;
          return {
            ...(state.activeThreadId === threadId ? { error: message } : {}),
            threadHistoryByThread: {
              ...state.threadHistoryByThread,
              [threadId]: { ...history, loading: false, error: message },
            },
          };
        });
      }
    },

    loadOlderThreadHistory: async (threadId) => {
      const history = get().threadHistoryByThread[threadId];
      if (!history?.before || !history.hasMore || history.loading || history.loadingOlder) return;
      const { before, requestId } = history;
      set((state) => ({
        threadHistoryByThread: {
          ...state.threadHistoryByThread,
          [threadId]: { ...history, loadingOlder: true, error: null },
        },
      }));
      try {
        const page = await roderIpc.readThreadHistory(threadId, { before, limit: 120 });
        if (!page.thread) throw new Error("Thread history is no longer available");
        const incoming = normalizeThreadCwd(page.thread, get().status.cwd);
        flushNotificationDeltaBatcher();
        set((state) => {
          const latest = state.threadHistoryByThread[threadId];
          if (latest?.requestId !== requestId || latest.before !== before) return {};
          const nextHistories = {
            ...state.threadHistoryByThread,
            [threadId]: { ...latest, before: page.before, hasMore: page.hasMore, loadingOlder: false },
          };
          const merged = mergeOlderThreadHistory(state.threadDetails[threadId], incoming);
          const cached = upsertThreadDetailCache(state, threadId, merged, {
            threadHistoryByThread: nextHistories,
          });
          return {
            threadHistoryByThread: nextHistories,
            ...cached,
          };
        });
        if (get().threadHistoryByThread[threadId]?.requestId === requestId) {
          void hydrateSubagentTracesForThread(threadId, incoming.turns ?? [], get, set);
        }
      } catch (error) {
        set((state) => {
          const latest = state.threadHistoryByThread[threadId];
          if (latest?.requestId !== requestId || latest.before !== before) return {};
          return {
            threadHistoryByThread: {
              ...state.threadHistoryByThread,
              [threadId]: { ...latest, loadingOlder: false, error: (error as Error).message },
            },
          };
        });
      }
    },

    refreshThreadModel: async (threadId) => {
      const result = await roderIpc.readThread(threadId, false);
      if (!result.thread || result.thread.id !== threadId) {
        throw new Error("Could not refresh the project thread model");
      }
      const incoming = normalizeThreadCwd(result.thread, get().status.cwd);
      set((state) => {
        const prior = state.threadControlsByThread[threadId];
        const selectionMode =
          incoming.selectionMode ??
          manualSelection(incoming.modelProvider, incoming.model, prior?.reasoning ?? state.defaultReasoning);
        const reasoning = normalizeReasoningEffort(
          selectionMode.reasoning ?? prior?.reasoning ?? state.defaultReasoning,
        );
        const thread = { ...incoming, turns: incoming.turns ?? state.threadDetails[threadId]?.turns };
        const nextThreads = upsertThread(state.threads, thread);
        const cached = upsertThreadDetailCache(state, threadId, thread, {
          threads: nextThreads,
        });
        return {
          threads: nextThreads,
          ...cached,
          threadControlsByThread: setThreadControls(state.threadControlsByThread, threadId, {
            model: thread.model,
            modelProvider: thread.modelProvider,
            selectionMode,
            reasoning,
            policyMode: prior?.policyMode,
            agentSwarmMode: prior?.agentSwarmMode ?? state.agentSwarmMode,
            fastMode: prior?.fastMode ?? isFastModeTier(thread.serviceTier),
          }),
          ...(state.activeThreadId === threadId
            ? {
                selectedModel: thread.model,
                selectedModelProvider: thread.modelProvider,
                selectedSelectionMode: selectionMode,
                selectedReasoning: reasoning,
              }
            : {}),
        };
      });
    },

    archiveThread: async (threadId) => {
      if (!threadId) {
        return;
      }
      set({ error: null });
      try {
        await roderIpc.archiveThread(threadId);
        const current = get();
        const nextThreads = current.threads.filter((thread) => thread.id !== threadId);
        const nextActiveThreadId =
          current.activeThreadId === threadId ? firstThreadId(nextThreads, "") : current.activeThreadId;
        set((state) => {
          const { threadDetails, threadDetailsOrder } = removeThreadDetailCache(
            state.threadDetails,
            state.threadDetailsOrder,
            threadId,
          );
          const { [threadId]: _archivedHistory, ...threadHistoryByThread } = state.threadHistoryByThread;
          const { [threadId]: _archivedGoal, ...threadGoalsByThread } = state.threadGoalsByThread;
          const { [threadId]: _archivedQueue, ...queuedPromptsByThread } = state.queuedPromptsByThread;
          const { [threadId]: _archivedHunkRevision, ...hunkRevisionByThread } = state.hunkRevisionByThread;
          const { [threadId]: _archivedSubagentTraces, ...subagentTracesByThread } = state.subagentTracesByThread;
          const { [threadId]: _archivedSubagentLifecycle, ...subagentLifecycleByThread } =
            state.subagentLifecycleByThread;
          const { [threadId]: _archivedSwarmTeamIds, ...swarmTeamIdsByThread } = state.swarmTeamIdsByThread;
          const { [threadId]: _archivedSwarmProgress, ...swarmProgressByThread } = state.swarmProgressByThread;
          return {
            threads: state.threads.filter((thread) => thread.id !== threadId),
            threadDetails,
            threadDetailsOrder,
            threadHistoryByThread,
            threadGoalsByThread,
            queuedPromptsByThread,
            threadControlsByThread: removeThreadControls(state.threadControlsByThread, threadId),
            hunkRevisionByThread,
            subagentTracesByThread,
            subagentLifecycleByThread,
            swarmTeamIdsByThread,
            swarmProgressByThread,
            unreadFinishedThreads: clearThreadUnreadFinished(state.unreadFinishedThreads, threadId),
            activeThreadId: nextActiveThreadId,
            backStack: state.backStack.filter((entry) => entry.threadId !== threadId),
            forwardStack: state.forwardStack.filter((entry) => entry.threadId !== threadId),
          };
        });
        if (current.activeThreadId === threadId && nextActiveThreadId) {
          await get().selectThread(nextActiveThreadId, { pushHistory: false });
        }
      } catch (error) {
        set({ error: (error as Error).message });
      }
    },

    goBack: async () => {
      const state = get();
      const previous = state.backStack.at(-1);
      if (!previous) {
        return;
      }
      set({
        backStack: state.backStack.slice(0, -1),
        forwardStack: [{ threadId: state.activeThreadId, at: Date.now() }, ...state.forwardStack].slice(0, 80),
      });
      await get().selectThread(previous.threadId, { pushHistory: false });
    },

    goForward: async () => {
      const state = get();
      const next = state.forwardStack[0];
      if (!next) {
        return;
      }
      set({
        forwardStack: state.forwardStack.slice(1),
        backStack: [...state.backStack, { threadId: state.activeThreadId, at: Date.now() }].slice(-80),
      });
      await get().selectThread(next.threadId, { pushHistory: false });
    },
  };
}
