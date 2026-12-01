import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useIssuesStore } from "@/lib/issues-ipc";
import { roderAgentsIpc } from "@/lib/roder-agents-ipc";
import { roderThreadTitles, withRoderThreadTitle } from "@/lib/roder-thread-titles";
import { emptySwarmStoreSlice } from "@/lib/swarm-state";
import type { RoderAgent } from "@/types/roder-agents";
import { createModelAndBackendActions } from "./roder-store/model-actions";
import { createNotificationActions } from "./roder-store/notifications";
import { roderStorePersistOptions } from "./roder-store/persistence";
import { createSwarmActions } from "./roder-store/swarm";
import { createThreadCreationActions } from "./roder-store/thread-creation";
import { MAX_CACHED_THREAD_DETAILS } from "./roder-store/thread-details-lru";
import { createThreadNavigationActions } from "./roder-store/thread-navigation";
import { createTurnActions } from "./roder-store/turn-actions";
import {
  initialAgentBackends,
  initialBackendSetup,
  initialManualSelection,
  initialStatus,
  type RoderStore,
} from "./roder-store/types";
import { createWaitAndAuthActions } from "./roder-store/wait-and-auth-actions";

export { MAX_CACHED_THREAD_DETAILS };

let roderTitlesGeneration = 0;
/** The Roders the current `roderThreadTitles` were made from, to re-title when issues change. */
let titledRoders: RoderAgent[] = [];

export const useRoderStore = create<RoderStore>()(
  persist(
    (set, get) => ({
      status: initialStatus,
      stderr: [],
      threads: [],
      threadDetails: {},
      threadDetailsOrder: [],
      threadHistoryByThread: {},
      nextThreadCursor: null,
      loadingMoreThreads: false,
      threadGoalsByThread: {},
      threadControlsByThread: {},
      draftComposerPreferences: {},
      queuedPromptsByThread: {},
      steeringThreadIds: {},
      hunkRevisionByThread: {},
      subagentTracesByThread: {},
      subagentLifecycleByThread: {},
      teamLeadThreadByTeamId: {},
      teamMemberTitlesByKey: {},
      ...emptySwarmStoreSlice(),
      roderThreadTitles: null,
      refreshRoderThreadTitles: async () => {
        const generation = ++roderTitlesGeneration;
        try {
          const { roders } = await roderAgentsIpc.list();
          if (generation !== roderTitlesGeneration) return;
          titledRoders = roders;
          set({ roderThreadTitles: roderThreadTitles(roders, useIssuesStore.getState().issues) });
        } catch {
          // Keep the titles there are; the next change notification tries again.
        }
      },
      activeThreadId: "",
      backStack: [],
      forwardStack: [],
      models: [],
      routingOptions: [],
      providers: [],
      activeBackend: "roder",
      agentBackends: initialAgentBackends,
      backendSetup: initialBackendSetup,
      hiddenModelIds: [],
      utilityModel: "auto",
      sessionTitles: {},
      defaultModel: "",
      defaultModelProvider: "",
      defaultSelectionMode: initialManualSelection,
      defaultReasoning: "medium",
      defaultPolicyMode: "accept_all",
      pendingDefaultPolicyMode: null,
      selectedModel: "",
      selectedModelProvider: "",
      selectedSelectionMode: initialManualSelection,
      selectedReasoning: "medium",
      selectedPolicyMode: "accept_all",
      defaultAgentSwarmMode: false,
      agentSwarmMode: false,
      agentSwarmModeAvailable: false,
      fastMode: false,
      workspaces: [],
      selectedWorkspaceId: "",
      selectedRootId: "",
      selectedWorkspaceCwd: "",
      draftWorktree: null,
      worktreeSetupStep: null,
      workspaceRecents: [],
      pendingWaitRequestsByThread: {},
      pendingMcpAuthRequests: [],
      unreadFinishedThreads: {},
      viewingThreadId: null,
      appearance: "light",
      busy: false,
      hydrated: false,
      error: null,
      ...createThreadCreationActions(set, get),
      ...createThreadNavigationActions(set, get),
      ...createTurnActions(set, get),
      ...createModelAndBackendActions(set, get),
      ...createWaitAndAuthActions(set),
      ...createNotificationActions(set, get),
      ...createSwarmActions(set, get),
    }),
    roderStorePersistOptions,
  ),
);

// The app's own titles for sessions, Roders, and workers. Threads arrive here
// from many places (lists, reads, notifications), each with the engine's title, so the titles are
// put on after every change instead of at each of them. Only threads that changed are looked at.
useRoderStore.subscribe((state, previous) => {
  const titles = state.roderThreadTitles;
  const recheck = titles !== previous.roderThreadTitles || state.sessionTitles !== previous.sessionTitles;
  if (!recheck && state.threads === previous.threads && state.threadDetails === previous.threadDetails) return;
  const previousThreads = new Set(recheck ? [] : previous.threads);
  let threadsChanged = false;
  const threads = state.threads.map((thread) => {
    if (previousThreads.has(thread)) return thread;
    const titled = withRoderThreadTitle(thread, titles, state.sessionTitles[thread.id]);
    if (titled !== thread) threadsChanged = true;
    return titled;
  });
  let threadDetails = state.threadDetails;
  for (const [id, thread] of Object.entries(state.threadDetails)) {
    if (!recheck && previous.threadDetails[id] === thread) continue;
    const titled = withRoderThreadTitle(thread, titles, state.sessionTitles[id]);
    if (titled === thread) continue;
    if (threadDetails === state.threadDetails) threadDetails = { ...state.threadDetails };
    threadDetails[id] = titled;
  }
  if (threadsChanged || threadDetails !== state.threadDetails) {
    useRoderStore.setState({ ...(threadsChanged ? { threads } : {}), threadDetails });
  }
});

// A worker's title is its issue's, so a renamed or newly linked issue re-titles it.
useIssuesStore.subscribe((state, previous) => {
  if (state.issues === previous.issues || !useRoderStore.getState().roderThreadTitles) return;
  useRoderStore.setState({ roderThreadTitles: roderThreadTitles(titledRoders, state.issues) });
});
