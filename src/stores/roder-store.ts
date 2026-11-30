import { create } from "zustand";
import { useCloudMachinesStore } from "@/stores/cloud-machines-store";
import { createRoderDeltaBatcher, type RoderDeltaBatcher } from "@/stores/roder-delta-batcher";
import { persist, type PersistStorage, type StorageValue } from "zustand/middleware";
import { roderIpc } from "@/lib/roder-ipc";
import { roderAgentsIpc } from "@/lib/roder-agents-ipc";
import { useIssuesStore } from "@/lib/issues-ipc";
import {
  openingMessagePreviews,
  roderThreadTitles,
  withRoderThreadTitle,
  type GeneratedSessionTitle,
  type RoderThreadTitles,
} from "@/lib/roder-thread-titles";
import { resolveUtilityModel } from "@/lib/utility-model";
import type { RoderAgent } from "@/types/roder-agents";
import { worktreeMatchesFolder, type DraftWorktree, type WorktreeSetupStep } from "@/lib/local-worktrees";
import { commandInvocationText, type CommandInvocation } from "@/lib/roder-commands";
import {
  applyThreadItemEvent,
  activeTurnIdForThread,
  ensureTurnUserMessage,
  isThreadRunning,
  markThreadStatus,
  messagesFromThread,
  patchThread,
  sortThreadsByUpdatedAt,
  upsertThread,
} from "@/lib/roder-thread";
import {
  mergeHydratedSubagentTraces,
  reduceSubagentTraceNotification,
  type SubagentLifecycleByThread,
  type SubagentTracesByThread,
} from "@/lib/subagent-traces";
import {
  emptySwarmStoreSlice,
  hydrateSwarmTeamRead,
  hydrateSwarmTeams,
  reduceSwarmNotification,
} from "@/lib/swarm-state";
import type { SwarmStoreSlice } from "@/types/swarm";
import { reducePendingWaitRequests, setWaitRequestResolving } from "@/lib/roder-wait-requests";
import {
  clearThreadUnreadFinished,
  markThreadUnreadFinished,
  type UnreadFinishedThreads,
} from "@/lib/sidebar-thread-indicators";
import {
  compactHiddenModelIds,
  configuredModelsFor,
  displayModelName,
  effectiveSelectedModel,
  isRetiredModel,
  mergeModelCatalogs,
  modelKey,
  resolveReasoningEffort,
  selectedModelProvider,
  selectedModelRecord,
  visibleModelsFor,
} from "@/lib/roder-models";
import { runStaleEmptyThreadCleanup } from "@/lib/thread-cleanup";
import {
  normalizeCwd,
  normalizeThreadCwd,
  normalizeThreadsCwd,
  requireAbsoluteCwd,
  upsertWorkspaceRecent,
} from "@/lib/roder-workspaces";
import type {
  AgentBackendId,
  AgentBackendStatus,
  AgentBackendsSnapshot,
  ApprovalWaitRequest,
  AgentSwarmModeChangedNotification,
  BackendSetupState,
  DesktopAttachment,
  ExternalAgentBackendId,
  McpAuthWaitRequest,
  PendingWaitRequestsByThread,
  PolicyMode,
  ProviderDescriptor,
  ProvidersListResult,
  PlanExitWaitRequest,
  QueuedPrompt,
  RoderModel,
  RoderNotification,
  RoderStatus,
  RoderThread,
  RoderThreadGoal,
  RoderThreadItemEvent,
  RoderTurn,
  NavigationEntry,
  InferenceRoutingOptionDescriptor,
  ModelSelectChoice,
  ModelSelectionMode,
  ReasoningEffort,
  SystemAppearance,
  UserInputWaitRequest,
  Workspace,
  WorkspaceFolder,
  WorkspaceRoot,
} from "@/types/roder";
import type { WorkspaceCreateParams } from "@/lib/roder-ipc";
import {
  emptyThreadHistoryState,
  mergeInitialThreadHistory,
  mergeOlderThreadHistory,
  recentThreadItems,
  type ThreadHistoryState,
} from "@/lib/thread-history-state";

type RoderStore = SwarmStoreSlice & {
  status: RoderStatus;
  stderr: string[];
  threads: RoderThread[];
  threadDetails: Record<string, RoderThread>;
  threadHistoryByThread: Record<string, ThreadHistoryState>;
  nextThreadCursor: string | null;
  loadingMoreThreads: boolean;
  threadGoalsByThread: Record<string, RoderThreadGoal>;
  threadControlsByThread: Record<string, ThreadControlState>;
  draftComposerPreferences: Partial<Pick<ThreadControlState, "reasoning" | "policyMode">>;
  queuedPromptsByThread: Record<string, QueuedPrompt[]>;
  steeringThreadIds: Record<string, true>;
  hunkRevisionByThread: Record<string, number>;
  subagentTracesByThread: SubagentTracesByThread;
  subagentLifecycleByThread: SubagentLifecycleByThread;
  teamLeadThreadByTeamId: Record<string, string>;
  teamMemberTitlesByKey: Record<string, string>;
  /** The app's titles for Roder threads and workers; applied to `threads` and `threadDetails`. */
  roderThreadTitles: RoderThreadTitles | null;
  /** Reads the Roder registry again and re-titles its threads. */
  refreshRoderThreadTitles: () => Promise<void>;
  activeThreadId: string;
  backStack: NavigationEntry[];
  forwardStack: NavigationEntry[];
  models: RoderModel[];
  routingOptions: InferenceRoutingOptionDescriptor[];
  providers: ProviderDescriptor[];
  activeBackend: AgentBackendId;
  agentBackends: Record<AgentBackendId, AgentBackendStatus>;
  backendSetup: BackendSetupState;
  /** Blocklist of provider-qualified model keys the user hid. Empty = all visible. */
  hiddenModelIds: string[];
  utilityModel: string;
  sessionTitles: Record<string, GeneratedSessionTitle>;
  defaultModel: string;
  defaultModelProvider: string;
  defaultSelectionMode: ModelSelectionMode;
  defaultReasoning: ReasoningEffort;
  defaultPolicyMode: PolicyMode;
  pendingDefaultPolicyMode: PolicyMode | null;
  selectedModel: string;
  selectedModelProvider: string;
  selectedSelectionMode: ModelSelectionMode;
  selectedReasoning: ReasoningEffort;
  selectedPolicyMode: PolicyMode;
  defaultAgentSwarmMode: boolean;
  agentSwarmMode: boolean;
  agentSwarmModeAvailable: boolean;
  workspaces: Workspace[];
  selectedWorkspaceId: string;
  selectedRootId: string;
  selectedWorkspaceCwd: string;
  draftWorktree: DraftWorktree | null;
  worktreeSetupStep: WorktreeSetupStep | null;
  setDraftWorktree: (selection: RoderStore["draftWorktree"]) => void;
  syncWorktreeWorkspaces: (workspaces: Workspace[]) => void;
  workspaceRecents: WorkspaceFolder[];
  pendingWaitRequestsByThread: PendingWaitRequestsByThread;
  pendingMcpAuthRequests: McpAuthWaitRequest[];
  unreadFinishedThreads: UnreadFinishedThreads;
  viewingThreadId: string | null;
  setViewingThreadId: (threadId: string) => void;
  appearance: SystemAppearance;
  busy: boolean;
  hydrated: boolean;
  error: string | null;
  bootstrap: () => Promise<void>;
  refreshThreads: () => Promise<void>;
  loadMoreThreads: () => Promise<void>;
  selectThread: (
    threadId: string,
    options?: { pushHistory?: boolean; deferRead?: boolean; refreshHistory?: boolean },
  ) => Promise<void>;
  loadOlderThreadHistory: (threadId: string) => Promise<void>;
  refreshThreadModel: (threadId: string) => Promise<void>;
  archiveThread: (threadId: string) => Promise<void>;
  goBack: () => Promise<void>;
  goForward: () => Promise<void>;
  newProject: (params?: WorkspaceCreateParams) => Promise<{ threadId: string; workspaceId: string } | void>;
  newThread: () => Promise<void>;
  stageNewThread: (cwd: string) => void;
  runCommandInvocation: (invocation: CommandInvocation) => Promise<void>;
  addQueuedPrompt: (threadId: string, prompt: string, attachments?: DesktopAttachment[]) => QueuedPrompt;
  removeQueuedPrompt: (threadId: string, queuedPromptId: string) => void;
  sendPrompt: (prompt: string, attachments?: DesktopAttachment[]) => Promise<void>;
  steerPrompt: (prompt: string, attachments?: DesktopAttachment[]) => Promise<void>;
  stopTurn: () => Promise<void>;
  restart: () => Promise<void>;
  setDefaultModel: (model: string, provider?: string) => void;
  setDefaultAutoModel: (optionId: string) => void;
  setDefaultReasoning: (reasoning: ReasoningEffort) => void;
  setDefaultPolicyMode: (mode: PolicyMode) => void;
  setSelectedModel: (model: string, provider?: string) => Promise<void>;
  setSelectedAutoModel: (optionId: string) => Promise<void>;
  setSelectedReasoning: (reasoning: ReasoningEffort) => void;
  setSelectedPolicyMode: (mode: PolicyMode | null) => Promise<void>;
  setAgentSwarmMode: (enabled: boolean) => Promise<void>;
  saveDefaults: () => Promise<void>;
  setModelVisibility: (modelId: string, visible: boolean) => void;
  setUtilityModel: (model: string) => void;
  resetVisibleModels: () => void;
  refreshProviders: () => Promise<void>;
  configureProvider: (provider: string, apiKey: string) => Promise<void>;
  applyAgentBackends: (snapshot: AgentBackendsSnapshot) => void;
  selectAgentBackend: (backend: AgentBackendId) => Promise<AgentBackendsSnapshot>;
  connectAgentBackend: (
    backend: ExternalAgentBackendId,
    options?: { forceRefresh?: boolean },
  ) => Promise<AgentBackendsSnapshot>;
  logoutAgentBackend: (backend: ExternalAgentBackendId) => Promise<AgentBackendsSnapshot>;
  applyBackendSetup: (state: BackendSetupState) => void;
  startBackendSetup: (
    backend: ExternalAgentBackendId,
    options?: { forceInstall?: boolean },
  ) => Promise<BackendSetupState>;
  submitBackendSetupCode: (code: string) => Promise<BackendSetupState>;
  cancelBackendSetup: () => Promise<BackendSetupState>;
  setSelectedWorkspaceCwd: (cwd: string) => void;
  openWorkspaceFolder: () => Promise<Workspace | null>;
  selectDefaultModel: (model: string, provider: string) => Promise<void>;
  resolveApproval: (request: ApprovalWaitRequest, approved: boolean) => Promise<void>;
  resolveUserInput: (request: UserInputWaitRequest, answers: Record<string, string>) => Promise<void>;
  exitPlan: (request: PlanExitWaitRequest, approved: boolean) => Promise<void>;
  mcpAuthRequested: (request: McpAuthWaitRequest) => void;
  mcpAuthSkip: (id: string) => Promise<void>;
  mcpAuthApiKeySubmit: (id: string, apiKey: string) => Promise<void>;
  mcpOAuthComplete: (id: string, status: "complete" | "failed", error?: string) => void;
  applyAppearance: (appearance: SystemAppearance) => void;
  applyStatus: (status: RoderStatus) => void;
  applyStderr: (message: string) => void;
  applyNotification: (notification: RoderNotification) => void;
  hydrateSwarmForThread: (threadId: string) => Promise<void>;
  sendSwarmMemberMessage: (teamId: string, memberId: string, text: string) => Promise<void>;
  interruptSwarmMember: (teamId: string, memberId: string, turnId?: string) => Promise<void>;
};

type ThreadControlState = {
  model: string;
  modelProvider: string;
  reasoning: ReasoningEffort;
  policyMode?: PolicyMode;
  agentSwarmMode: boolean;
  selectionMode: ModelSelectionMode;
};

const initialStatus: RoderStatus = {
  state: "starting",
  binary: "unresolved",
};

const initialBackendSetup: BackendSetupState = {
  backend: null,
  phase: "idle",
  message: "",
  authUrl: null,
  error: null,
};

const initialAgentBackends: Record<AgentBackendId, AgentBackendStatus> = {
  roder: {
    id: "roder",
    name: "Roder",
    description: "Native Roder runtime with all your configured model providers.",
    state: "connected",
    runtimeInstalled: true,
    runtimePath: null,
    connected: true,
    modelCount: 0,
    models: [],
    error: null,
  },
  codex: {
    id: "codex",
    name: "Codex",
    description: "OpenAI Codex agent backend via the Codex CLI app-server.",
    state: "disconnected",
    runtimeInstalled: false,
    runtimePath: null,
    connected: false,
    modelCount: 0,
    models: [],
    error: null,
  },
  antigravity: {
    id: "antigravity",
    name: "Antigravity",
    description: "Google Antigravity agent backend via the official agy CLI.",
    state: "disconnected",
    runtimeInstalled: false,
    runtimePath: null,
    connected: false,
    modelCount: 0,
    models: [],
    error: null,
  },
  "claude-code": {
    id: "claude-code",
    name: "Claude Code",
    description: "Interactive Claude Code CLI with native workflows and subagents.",
    state: "disconnected",
    runtimeInstalled: false,
    runtimePath: null,
    connected: false,
    modelCount: 0,
    models: [],
    error: null,
  },
  pi: {
    id: "pi",
    name: "Pi",
    description: "Pi coding agent with its own providers and extensions.",
    state: "disconnected",
    runtimeInstalled: false,
    runtimePath: null,
    connected: false,
    modelCount: 0,
    models: [],
    error: null,
  },
};

function threadBackendFor(thread: RoderThread | undefined): AgentBackendId {
  if (thread?.agentBackend) {
    return thread.agentBackend;
  }
  if (thread?.modelProvider === "pi") return "pi";
  if (thread?.modelProvider === "antigravity") {
    return "antigravity";
  }
  return "roder";
}

function modelsForBackend(
  state: Pick<RoderStore, "models" | "hiddenModelIds" | "agentBackends">,
  backend: AgentBackendId,
): RoderModel[] {
  if (backend === "roder") {
    return visibleModelsFor(state.models, state.hiddenModelIds);
  }
  return state.agentBackends[backend]?.models ?? [];
}

function defaultModelForBackend(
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

const initialManualSelection: ModelSelectionMode = {
  type: "manual",
  provider: "",
  model: "",
  reasoning: "medium",
};

function settleRunningThread(thread: RoderThread): RoderThread {
  if (thread.status.type !== "running") {
    return thread;
  }
  return { ...thread, status: { type: "idle", activeTurnId: null, activeFlags: [] } };
}

function settleRunningThreads(threads: RoderThread[]): RoderThread[] {
  return threads.map(settleRunningThread);
}

// Keeps the effort name the engine reported (none, minimal, max, ultra, ...). Whether a model accepts
// it is decided per model by resolveReasoningEffort when a request is sent.
function normalizeReasoningEffort(value: string | undefined | null): ReasoningEffort {
  const trimmed = value?.trim();
  return trimmed ? trimmed : "medium";
}

function reasoningForModel(
  models: RoderModel[],
  provider: string,
  model: string,
  requested: string | null | undefined,
): ReasoningEffort | null {
  const record = models.find((candidate) => candidate.id === model && candidate.modelProvider === provider);
  return resolveReasoningEffort(record, requested);
}

function normalizePolicyMode(value: string | undefined): PolicyMode {
  if (value === "default" || value === "accept_all" || value === "plan" || value === "bypass") {
    return value;
  }
  if (value === "accept_edits" || value === "accept-edits" || value === "accept-all") {
    return "accept_all";
  }
  return "accept_all";
}

function realThreads(threads: RoderThread[]): RoderThread[] {
  return sortThreadsByUpdatedAt(threads.filter((thread) => !thread.id.startsWith("demo-")));
}

function firstThreadId(threads: RoderThread[], fallback: string): string {
  return threads[0]?.id ?? fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function notificationParams(notification: RoderNotification): Record<string, unknown> {
  return isRecord(notification.params) ? notification.params : {};
}

function isItemEventNotification(method: string): boolean {
  return (
    method === "item/started" ||
    method === "item/completed" ||
    method === "item/agentMessage/delta" ||
    method === "item/reasoning/textDelta" ||
    method === "item/reasoning/summaryPartAdded" ||
    method === "item/reasoning/summaryTextDelta"
  );
}

function threadItemEventParam(params: Record<string, unknown>): RoderThreadItemEvent | null {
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

function threadForState(state: RoderStore, threadId: string): RoderThread | undefined {
  return state.threadDetails[threadId] ?? state.threads.find((thread) => thread.id === threadId);
}

function selectedThreadWorkspacePatch(state: RoderStore, thread: RoderThread | undefined): Partial<RoderStore> {
  if (!thread) {
    return {};
  }
  const workspaceSelection = resolveWorkspaceSelection(state.workspaces, {
    workspaceId: thread.workspaceId,
    rootId: thread.rootId,
    path: thread.cwd,
    baseCwd: state.status.cwd,
  });
  const selectedWorkspaceCwd = normalizeCwd(thread.cwd || workspaceSelection?.root.path || "", state.status.cwd);
  const selectedWorkspaceId = thread.workspaceId ?? workspaceSelection?.workspace.id ?? state.selectedWorkspaceId;
  const selectedRootId = thread.rootId ?? workspaceSelection?.root.id ?? state.selectedRootId;

  return {
    selectedWorkspaceCwd: selectedWorkspaceCwd || state.selectedWorkspaceCwd,
    selectedWorkspaceId,
    selectedRootId,
    ...(selectedWorkspaceCwd
      ? { workspaceRecents: upsertWorkspaceRecent(state.workspaceRecents, selectedWorkspaceCwd) }
      : {}),
  };
}

function workspaceSelectionPatchForCwd(state: RoderStore, cwd: string): Partial<RoderStore> {
  const selectedWorkspaceCwd = normalizeCwd(cwd, state.status.cwd);
  const selection = resolveWorkspaceSelection(state.workspaces, {
    path: selectedWorkspaceCwd,
    baseCwd: state.status.cwd,
    preferPath: true,
  });
  return {
    selectedWorkspaceCwd,
    selectedWorkspaceId: selection?.workspace.id ?? "",
    selectedRootId: selection?.root.id ?? "",
    workspaceRecents: upsertWorkspaceRecent(state.workspaceRecents, selectedWorkspaceCwd),
  };
}

function upsertTurn(thread: RoderThread | undefined, incoming: RoderTurn): RoderThread | undefined {
  if (!thread) {
    return thread;
  }
  const turns = thread.turns ? [...thread.turns] : [];
  const index = turns.findIndex((turn) => turn.id === incoming.id);
  if (index === -1) {
    turns.push(incoming);
  } else {
    turns[index] = { ...turns[index], ...incoming, items: incoming.items.length ? incoming.items : turns[index].items };
  }
  return { ...thread, turns };
}

function completeTurn(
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

function markThreadDetailStatus(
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

function patchThreadDetails(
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

let threadHistoryRequestId = 0;
let roderTitlesGeneration = 0;
/** The Roders the current `roderThreadTitles` were made from, to re-title when issues change. */
let titledRoders: RoderAgent[] = [];
let notificationDeltaBatcher: RoderDeltaBatcher | null = null;

export const useRoderStore = create<RoderStore>()(
  persist(
    (set, get) => ({
      status: initialStatus,
      stderr: [],
      threads: [],
      threadDetails: {},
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
      workspaces: [],
      selectedWorkspaceId: "",
      selectedRootId: "",
      selectedWorkspaceCwd: "",
      draftWorktree: null,
      worktreeSetupStep: null,
      setDraftWorktree: (draftWorktree) => set({ draftWorktree }),
      syncWorktreeWorkspaces: (workspaces) =>
        set((state) => {
          const current = workspaces.find((workspace) => workspace.id === state.selectedWorkspaceId);
          const fallback =
            current && !current.roots.some((root) => root.id === state.selectedRootId)
              ? selectedRootForWorkspace(current)
              : null;
          return {
            workspaces: workspaces.reduce(upsertWorkspace, state.workspaces),
            ...(fallback
              ? { selectedRootId: fallback.id, selectedWorkspaceCwd: fallback.path, draftWorktree: null }
              : {}),
          };
        }),
      workspaceRecents: [],
      pendingWaitRequestsByThread: {},
      pendingMcpAuthRequests: [],
      unreadFinishedThreads: {},
      viewingThreadId: null,
      setViewingThreadId: (threadId) =>
        set((state) => {
          const unreadFinishedThreads = threadId
            ? clearThreadUnreadFinished(state.unreadFinishedThreads, threadId)
            : state.unreadFinishedThreads;
          if (state.viewingThreadId === threadId && unreadFinishedThreads === state.unreadFinishedThreads) {
            return {};
          }
          return { viewingThreadId: threadId, unreadFinishedThreads };
        }),
      appearance: "light",
      busy: false,
      hydrated: false,
      error: null,

      bootstrap: async () => {
        set({ busy: true, error: null });
        void get().refreshRoderThreadTitles();
        try {
          const readyStatus = await roderIpc.start();
          const [status, threadResult, modelResult, providerResult, settings, workspaceResult, backendsSnapshot] =
            await Promise.all([
              roderIpc.status().then((current) => (current.state === "starting" ? readyStatus : current)),
              roderIpc.listThreads(50),
              roderIpc.listModels(),
              listProvidersForBootstrap(),
              roderIpc.settings(),
              listWorkspacesForBootstrap(),
              readAgentBackendsForBootstrap(),
            ]);

          const threads = realThreads(normalizeThreadsCwd(threadResult.data, status.cwd));
          const current = get();
          const providers = providerResult.providers ?? [];
          const providerModels = modelsFromProviders(providers);
          const listedModels = normalizeModelRecords(Array.isArray(modelResult?.models) ? modelResult.models : []);
          const models = configuredModelsFor(mergeModelCatalogs(providerModels, listedModels), providers).filter(
            (model) => !isRetiredModel(model),
          );
          const hiddenModelIds = compactHiddenModelIds(models, current.hiddenModelIds);
          const visibleModels = visibleModelsFor(models, hiddenModelIds);
          const activeThreadId = threads.some((thread) => thread.id === current.activeThreadId)
            ? current.activeThreadId
            : firstThreadId(threads, "");
          const activeThread = threads.find((thread) => thread.id === activeThreadId);
          const workspaces = workspaceResult.workspaces ?? [];
          const workspaceSelection = resolveWorkspaceSelection(workspaces, {
            workspaceId: current.selectedWorkspaceId || activeThread?.workspaceId || "",
            rootId: current.selectedRootId || activeThread?.rootId || "",
            path: current.selectedWorkspaceCwd || activeThread?.cwd || status.cwd || "",
            baseCwd: status.cwd,
          });
          const selectedWorkspaceCwd = workspaceSelection?.root.path
            ? normalizeCwd(workspaceSelection.root.path, status.cwd)
            : normalizeCwd(current.selectedWorkspaceCwd || activeThread?.cwd || status.cwd || "", status.cwd);
          const currentSelectedModelRecord =
            visibleModels.find(
              (model) => model.id === settings.default_model && model.modelProvider === settings.default_provider,
            ) ??
            visibleModels.find((model) => model.isDefault) ??
            visibleModels[0];
          const currentSelectedModel = currentSelectedModelRecord?.id || settings.default_model;
          const currentSelectedModelProvider = currentSelectedModelRecord?.modelProvider || settings.default_provider;
          const defaultPolicyMode = normalizePolicyMode(settings.default_mode);
          const agentSwarmMode = Boolean(settings.agentSwarmMode ?? settings.agent_swarm_mode ?? false);
          const agentSwarmModeAvailable = Boolean(
            status.appServerMethods?.includes("thread/set_agent_swarm_mode") ||
            "agentSwarmMode" in settings ||
            "agent_swarm_mode" in settings,
          );
          const defaultReasoning = normalizeReasoningEffort(
            settings.default_reasoning || currentSelectedModelRecord?.defaultReasoningEffort,
          );
          const providerSelectionMode =
            providerResult.selectionMode ??
            manualSelection(
              currentSelectedModelProvider,
              currentSelectedModel,
              providerResult.active_reasoning || settings.default_reasoning,
            );
          const savedThreadControls = activeThreadId ? current.threadControlsByThread[activeThreadId] : undefined;
          const savedControls = activeThreadId ? savedThreadControls : current.draftComposerPreferences;

          const effectiveBackend: AgentBackendId = activeThread
            ? threadBackendFor(activeThread)
            : backendsSnapshot.activeBackend;
          const externalBackendModels =
            effectiveBackend !== "roder" ? (backendsSnapshot.backends[effectiveBackend]?.models ?? []) : [];
          const externalDefaultModel =
            externalBackendModels.find((model) => model.isDefault) ?? externalBackendModels[0];
          const resolvedSelectedModel =
            activeThread?.model ||
            (effectiveBackend !== "roder" ? externalDefaultModel?.id : undefined) ||
            currentSelectedModel;
          const resolvedSelectedModelProvider =
            activeThread?.modelProvider ||
            (effectiveBackend !== "roder" ? externalDefaultModel?.modelProvider || effectiveBackend : undefined) ||
            currentSelectedModelProvider;
          const resolvedActiveSelectionMode =
            activeThread?.selectionMode ??
            (effectiveBackend !== "roder"
              ? manualSelection(
                  resolvedSelectedModelProvider,
                  resolvedSelectedModel,
                  externalDefaultModel?.defaultReasoningEffort || defaultReasoning,
                )
              : providerSelectionMode);

          set({
            status,
            threads,
            nextThreadCursor: threadResult.nextCursor ?? null,
            loadingMoreThreads: false,
            models,
            routingOptions: providerResult.routingOptions ?? [],
            providers,
            activeBackend: effectiveBackend,
            agentBackends: backendsSnapshot.backends,
            hiddenModelIds,
            defaultModel: currentSelectedModel,
            defaultModelProvider: currentSelectedModelProvider,
            defaultSelectionMode: providerSelectionMode,
            defaultReasoning,
            defaultPolicyMode,
            selectedWorkspaceCwd,
            workspaces,
            selectedWorkspaceId: workspaceSelection?.workspace.id ?? "",
            selectedRootId: workspaceSelection?.root.id ?? "",
            workspaceRecents: upsertWorkspaceRecent(current.workspaceRecents, selectedWorkspaceCwd),
            selectedModel: savedThreadControls?.model || resolvedSelectedModel,
            selectedModelProvider: savedThreadControls?.modelProvider || resolvedSelectedModelProvider,
            selectedSelectionMode: savedThreadControls?.selectionMode ?? resolvedActiveSelectionMode,
            selectedReasoning:
              savedControls?.reasoning ??
              (activeThread?.selectionMode?.reasoning
                ? normalizeReasoningEffort(activeThread.selectionMode.reasoning)
                : effectiveBackend !== "roder" && externalDefaultModel?.defaultReasoningEffort
                  ? normalizeReasoningEffort(externalDefaultModel.defaultReasoningEffort)
                  : defaultReasoning),
            selectedPolicyMode: savedControls?.policyMode ?? defaultPolicyMode,
            defaultAgentSwarmMode: agentSwarmMode,
            agentSwarmMode: savedThreadControls?.agentSwarmMode ?? agentSwarmMode,
            agentSwarmModeAvailable,
            activeThreadId,
            hydrated: true,
            busy: false,
            error: null,
          });

          if (activeThreadId) {
            void get().selectThread(activeThreadId, { pushHistory: false });
          }

          // Fire-and-forget: archive stale empty untitled threads without delaying boot.
          void runStaleEmptyThreadCleanup({
            listThreads: (limit, cursor) => roderIpc.listThreads(limit, cursor),
            archiveThread: (threadId) => roderIpc.archiveThread(threadId),
            refreshThreads: () => get().refreshThreads(),
            getActiveThreadId: () => get().activeThreadId,
          });
        } catch (error) {
          set({
            status: { state: "error", binary: "unresolved", message: (error as Error).message },
            busy: false,
            hydrated: true,
            error: (error as Error).message,
          });
        }
      },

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
          current.threadHistoryByThread[threadId]?.loaded
        ) {
          if (current.unreadFinishedThreads[threadId]) {
            set((state) => ({
              unreadFinishedThreads: clearThreadUnreadFinished(state.unreadFinishedThreads, threadId),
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
          if (baseline) details[threadId] = baseline;
          return {
            activeThreadId: threadId,
            activeBackend: threadBackendFor(selectedThread),
            busy: isThreadRunning(selectedThread),
            unreadFinishedThreads: clearThreadUnreadFinished(state.unreadFinishedThreads, threadId),
            ...threadComposerControls(state, threadId, selectedThread),
            ...selectedWorkspacePatch,
            threadDetails: details,
            threadHistoryByThread: {
              ...histories,
              [threadId]: { ...emptyThreadHistoryState, requestId, loading: !options.deferRead },
            },
            backStack:
              options.pushHistory && current.activeThreadId
                ? [...current.backStack, { threadId: current.activeThreadId, at: Date.now() }].slice(-80)
                : current.backStack,
            forwardStack: options.pushHistory ? [] : current.forwardStack,
            error: null,
          };
        });

        if (!threadId) {
          return;
        }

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
            return {
              busy: threadIsActive ? isThreadRunning(thread) : state.busy,
              ...(threadIsActive ? { activeBackend: threadBackendFor(thread) } : {}),
              threadDetails: { ...state.threadDetails, [threadId]: thread },
              threads: upsertThread(state.threads, { ...thread, turns: undefined }),
              threadHistoryByThread: {
                ...state.threadHistoryByThread,
                [threadId]: {
                  ...emptyThreadHistoryState,
                  requestId,
                  loaded: !options.deferRead,
                  before: "before" in result ? (result.before as string | null) : null,
                  hasMore: "hasMore" in result && Boolean(result.hasMore),
                },
              },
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
          notificationDeltaBatcher?.flush();
          set((state) => {
            const latest = state.threadHistoryByThread[threadId];
            if (latest?.requestId !== requestId || latest.before !== before) return {};
            return {
              threadDetails: {
                ...state.threadDetails,
                [threadId]: mergeOlderThreadHistory(state.threadDetails[threadId], incoming),
              },
              threadHistoryByThread: {
                ...state.threadHistoryByThread,
                [threadId]: { ...latest, before: page.before, hasMore: page.hasMore, loadingOlder: false },
              },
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
        if (!result.thread || result.thread.id !== threadId)
          throw new Error("Could not refresh the project thread model");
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
          return {
            threads: upsertThread(state.threads, thread),
            threadDetails: { ...state.threadDetails, [threadId]: thread },
            threadControlsByThread: setThreadControls(state.threadControlsByThread, threadId, {
              model: thread.model,
              modelProvider: thread.modelProvider,
              selectionMode,
              reasoning,
              policyMode: prior?.policyMode,
              agentSwarmMode: prior?.agentSwarmMode ?? state.agentSwarmMode,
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
            const { [threadId]: _archivedDetail, ...threadDetails } = state.threadDetails;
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

      newProject: async (params) => {
        set({ error: null });
        try {
          const current = get();
          let createParams = params;
          if (!createParams) {
            const folder = await roderIpc.openWorkspaceFolder(current.selectedWorkspaceCwd || current.status.cwd);
            if (!folder) {
              return;
            }
            createParams = { roots: [{ path: folder }], defaultRootPath: folder };
          }
          const defaultRootPath = createParams.defaultRootPath ?? createParams.roots[0]?.path;
          if (!defaultRootPath) {
            throw new Error("Add at least one workspace folder before creating a project");
          }
          set({ busy: true });
          const created = await roderIpc.createWorkspace({ ...createParams, defaultRootPath });
          set((state) => ({
            workspaces: upsertWorkspace(state.workspaces, created.workspace),
            selectedWorkspaceId: created.workspace.id,
            selectedRootId: created.workspace.defaultRootId,
            selectedWorkspaceCwd: selectedRootForWorkspace(created.workspace)?.path ?? defaultRootPath,
          }));
          const threadId = await createThreadForPrompt(set, get, undefined, { recordHistory: true, clearBusy: true });
          return { threadId, workspaceId: created.workspace.id };
        } catch (error) {
          set({ busy: false, error: (error as Error).message });
        }
      },

      newThread: async () => {
        set({ busy: true, error: null });
        try {
          await startThreadForSelection(set, get);
        } catch (error) {
          set({ busy: false, error: (error as Error).message });
        }
      },

      stageNewThread: (cwd) => {
        set((state) => ({
          activeThreadId: "",
          draftWorktree: null,
          busy: false,
          ...draftComposerControls(state),
          ...workspaceSelectionPatchForCwd(state, cwd),
          error: null,
        }));
      },

      runCommandInvocation: async (invocation) => {
        const name = invocation.name.trim();
        if (!name) {
          return;
        }

        const initialState = get();
        let threadId = initialState.activeThreadId;
        const activeThread =
          initialState.threadDetails[threadId] ?? initialState.threads.find((thread) => thread.id === threadId);
        let markedTurnStarting = false;

        if (!threadId && initialState.busy) {
          return;
        }
        if (threadId !== "" && isThreadRunning(activeThread)) {
          throw new Error("Thread is still running");
        }

        set({ busy: true, error: null });

        try {
          const commandText = commandInvocationText({ name, arguments: invocation.arguments });
          if (!threadId) {
            threadId = await createThreadForPrompt(set, get, commandText);
          } else {
            set((state) => patchThreadPreviewFromPrompt(state, threadId, commandText));
          }

          markedTurnStarting = true;
          set((state) => ({
            threads: markThreadStatus(state.threads, threadId, {
              type: "running",
              activeTurnId: null,
              activeFlags: [],
            }),
            threadDetails: markThreadDetailStatus(state.threadDetails, threadId, {
              type: "running",
              activeTurnId: null,
              activeFlags: [],
            }),
          }));

          const commandState = get();
          const thread = threadForState(commandState, threadId);
          const workspace = thread?.cwd || commandState.selectedWorkspaceCwd || commandState.status.cwd || undefined;
          const started = await roderIpc.runCommand({
            threadId,
            name,
            arguments: invocation.arguments,
            workspace,
          });
          if (typeof started.turn_id !== "string" || !started.turn_id) {
            throw new Error("roder app-server did not return a command turn");
          }
          set((state) => ({
            threads: markThreadStatus(state.threads, threadId, {
              type: "running",
              activeTurnId: started.turn_id,
              activeFlags: [],
            }),
            threadDetails: markThreadDetailStatus(state.threadDetails, threadId, {
              type: "running",
              activeTurnId: started.turn_id,
              activeFlags: [],
            }),
          }));
        } catch (error) {
          set((state) => ({
            busy: false,
            error: (error as Error).message,
            threads: markedTurnStarting
              ? markThreadStatus(state.threads, threadId, { type: "idle", activeTurnId: null, activeFlags: [] })
              : state.threads,
            threadDetails: markedTurnStarting
              ? markThreadDetailStatus(state.threadDetails, threadId, {
                  type: "idle",
                  activeTurnId: null,
                  activeFlags: [],
                })
              : state.threadDetails,
          }));
          throw error;
        }
      },

      addQueuedPrompt: (threadId, prompt, attachments = []) => {
        const text = prompt.trim();
        const queueKey = queueKeyForThread(threadId);
        const queuedPrompt: QueuedPrompt = {
          id: crypto.randomUUID(),
          prompt: text,
          attachments,
          createdAt: Date.now(),
        };
        set((state) => ({
          queuedPromptsByThread: {
            ...state.queuedPromptsByThread,
            [queueKey]: [...(state.queuedPromptsByThread[queueKey] ?? []), queuedPrompt],
          },
        }));
        return queuedPrompt;
      },

      removeQueuedPrompt: (threadId, queuedPromptId) => {
        const queueKey = queueKeyForThread(threadId);
        set((state) => ({
          queuedPromptsByThread: removeQueuedPrompt(state.queuedPromptsByThread, queueKey, queuedPromptId),
        }));
      },

      sendPrompt: async (prompt, attachments = []) => {
        const text = prompt.trim();
        if (!text && attachments.length === 0) {
          return;
        }

        const initialState = get();
        let threadId = initialState.activeThreadId;
        if (!threadId && initialState.worktreeSetupStep) {
          throw new Error("A worktree checkout is already being prepared.");
        }
        const activeThread = threadForState(initialState, threadId);
        const backendModels = modelsForBackend(initialState, initialState.activeBackend);
        const plannedModel =
          initialState.activeBackend === "roder"
            ? effectiveSelectedModel(
                initialState.models,
                initialState.hiddenModelIds,
                initialState.selectedModel,
                initialState.selectedModelProvider,
              )
            : (selectedModelRecord(backendModels, initialState.selectedModel, initialState.selectedModelProvider) ??
              backendModels[0]);
        const plannedProvider =
          plannedModel?.modelProvider ??
          selectedModelProvider(backendModels, initialState.selectedModel, initialState.selectedModelProvider) ??
          initialState.selectedModelProvider;
        const targetBackend: AgentBackendId =
          initialState.activeBackend !== "roder"
            ? initialState.activeBackend
            : !configuredAutoOptionId(initialState.selectedSelectionMode) && plannedProvider === "antigravity"
              ? "antigravity"
              : "roder";
        const switchingBackend = Boolean(threadId && activeThread) && threadBackendFor(activeThread) !== targetBackend;
        const firstPrompt = !threadId || switchingBackend || (activeThread && isUntitledThread(activeThread));
        let markedTurnStarting = false;

        if (threadId !== "" && !switchingBackend && isThreadRunning(activeThread)) {
          throw new Error("Thread is still running");
        }

        set({ busy: true, error: null });

        try {
          if (!threadId || switchingBackend) {
            threadId = await createThreadForPrompt(set, get, text, {
              recordHistory: switchingBackend,
              agentBackend: targetBackend,
            });
          } else {
            set((state) => patchThreadPreviewFromPrompt(state, threadId, text));
          }

          markedTurnStarting = true;
          set((state) => ({
            threads: markThreadStatus(state.threads, threadId, {
              type: "running",
              activeTurnId: null,
              activeFlags: [],
            }),
            threadDetails: markThreadDetailStatus(state.threadDetails, threadId, {
              type: "running",
              activeTurnId: null,
              activeFlags: [],
            }),
          }));
          const turnState = initialState.activeThreadId === threadId ? initialState : get();
          const turnBackendModels = modelsForBackend(turnState, targetBackend);
          const turnModel =
            targetBackend === "roder"
              ? effectiveSelectedModel(
                  turnState.models,
                  turnState.hiddenModelIds,
                  turnState.selectedModel,
                  turnState.selectedModelProvider,
                )
              : (selectedModelRecord(turnBackendModels, turnState.selectedModel, turnState.selectedModelProvider) ??
                turnBackendModels[0]);
          const selectedTurnModel = turnModel?.id ?? turnState.selectedModel;
          const started = await roderIpc.startTurn(threadId, text, attachments, {
            ...(targetBackend === "roder" && configuredAutoOptionId(turnState.selectedSelectionMode)
              ? {}
              : {
                  modelProvider:
                    turnModel?.modelProvider ??
                    selectedModelProvider(turnBackendModels, selectedTurnModel, turnState.selectedModelProvider) ??
                    (targetBackend === "roder" ? turnState.selectedModelProvider : targetBackend),
                  model: selectedTurnModel,
                  reasoning: resolveReasoningEffort(turnModel, turnState.selectedReasoning) ?? undefined,
                }),
            policyMode: turnState.selectedPolicyMode,
          });
          if (!started.turnId) {
            throw new Error("roder app-server did not return a turn");
          }
          if (firstPrompt && text) {
            const { models, utilityModel } = get();
            const utility = resolveUtilityModel(models, utilityModel, turnModel?.modelProvider);
            if (utility) {
              const titledThreadId = threadId;
              void roderIpc
                .generateSessionTitle({
                  prompt: text.slice(0, 2_000),
                  provider: utility.modelProvider,
                  model: utility.id,
                })
                .then((title) => {
                  if (!title) return;
                  const generated = {
                    title,
                    openingPreviews: openingMessagePreviews(text, optimisticThreadPreview(text)),
                  };
                  set((state) =>
                    state.sessionTitles[titledThreadId]
                      ? state
                      : {
                          sessionTitles: { ...state.sessionTitles, [titledThreadId]: generated },
                        },
                  );
                })
                .catch(() => {
                  /* The conversation continues with its prompt preview. */
                });
            }
          }
          const userImages = attachments.flatMap((attachment) =>
            attachment.imageUrl ? [{ imageUrl: attachment.imageUrl }] : [],
          );
          set((state) => {
            const runningStatus: RoderThread["status"] = {
              type: "running",
              activeTurnId: started.turnId,
              activeFlags: [],
            };
            const existingDetail = threadForState(state, threadId);
            const ensuredDetail =
              targetBackend === "codex" || targetBackend === "antigravity"
                ? ensureTurnUserMessage(existingDetail, started.turnId, text, userImages)
                : existingDetail;
            return {
              busy: state.activeThreadId === threadId ? true : state.busy,
              error: null,
              threads: markThreadStatus(state.threads, threadId, runningStatus),
              threadDetails: ensuredDetail
                ? { ...state.threadDetails, [threadId]: { ...ensuredDetail, status: runningStatus } }
                : markThreadDetailStatus(state.threadDetails, threadId, runningStatus),
            };
          });
        } catch (error) {
          set((state) => ({
            busy: false,
            error: (error as Error).message,
            threads: markedTurnStarting
              ? markThreadStatus(state.threads, threadId, { type: "idle", activeTurnId: null, activeFlags: [] })
              : state.threads,
            threadDetails: markedTurnStarting
              ? markThreadDetailStatus(state.threadDetails, threadId, {
                  type: "idle",
                  activeTurnId: null,
                  activeFlags: [],
                })
              : state.threadDetails,
          }));
          throw error;
        }
      },

      steerPrompt: async (prompt, attachments = []) => {
        const text = prompt.trim();
        if (!text && attachments.length === 0) {
          return;
        }
        const state = get();
        const threadId = state.activeThreadId;
        const activeThread = state.threadDetails[threadId] ?? state.threads.find((thread) => thread.id === threadId);
        const activeTurnId = activeTurnIdForThread(activeThread);
        const targetBackend = activeThread ? threadBackendFor(activeThread) : state.activeBackend;
        const clearSteering = (record: Record<string, true>): Record<string, true> => {
          if (!record[threadId]) return record;
          const next = { ...record };
          delete next[threadId];
          return next;
        };
        try {
          if (!threadId || !activeTurnId || !isThreadRunning(activeThread)) {
            throw new Error("No running turn to steer");
          }
          set((latest) => ({
            error: null,
            steeringThreadIds: { ...latest.steeringThreadIds, [threadId]: true },
          }));
          const steered = await roderIpc.steerTurn(threadId, activeTurnId, text, attachments);
          const nextTurnId = steered?.turnId || activeTurnId;
          const userImages = attachments.flatMap((attachment) =>
            attachment.imageUrl ? [{ imageUrl: attachment.imageUrl }] : [],
          );
          set((latest) => {
            const nextSteering = clearSteering(latest.steeringThreadIds);
            if (!nextTurnId || (nextTurnId === activeTurnId && targetBackend === "roder")) {
              return { steeringThreadIds: nextSteering };
            }
            const runningStatus: RoderThread["status"] = {
              type: "running",
              activeTurnId: nextTurnId,
              activeFlags: [],
            };
            const existingDetail = threadForState(latest, threadId);
            const ensuredDetail =
              targetBackend !== "claude-code" && (nextTurnId !== activeTurnId || targetBackend !== "roder")
                ? ensureTurnUserMessage(existingDetail, nextTurnId, text, userImages)
                : existingDetail;
            return {
              steeringThreadIds: nextSteering,
              busy: latest.activeThreadId === threadId ? true : latest.busy,
              threads: markThreadStatus(latest.threads, threadId, runningStatus),
              threadDetails: ensuredDetail
                ? { ...latest.threadDetails, [threadId]: { ...ensuredDetail, status: runningStatus } }
                : markThreadDetailStatus(latest.threadDetails, threadId, runningStatus),
            };
          });
        } catch (error) {
          const message = (error as Error).message;
          set((latest) => {
            const nextSteering = clearSteering(latest.steeringThreadIds);
            const thread = threadForState(latest, threadId);
            // A rejected steer can reveal a missed completion notification. Do not
            // clear a newer turn that started while the request was in flight.
            if (/no active turn to steer/i.test(message) && activeTurnIdForThread(thread) === activeTurnId) {
              const status: RoderThread["status"] = { type: "idle", activeTurnId: null, activeFlags: [] };
              return {
                steeringThreadIds: nextSteering,
                error: message,
                threads: markThreadStatus(latest.threads, threadId, status),
                threadDetails: markThreadDetailStatus(latest.threadDetails, threadId, status),
                busy: latest.activeThreadId === threadId ? false : latest.busy,
              };
            }
            return { steeringThreadIds: nextSteering, error: message };
          });
          throw error;
        }
      },

      stopTurn: async () => {
        const state = get();
        if (!state.activeThreadId) {
          return;
        }
        const activeThread = state.threads.find((thread) => thread.id === state.activeThreadId);
        try {
          await roderIpc.interruptTurn(state.activeThreadId, activeTurnIdForThread(activeThread) || undefined);
        } catch (error) {
          set({ error: (error as Error).message });
        }
      },

      restart: async () => {
        set({ busy: true, error: null, threadHistoryByThread: {} });
        try {
          const status = await roderIpc.restart();
          set({ status, busy: false });
          await get().bootstrap();
        } catch (error) {
          set({ busy: false, error: (error as Error).message });
        }
      },

      setDefaultModel: (defaultModel, defaultModelProvider) =>
        set((state) => ({
          defaultModel,
          defaultModelProvider:
            defaultModelProvider ??
            selectedModelProvider(state.models, defaultModel, state.defaultModelProvider) ??
            state.defaultModelProvider,
          defaultSelectionMode: manualSelection(
            defaultModelProvider ??
              selectedModelProvider(state.models, defaultModel, state.defaultModelProvider) ??
              state.defaultModelProvider,
            defaultModel,
            state.defaultReasoning,
          ),
        })),
      setDefaultAutoModel: (optionId) =>
        set((state) => {
          const option = state.routingOptions.find((candidate) => candidate.id === optionId);
          if (!option) {
            return {};
          }
          return {
            defaultModel: option.baseline.model,
            defaultModelProvider: option.baseline.provider,
            defaultSelectionMode: autoSelection(option),
          };
        }),
      setDefaultReasoning: (defaultReasoning) => set({ defaultReasoning }),
      setDefaultPolicyMode: (defaultPolicyMode) => {
        const mode = normalizePolicyMode(defaultPolicyMode);
        set({ pendingDefaultPolicyMode: mode, error: null });
      },
      setSelectedModel: async (selectedModel, selectedModelProviderOverride) => {
        const initialState = get();
        const availableModels =
          initialState.activeBackend === "roder"
            ? initialState.models
            : modelsForBackend(initialState, initialState.activeBackend);
        const selectedProvider =
          selectedModelProviderOverride ??
          selectedModelProvider(availableModels, selectedModel, initialState.selectedModelProvider) ??
          (initialState.activeBackend === "roder" ? initialState.selectedModelProvider : initialState.activeBackend);
        const nextReasoning =
          reasoningForModel(availableModels, selectedProvider, selectedModel, initialState.selectedReasoning) ??
          initialState.selectedReasoning;
        const selectionMode = manualSelection(selectedProvider, selectedModel, nextReasoning);
        applySelectedModelState(set, selectedModel, selectedProvider, selectionMode, nextReasoning);
        await applyLiveModelSelection(set, get, selectionMode);
      },
      setSelectedAutoModel: async (optionId) => {
        const option = get().routingOptions.find((candidate) => candidate.id === optionId);
        if (!option) {
          return;
        }
        const selectionMode = autoSelection(option);
        applySelectedModelState(set, option.baseline.model, option.baseline.provider, selectionMode);
        await applyLiveModelSelection(set, get, selectionMode);
      },
      setModelVisibility: (modelId, visible) =>
        set((state) => {
          const currentHidden = new Set(compactHiddenModelIds(state.models, state.hiddenModelIds));
          const targetKeys = state.models.flatMap((model) =>
            modelKey(model) === modelId || model.id === modelId ? [modelKey(model)] : [],
          );
          const keysToUpdate = targetKeys.length > 0 ? targetKeys : [modelId];
          if (visible) {
            for (const key of keysToUpdate) {
              currentHidden.delete(key);
            }
          } else {
            for (const key of keysToUpdate) {
              currentHidden.add(key);
            }
          }
          const nextVisibleModels = visibleModelsFor(state.models, [...currentHidden]);
          if (nextVisibleModels.length === 0) {
            return {};
          }
          const selectedVisible = nextVisibleModels.some(
            (model) => model.id === state.selectedModel && model.modelProvider === state.selectedModelProvider,
          );
          const nextSelectedModel = nextVisibleModels[0];
          const selectedModel = selectedVisible ? state.selectedModel : (nextSelectedModel?.id ?? state.selectedModel);
          const selectedModelProviderValue = selectedVisible
            ? state.selectedModelProvider
            : (nextSelectedModel?.modelProvider ??
              selectedModelProvider(state.models, selectedModel, state.selectedModelProvider) ??
              state.selectedModelProvider);
          return {
            hiddenModelIds: compactHiddenModelIds(state.models, [...currentHidden]),
            selectedModel,
            selectedModelProvider: selectedModelProviderValue,
          };
        }),
      resetVisibleModels: () => set({ hiddenModelIds: [] }),
      setUtilityModel: (utilityModel) => set({ utilityModel }),
      refreshProviders: async () => {
        const [providerResult, modelResult] = await Promise.all([
          roderIpc.listProviders(),
          roderIpc.listModels().catch(() => ({ models: [] })),
        ]);
        const listedModels = Array.isArray(modelResult?.models) ? modelResult.models : [];
        set((state) => applyProviderCatalog(state, providerResult, listedModels));
      },
      configureProvider: async (provider, apiKey) => {
        set({ error: null });
        await roderIpc.configureProvider(provider, apiKey);
        await get().refreshProviders();
      },
      applyAgentBackends: (snapshot) =>
        set((state) => {
          const nextBackends = snapshot.backends;
          const activeBackend = state.activeThreadId ? state.activeBackend : snapshot.activeBackend;
          const nextState = { ...state, activeBackend, agentBackends: nextBackends };
          if (activeBackend !== "roder") {
            const backendModels = modelsForBackend(nextState, activeBackend);
            const keepsCurrent = backendModels.some((model) => model.id === state.selectedModel);
            if (!keepsCurrent && backendModels.length > 0) {
              const chosen = defaultModelForBackend(nextState, activeBackend);
              if (chosen) {
                const reasoning = normalizeReasoningEffort(chosen.defaultReasoningEffort || state.selectedReasoning);
                return {
                  activeBackend,
                  agentBackends: nextBackends,
                  selectedModel: chosen.id,
                  selectedModelProvider: chosen.modelProvider || activeBackend,
                  selectedSelectionMode: manualSelection(chosen.modelProvider || activeBackend, chosen.id, reasoning),
                  selectedReasoning: reasoning,
                };
              }
            }
          }
          return {
            activeBackend,
            agentBackends: nextBackends,
          };
        }),
      selectAgentBackend: async (backend) => {
        set({ error: null });
        const snapshot = await roderIpc.selectAgentBackend(backend);
        set((state) => {
          const nextState = { ...state, activeBackend: snapshot.activeBackend, agentBackends: snapshot.backends };
          const chosen = defaultModelForBackend(nextState, snapshot.activeBackend);
          if (!chosen) {
            return {
              activeBackend: snapshot.activeBackend,
              agentBackends: snapshot.backends,
              error: null,
            };
          }
          const provider =
            chosen.modelProvider ||
            (snapshot.activeBackend === "roder" ? state.defaultModelProvider : snapshot.activeBackend);
          const reasoning = normalizeReasoningEffort(chosen.defaultReasoningEffort || state.selectedReasoning);
          const selectionMode = manualSelection(provider, chosen.id, reasoning);
          return {
            activeBackend: snapshot.activeBackend,
            agentBackends: snapshot.backends,
            selectedModel: chosen.id,
            selectedModelProvider: provider,
            selectedSelectionMode: selectionMode,
            selectedReasoning: reasoning,
            error: null,
          };
        });
        return snapshot;
      },
      connectAgentBackend: async (backend, options) => {
        set({ error: null });
        const snapshot = await roderIpc.connectAgentBackend(backend, options);
        get().applyAgentBackends(snapshot);
        await get().refreshProviders();
        return snapshot;
      },
      logoutAgentBackend: async (backend) => {
        set({ error: null });
        const snapshot = await roderIpc.logoutAgentBackend(backend);
        get().applyAgentBackends(snapshot);
        await get().refreshProviders();
        return snapshot;
      },
      applyBackendSetup: (backendSetup) => set({ backendSetup }),
      startBackendSetup: async (backend, options) => {
        const next = await roderIpc.startBackendSetup(backend, options);
        set({ backendSetup: next });
        return next;
      },
      submitBackendSetupCode: async (code) => {
        const next = await roderIpc.submitBackendSetupCode(code);
        set({ backendSetup: next });
        return next;
      },
      cancelBackendSetup: async () => {
        const next = await roderIpc.cancelBackendSetup();
        set({ backendSetup: next });
        return next;
      },
      setSelectedReasoning: (selectedReasoning) =>
        set((state) => ({
          selectedReasoning,
          ...selectedComposerPreferencePatch(state, { reasoning: selectedReasoning }),
        })),
      setAgentSwarmMode: async (enabled) => {
        const state = get();
        const activeThreadId = state.activeThreadId;
        const previousEnabled = state.agentSwarmMode;
        set((state) => ({
          agentSwarmMode: enabled,
          threadControlsByThread: updateActiveThreadControls(state, { agentSwarmMode: enabled }),
          error: null,
        }));
        try {
          const result = await roderIpc.setThreadAgentSwarmMode(enabled, activeThreadId || undefined);
          const applied = Boolean(result.enabled);
          set((state) => ({
            agentSwarmMode: applied,
            agentSwarmModeAvailable: true,
            threadControlsByThread: updateActiveThreadControls(state, { agentSwarmMode: applied }),
            error: null,
          }));
        } catch (error) {
          set((state) => ({
            agentSwarmMode: previousEnabled,
            threadControlsByThread: updateActiveThreadControls(state, { agentSwarmMode: previousEnabled }),
            error: (error as Error).message,
          }));
        }
      },
      setSelectedPolicyMode: async (selectedPolicyMode) => {
        const initial = get();
        const { activeThreadId, selectedPolicyMode: previousMode } = initial;
        const preference = selectedPolicyMode === null ? undefined : normalizePolicyMode(selectedPolicyMode);
        const previousPreference = activeThreadId
          ? initial.threadControlsByThread[activeThreadId]?.policyMode
          : initial.draftComposerPreferences.policyMode;
        const mode = preference ?? initial.defaultPolicyMode;
        set((state) => ({
          selectedPolicyMode: mode,
          ...selectedComposerPreferencePatch(state, { policyMode: preference }),
          error: null,
        }));
        // A draft has no live thread. For a live thread, reselecting the mode
        // also reapplies it so the engine can reevaluate pending approvals.
        if (!activeThreadId) {
          return;
        }
        try {
          const result = await roderIpc.setThreadMode(mode, "desktop permission selector", activeThreadId);
          const appliedMode = normalizePolicyMode(result.mode || mode);
          set((state) =>
            state.threadControlsByThread[activeThreadId]?.policyMode === preference
              ? {
                  ...(state.activeThreadId === activeThreadId ? { selectedPolicyMode: appliedMode } : {}),
                  threadControlsByThread: setThreadControls(state.threadControlsByThread, activeThreadId, {
                    ...state.threadControlsByThread[activeThreadId],
                    policyMode: preference === undefined ? undefined : appliedMode,
                  }),
                }
              : {},
          );
        } catch (error) {
          set((state) =>
            state.threadControlsByThread[activeThreadId]?.policyMode === preference
              ? {
                  ...(state.activeThreadId === activeThreadId
                    ? { selectedPolicyMode: previousMode, error: (error as Error).message }
                    : {}),
                  threadControlsByThread: setThreadControls(state.threadControlsByThread, activeThreadId, {
                    ...state.threadControlsByThread[activeThreadId],
                    policyMode: previousPreference,
                  }),
                }
              : {},
          );
        }
      },
      saveDefaults: async () => {
        const state = get();
        const requestedMode = state.pendingDefaultPolicyMode ?? state.defaultPolicyMode;
        const model = effectiveSelectedModel(
          state.models,
          state.hiddenModelIds,
          state.defaultModel,
          state.defaultModelProvider,
        );
        const selectionMode = state.defaultSelectionMode;
        const concrete = concreteSelection(selectionMode);
        const selectedModel = model?.id ?? concrete.model ?? state.defaultModel;
        const selectedProvider =
          model?.modelProvider ??
          concrete.provider ??
          selectedModelProvider(state.models, selectedModel, state.defaultModelProvider);
        set({ error: null });
        const [selection, mode] = await Promise.all([
          (selectedModel && selectedProvider) || configuredAutoOptionId(selectionMode)
            ? roderIpc.selectModel(modelSelectChoice(selectionMode, state.defaultReasoning, state.models))
            : null,
          roderIpc.setDefaultMode(requestedMode),
        ]);

        set((current) => {
          const defaultPolicyMode = normalizePolicyMode(mode.default_mode || requestedMode);
          const defaultReasoning = normalizeReasoningEffort(selection?.reasoning || state.defaultReasoning);
          const preference = current.activeThreadId
            ? current.threadControlsByThread[current.activeThreadId]?.policyMode
            : current.draftComposerPreferences.policyMode;
          return {
            ...(selection
              ? {
                  defaultModel: selection.model || selectedModel,
                  defaultModelProvider: selection.provider || selectedProvider,
                  defaultSelectionMode: selection.selectionMode,
                  defaultReasoning,
                }
              : {}),
            defaultPolicyMode,
            pendingDefaultPolicyMode:
              current.pendingDefaultPolicyMode === state.pendingDefaultPolicyMode
                ? null
                : current.pendingDefaultPolicyMode,
            selectedPolicyMode: preference ?? defaultPolicyMode,
            ...(!current.activeThreadId && selection && !current.draftComposerPreferences.reasoning
              ? { selectedReasoning: defaultReasoning }
              : {}),
          };
        });
      },
      setSelectedWorkspaceCwd: (cwd) => set((state) => workspaceSelectionPatchForCwd(state, cwd)),
      openWorkspaceFolder: async () => {
        const state = get();
        const folder = await roderIpc.openWorkspaceFolder(state.selectedWorkspaceCwd || state.status.cwd);
        if (!folder) {
          return null;
        }
        const created = await roderIpc.createWorkspace({ roots: [{ path: folder }], defaultRootPath: folder });
        set((state) => ({
          workspaces: upsertWorkspace(state.workspaces, created.workspace),
          selectedWorkspaceId: created.workspace.id,
          selectedRootId: created.workspace.defaultRootId,
          selectedWorkspaceCwd: selectedRootForWorkspace(created.workspace)?.path ?? folder,
        }));
        return created.workspace;
      },
      selectDefaultModel: async (defaultModel, defaultModelProvider) => {
        const state = get();
        const reasoning =
          reasoningForModel(state.models, defaultModelProvider, defaultModel, state.defaultReasoning) ??
          state.defaultReasoning;
        const selectionMode = manualSelection(defaultModelProvider, defaultModel, reasoning);
        set({ error: null });
        const result = await roderIpc.selectModel(modelSelectChoice(selectionMode, reasoning, state.models));
        const savedReasoning = normalizeReasoningEffort(result.reasoning || reasoning);
        set((current) => ({
          defaultModel: result.model || defaultModel,
          defaultModelProvider: result.provider || defaultModelProvider,
          defaultSelectionMode: result.selectionMode,
          defaultReasoning: savedReasoning,
          ...(current.activeThreadId
            ? {}
            : {
                selectedModel: result.model || defaultModel,
                selectedModelProvider: result.provider || defaultModelProvider,
                selectedSelectionMode: result.selectionMode,
                selectedReasoning: savedReasoning,
              }),
        }));
      },
      resolveApproval: async (request, approved) => {
        markWaitRequestResolving(set, request.threadId, request.id, true);
        try {
          await roderIpc.resolveApproval({ approvalId: request.approvalId, approved });
        } catch (error) {
          markWaitRequestResolving(set, request.threadId, request.id, false, (error as Error).message);
        }
      },
      resolveUserInput: async (request, answers) => {
        markWaitRequestResolving(set, request.threadId, request.id, true);
        try {
          await roderIpc.resolveUserInput({ requestId: request.requestId, answers });
        } catch (error) {
          markWaitRequestResolving(set, request.threadId, request.id, false, (error as Error).message);
        }
      },
      exitPlan: async (request, approved) => {
        markWaitRequestResolving(set, request.threadId, request.id, true);
        try {
          await roderIpc.exitPlan({ requestId: request.requestId, approved });
        } catch (error) {
          markWaitRequestResolving(set, request.threadId, request.id, false, (error as Error).message);
        }
      },
      mcpAuthRequested: (request) => {
        set((state) => ({
          pendingMcpAuthRequests: [...state.pendingMcpAuthRequests.filter((r) => r.id !== request.id), request],
        }));
      },
      mcpAuthSkip: async (id) => {
        set((state) => ({
          pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) =>
            r.id === id ? { ...r, status: "skipped" as const, resolving: true } : r,
          ),
        }));
        await window.roderDesktop.mcpAuthSkip(id);
        set((state) => ({
          pendingMcpAuthRequests: state.pendingMcpAuthRequests.filter((r) => r.id !== id),
        }));
      },
      mcpAuthApiKeySubmit: async (id, apiKey) => {
        set((state) => ({
          pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) =>
            r.id === id ? { ...r, resolving: true } : r,
          ),
        }));
        try {
          await window.roderDesktop.mcpApiKeySubmit(id, apiKey);
          set((state) => ({
            pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) =>
              r.id === id ? { ...r, status: "complete" as const, resolving: false } : r,
            ),
          }));
          setTimeout(() => {
            set((state) => ({
              pendingMcpAuthRequests: state.pendingMcpAuthRequests.filter((r) => r.id !== id),
            }));
          }, 1500);
        } catch (error) {
          set((state) => ({
            pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) =>
              r.id === id ? { ...r, resolving: false, error: (error as Error).message } : r,
            ),
          }));
        }
      },
      mcpOAuthComplete: (id, status, error) => {
        set((state) => ({
          pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) =>
            r.id === id ? { ...r, status, resolving: false, error } : r,
          ),
        }));
        if (status === "complete") {
          setTimeout(() => {
            set((state) => ({
              pendingMcpAuthRequests: state.pendingMcpAuthRequests.filter((r) => r.id !== id),
            }));
          }, 1500);
        }
      },
      applyAppearance: (appearance) => set({ appearance }),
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
          return {
            ...statusPatch,
            busy: false,
            threads: settleRunningThreads(state.threads),
            threadDetails: Object.fromEntries(
              Object.entries(state.threadDetails).map(([id, thread]) => [id, settleRunningThread(thread)]),
            ),
            error: status.message
              ? `Roder engine ${status.state}: ${status.message}`
              : `Roder engine ${status.state}. Restart it to continue.`,
          };
        });
      },
      applyStderr: (message) => set((state) => ({ stderr: [message, ...state.stderr].slice(0, 8) })),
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
      hydrateSwarmForThread: async (threadId) => {
        if (!threadId) {
          return;
        }
        const methods = get().status.appServerMethods ?? [];
        if (!methods.includes("team/list") || !methods.includes("team/read")) {
          return;
        }
        try {
          const listed = await roderIpc.listTeams();
          const teams = Array.isArray(listed?.data) ? listed.data : [];
          const matched = teams.filter(
            (team) =>
              team.leadThreadId === threadId ||
              team.members.some((member) => member.threadId === threadId || member.parentThreadId === threadId),
          );
          if (matched.length === 0) {
            return;
          }
          set((state) => hydrateSwarmTeams(swarmStoreSliceFromState(state), matched));

          const reads = await Promise.all(
            matched.map(async (team) => {
              try {
                return await roderIpc.readTeam(team.id);
              } catch {
                return null;
              }
            }),
          );

          set((state) => {
            let slice = swarmStoreSliceFromState(state);
            let changed = false;
            for (const readResult of reads) {
              if (!readResult) {
                continue;
              }
              const patch = hydrateSwarmTeamRead(slice, readResult.team ?? null, readResult.messages ?? []);
              if (Object.keys(patch).length > 0) {
                slice = { ...slice, ...patch };
                changed = true;
              }
            }
            return changed ? slice : {};
          });
        } catch {
          // Tolerate absent team methods (-32601) and transient hydration failures.
        }
      },
      sendSwarmMemberMessage: async (teamId, memberId, text) => {
        const trimmed = text.trim();
        if (!teamId || !memberId || !trimmed) {
          return;
        }
        await roderIpc.messageTeamMember({ teamId, memberId, text: trimmed });
        await refreshSwarmTeam(teamId, set);
      },
      interruptSwarmMember: async (teamId, memberId, turnId) => {
        if (!teamId || !memberId) {
          return;
        }
        await roderIpc.interruptTeamMember({
          teamId,
          memberId,
          ...(turnId ? { turnId } : {}),
        });
        await refreshSwarmTeam(teamId, set);
      },
    }),
    {
      name: "roder-desktop-navigation",
      storage: debouncedLocalStorage<PersistedRoderState>(500),
      version: 1,
      migrate: (persistedState) => {
        const state = persistedState as PersistedRoderState & { visibleModelIds?: string[] };
        // Drop the stale allowlist so newly published provider models default to visible.
        const { visibleModelIds: _staleAllowlist, ...rest } = state;
        return {
          ...rest,
          hiddenModelIds: Array.isArray(state.hiddenModelIds) ? state.hiddenModelIds : [],
        };
      },
      partialize: (state) => ({
        threadControlsByThread: state.threadControlsByThread,
        draftComposerPreferences: state.draftComposerPreferences,
        activeThreadId: state.activeThreadId,
        backStack: state.backStack,
        forwardStack: state.forwardStack,
        hiddenModelIds: state.hiddenModelIds,
        utilityModel: state.utilityModel,
        sessionTitles: state.sessionTitles,
        workspaces: state.workspaces,
        selectedWorkspaceId: state.selectedWorkspaceId,
        selectedRootId: state.selectedRootId,
        selectedWorkspaceCwd: state.selectedWorkspaceCwd,
        workspaceRecents: state.workspaceRecents,
        queuedPromptsByThread: state.queuedPromptsByThread,
      }),
    },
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
  if (threadsChanged || threadDetails !== state.threadDetails)
    useRoderStore.setState({ ...(threadsChanged ? { threads } : {}), threadDetails });
});

// A worker's title is its issue's, so a renamed or newly linked issue re-titles it.
useIssuesStore.subscribe((state, previous) => {
  if (state.issues === previous.issues || !useRoderStore.getState().roderThreadTitles) return;
  useRoderStore.setState({ roderThreadTitles: roderThreadTitles(titledRoders, state.issues) });
});

type PersistedRoderState = Pick<
  RoderStore,
  | "threadControlsByThread"
  | "draftComposerPreferences"
  | "activeThreadId"
  | "backStack"
  | "forwardStack"
  | "hiddenModelIds"
  | "utilityModel"
  | "sessionTitles"
  | "workspaces"
  | "selectedWorkspaceId"
  | "selectedRootId"
  | "selectedWorkspaceCwd"
  | "workspaceRecents"
  | "queuedPromptsByThread"
>;

// The persist middleware calls setItem on every store set, including each
// streaming item delta. Defer serialization + the localStorage write to a
// trailing debounce so the hot path never touches storage, and flush on
// pagehide so the latest navigation state survives app shutdown.
function debouncedLocalStorage<S>(delayMs: number): PersistStorage<S> {
  let pending: { name: string; value: StorageValue<S> } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) {
      return;
    }
    const { name, value } = pending;
    pending = null;
    try {
      localStorage.setItem(name, JSON.stringify(value));
    } catch {
      // Storage may be full or unavailable; persisting navigation is best-effort.
    }
  };

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", flush);
  }

  return {
    getItem: (name) => {
      if (pending?.name === name) {
        return pending.value;
      }
      const raw = localStorage.getItem(name);
      if (!raw) {
        return null;
      }
      try {
        return JSON.parse(raw) as StorageValue<S>;
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      pending = { name, value };
      timer ??= setTimeout(flush, delayMs);
    },
    removeItem: (name) => {
      if (pending?.name === name) {
        pending = null;
      }
      localStorage.removeItem(name);
    },
  };
}

type RoderStoreSet = (partial: Partial<RoderStore> | ((state: RoderStore) => Partial<RoderStore>)) => void;

function threadComposerControls(state: RoderStore, threadId: string, thread?: RoderThread) {
  const saved = state.threadControlsByThread[threadId];
  const model = thread?.model || state.defaultModel;
  const provider = thread?.modelProvider || state.defaultModelProvider;
  return {
    selectedModel: saved?.model || model,
    selectedModelProvider: saved?.modelProvider || provider,
    selectedSelectionMode:
      saved?.selectionMode ??
      thread?.selectionMode ??
      (thread ? manualSelection(provider, model, state.defaultReasoning) : state.defaultSelectionMode),
    agentSwarmMode: saved?.agentSwarmMode ?? state.defaultAgentSwarmMode,
    selectedReasoning:
      saved?.reasoning ??
      (thread?.selectionMode?.reasoning
        ? normalizeReasoningEffort(thread.selectionMode.reasoning)
        : state.defaultReasoning),
    selectedPolicyMode: saved?.policyMode ?? state.defaultPolicyMode,
  };
}

function draftComposerControls(state: RoderStore) {
  return {
    agentSwarmMode: state.defaultAgentSwarmMode,
    selectedReasoning: state.draftComposerPreferences.reasoning ?? state.defaultReasoning,
    selectedPolicyMode: state.draftComposerPreferences.policyMode ?? state.defaultPolicyMode,
  };
}

function selectedComposerPreferencePatch(
  state: RoderStore,
  patch: RoderStore["draftComposerPreferences"],
): Partial<RoderStore> {
  return state.activeThreadId
    ? { threadControlsByThread: updateActiveThreadControls(state, patch) }
    : { draftComposerPreferences: { ...state.draftComposerPreferences, ...patch } };
}

function setThreadControls(
  controlsByThread: Record<string, ThreadControlState>,
  threadId: string,
  controls: ThreadControlState,
): Record<string, ThreadControlState> {
  return {
    ...controlsByThread,
    [threadId]: controls,
  };
}

function updateActiveThreadControls(
  state: RoderStore,
  patch: Partial<ThreadControlState>,
): Record<string, ThreadControlState> {
  if (!state.activeThreadId) {
    return state.threadControlsByThread;
  }
  const currentControls = state.threadControlsByThread[state.activeThreadId] ?? {
    model: state.selectedModel,
    modelProvider: state.selectedModelProvider,
    reasoning: state.selectedReasoning,
    agentSwarmMode: state.agentSwarmMode,
    selectionMode: state.selectedSelectionMode,
  };
  return setThreadControls(state.threadControlsByThread, state.activeThreadId, {
    ...currentControls,
    ...patch,
  });
}

function manualSelection(provider: string, model: string, reasoning?: string | null): ModelSelectionMode {
  return {
    type: "manual",
    provider,
    model,
    reasoning: reasoning ?? null,
  };
}

function autoSelection(option: InferenceRoutingOptionDescriptor): ModelSelectionMode {
  return {
    type: "auto",
    optionId: option.id,
    routerId: option.routerId,
    label: option.label,
    baseline: option.baseline,
    profile: option.profile ?? null,
    reasoning: option.reasoning ?? null,
  };
}

function concreteSelection(selectionMode: ModelSelectionMode): { provider: string; model: string } {
  if (selectionMode.type === "auto") {
    return {
      provider: selectionMode.baseline?.provider ?? "",
      model: selectionMode.baseline?.model ?? "",
    };
  }
  return {
    provider: selectionMode.provider,
    model: selectionMode.model,
  };
}

function configuredAutoOptionId(selectionMode: ModelSelectionMode): string | null {
  const optionId = selectionMode.type === "auto" ? selectionMode.optionId : null;
  return typeof optionId === "string" && optionId !== "" ? optionId : null;
}

// `reasoning` is the user's current choice. It wins over the effort stored in selectionMode, which can
// be stale (saving defaults after changing the effort used to send the old one).
function modelSelectChoice(
  selectionMode: ModelSelectionMode,
  reasoning: ReasoningEffort,
  models: RoderModel[],
): ModelSelectChoice {
  const optionId = configuredAutoOptionId(selectionMode);
  if (selectionMode.type === "auto" && optionId) {
    return {
      type: "auto",
      optionId,
    };
  }
  if (selectionMode.type === "auto") {
    const baselineProvider = selectionMode.baseline?.provider ?? "";
    const baselineModel = selectionMode.baseline?.model ?? "";
    return {
      type: "manual",
      provider: baselineProvider,
      model: baselineModel,
      reasoning: reasoningForModel(models, baselineProvider, baselineModel, reasoning) ?? undefined,
    };
  }
  return {
    type: "manual",
    provider: selectionMode.provider,
    model: selectionMode.model,
    reasoning: reasoningForModel(models, selectionMode.provider, selectionMode.model, reasoning) ?? undefined,
  };
}

function applySelectedModelState(
  set: RoderStoreSet,
  selectedModel: string,
  selectedModelProviderValue: string,
  selectedSelectionMode: ModelSelectionMode,
  selectedReasoning?: ReasoningEffort,
): void {
  set((state) => ({
    selectedModel,
    selectedModelProvider: selectedModelProviderValue,
    selectedSelectionMode,
    ...(selectedReasoning === undefined ? {} : { selectedReasoning }),
    threadControlsByThread: updateActiveThreadControls(state, {
      model: selectedModel,
      modelProvider: selectedModelProviderValue,
      selectionMode: selectedSelectionMode,
      ...(selectedReasoning === undefined ? {} : { reasoning: selectedReasoning }),
    }),
  }));
}

async function applyLiveModelSelection(
  set: RoderStoreSet,
  get: () => RoderStore,
  selectionMode: ModelSelectionMode,
): Promise<void> {
  const state = get();
  const threadId = state.activeThreadId;
  const submitted = state.threadControlsByThread[threadId];
  const targetBackend: AgentBackendId =
    state.activeBackend !== "roder"
      ? state.activeBackend
      : selectionMode.type === "manual" && selectionMode.provider === "antigravity"
        ? "antigravity"
        : "roder";
  if (!threadId && targetBackend === "roder") {
    return;
  }
  const activeThread = threadForState(state, threadId);
  const switchingBackend = Boolean(activeThread) && threadBackendFor(activeThread) !== targetBackend;
  const availableModels = targetBackend === "roder" ? state.models : modelsForBackend(state, targetBackend);
  try {
    const result = await roderIpc.selectModel(
      modelSelectChoice(selectionMode, state.selectedReasoning, availableModels),
      switchingBackend || !threadId ? undefined : threadId,
      targetBackend === "roder" ? undefined : targetBackend,
    );
    set((state) => {
      if (!threadId) {
        return !state.activeThreadId && state.selectedSelectionMode === selectionMode
          ? {
              selectedModel: result.model || state.selectedModel,
              selectedModelProvider: result.provider || state.selectedModelProvider,
              selectedSelectionMode: result.selectionMode,
              selectedReasoning: normalizeReasoningEffort(result.reasoning || state.selectedReasoning),
              error: null,
            }
          : {};
      }
      const saved = state.threadControlsByThread[threadId];
      if (!saved || saved.selectionMode !== selectionMode) return {};
      const updated = {
        ...saved,
        model: result.model || saved.model,
        modelProvider: result.provider || saved.modelProvider,
        reasoning:
          saved.reasoning !== submitted?.reasoning
            ? saved.reasoning
            : normalizeReasoningEffort(result.reasoning || saved.reasoning),
        selectionMode: result.selectionMode,
      };
      return {
        threadControlsByThread: setThreadControls(state.threadControlsByThread, threadId, updated),
        ...(state.activeThreadId === threadId
          ? {
              selectedModel: updated.model,
              selectedModelProvider: updated.modelProvider,
              selectedSelectionMode: updated.selectionMode,
              selectedReasoning: updated.reasoning,
              error: null,
            }
          : {}),
      };
    });
  } catch (error) {
    set((state) =>
      state.activeThreadId === threadId &&
      (threadId ? state.threadControlsByThread[threadId]?.selectionMode : state.selectedSelectionMode) === selectionMode
        ? { error: (error as Error).message }
        : {},
    );
  }
}

function removeThreadControls(
  controlsByThread: Record<string, ThreadControlState>,
  threadId: string,
): Record<string, ThreadControlState> {
  const { [threadId]: _removed, ...remaining } = controlsByThread;
  return remaining;
}

async function readThreadGoal(threadId: string): Promise<{ goal: RoderThreadGoal | null | undefined }> {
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

async function syncThreadGoal(threadId: string, set: RoderStoreSet): Promise<void> {
  if (!threadId) {
    return;
  }
  const result = await readThreadGoal(threadId);
  set((state) => ({
    threadGoalsByThread: updateThreadGoal(state.threadGoalsByThread, threadId, result.goal),
  }));
}

function updateThreadGoal(
  goalsByThread: Record<string, RoderThreadGoal>,
  threadId: string,
  goal: RoderThreadGoal | null | undefined,
): Record<string, RoderThreadGoal> {
  if (goal === undefined) {
    return goalsByThread;
  }
  if (goal === null) {
    return removeThreadGoal(goalsByThread, threadId);
  }
  if (goal.threadId !== threadId) {
    return removeThreadGoal(goalsByThread, threadId);
  }
  if (!isVisibleThreadGoal(goal)) {
    return removeThreadGoal(goalsByThread, threadId);
  }
  return {
    ...goalsByThread,
    [threadId]: goal,
  };
}

function removeThreadGoal(
  goalsByThread: Record<string, RoderThreadGoal>,
  threadId: string,
): Record<string, RoderThreadGoal> {
  if (!goalsByThread[threadId]) {
    return goalsByThread;
  }
  const { [threadId]: _removed, ...remaining } = goalsByThread;
  return remaining;
}

function queueKeyForThread(threadId: string): string {
  return threadId || "new-thread";
}

function removeQueuedPrompt(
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

function moveNewThreadQueuedPrompts(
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

function roderThreadGoalParam(value: unknown): RoderThreadGoal | null {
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

async function listWorkspacesForBootstrap(): Promise<{ workspaces: Workspace[] }> {
  try {
    return await roderIpc.listWorkspaces();
  } catch {
    return { workspaces: [] };
  }
}

async function readAgentBackendsForBootstrap(): Promise<AgentBackendsSnapshot> {
  try {
    if (typeof window.roderDesktop?.agentBackendsSnapshot !== "function") {
      return { activeBackend: "roder", backends: initialAgentBackends };
    }
    return await roderIpc.agentBackendsSnapshot();
  } catch {
    return { activeBackend: "roder", backends: initialAgentBackends };
  }
}

async function listProvidersForBootstrap(): Promise<ProvidersListResult> {
  try {
    return await roderIpc.listProviders();
  } catch {
    return {
      active_provider: "",
      active_model: "",
      active_reasoning: "",
      providers: [],
      routingOptions: [],
      selectionMode: null,
    };
  }
}

function modelsFromProviders(providers: ProviderDescriptor[]): RoderModel[] {
  return providers.flatMap((provider) =>
    (provider.models ?? []).map((model) =>
      normalizeModelRecord({
        id: model.id,
        name: model.name || model.id,
        description: model.description ?? undefined,
        modelProvider: provider.id,
        defaultReasoningEffort: model.defaultReasoningEffort,
        reasoningEfforts: model.reasoningEfforts,
        isDefault: model.isDefault,
      }),
    ),
  );
}

function normalizeModelRecords(models: RoderModel[]): RoderModel[] {
  return models.filter((model) => !isRetiredModel(model)).map(normalizeModelRecord);
}

function normalizeModelRecord(model: RoderModel): RoderModel {
  const normalizedModel = {
    ...model,
    name: model.name || model.id,
  };
  return {
    ...normalizedModel,
    displayName: displayModelName(normalizedModel),
  };
}

function applyProviderCatalog(
  state: RoderStore,
  providerResult: { providers?: ProviderDescriptor[]; routingOptions?: InferenceRoutingOptionDescriptor[] },
  listedModels: RoderModel[] = [],
): Partial<RoderStore> {
  const providers = providerResult.providers ?? [];
  const providerModels = modelsFromProviders(providers);
  const normalizedListed = normalizeModelRecords(listedModels);
  const fallbackModels = normalizeModelRecords(state.models);
  const combined = mergeModelCatalogs(providerModels, normalizedListed);
  const models = configuredModelsFor(combined.length > 0 ? combined : fallbackModels, providers).filter(
    (model) => !isRetiredModel(model),
  );
  const hiddenModelIds = compactHiddenModelIds(models, state.hiddenModelIds);
  const visibleModels = visibleModelsFor(models, hiddenModelIds);
  const defaultModelRecord = selectedModelRecordOrDefault(
    visibleModels,
    state.defaultModel,
    state.defaultModelProvider,
  );
  const selectedModelRecord = selectedModelRecordOrDefault(
    visibleModels,
    state.selectedModel,
    state.selectedModelProvider,
  );

  return {
    providers,
    routingOptions: providerResult.routingOptions ?? state.routingOptions,
    models,
    hiddenModelIds,
    defaultModel: defaultModelRecord?.id ?? state.defaultModel,
    defaultModelProvider: defaultModelRecord?.modelProvider ?? state.defaultModelProvider,
    selectedModel: selectedModelRecord?.id ?? defaultModelRecord?.id ?? state.selectedModel,
    selectedModelProvider:
      selectedModelRecord?.modelProvider ?? defaultModelRecord?.modelProvider ?? state.selectedModelProvider,
  };
}

function selectedModelRecordOrDefault(
  models: RoderModel[],
  modelId: string,
  providerId: string,
): RoderModel | undefined {
  return (
    models.find((model) => model.id === modelId && model.modelProvider === providerId) ??
    models.find((model) => model.id === modelId) ??
    models.find((model) => model.isDefault) ??
    models[0]
  );
}

async function startThreadForSelection(set: RoderStoreSet, get: () => RoderStore): Promise<void> {
  await createThreadForPrompt(set, get, undefined, { recordHistory: true, clearBusy: true });
}

async function createThreadForPrompt(
  set: RoderStoreSet,
  get: () => RoderStore,
  initialPrompt?: string,
  options: { recordHistory?: boolean; clearBusy?: boolean; agentBackend?: AgentBackendId } = {},
): Promise<string> {
  const state = get();
  const requestedBackend = options.agentBackend ?? state.activeBackend;
  const cloudMachineId = requestedBackend === "roder" ? useCloudMachinesStore.getState().selectedMachineId : undefined;
  const workspaceSelection = await ensureWorkspaceSelection(state, set);
  const draftWorktree = state.draftWorktree;
  const useWorktree =
    initialPrompt !== undefined &&
    requestedBackend === "roder" &&
    !cloudMachineId &&
    worktreeMatchesFolder(draftWorktree, {
      workspaceId: workspaceSelection.workspace.id,
      rootId: workspaceSelection.root.id,
    });
  const usePromptControls = initialPrompt !== undefined;
  const policyMode = state.activeThreadId ? undefined : state.draftComposerPreferences.policyMode;
  const backendModels = modelsForBackend(state, requestedBackend);
  const externalDefault = requestedBackend !== "roder" ? defaultModelForBackend(state, requestedBackend) : undefined;
  const selectionSource = usePromptControls
    ? {
        selectionMode: state.selectedSelectionMode,
        model: state.selectedModel || externalDefault?.id || state.defaultModel,
        provider: state.selectedModelProvider || externalDefault?.modelProvider || state.defaultModelProvider,
        reasoning: state.selectedReasoning,
      }
    : requestedBackend !== "roder"
      ? {
          selectionMode: manualSelection(
            externalDefault?.modelProvider || requestedBackend,
            externalDefault?.id || state.selectedModel,
            externalDefault?.defaultReasoningEffort || state.selectedReasoning,
          ),
          model: state.selectedModel || externalDefault?.id || "",
          provider: requestedBackend,
          reasoning: state.selectedReasoning || externalDefault?.defaultReasoningEffort || "medium",
        }
      : {
          selectionMode: state.defaultSelectionMode,
          model: state.defaultModel,
          provider: state.defaultModelProvider,
          reasoning: state.defaultReasoning,
        };
  const selectionMode =
    selectionSource.selectionMode ??
    manualSelection(selectionSource.provider, selectionSource.model, selectionSource.reasoning);
  const concrete = concreteSelection(selectionMode);
  const requestedModel = concrete.model || selectionSource.model;
  const requestedProvider = concrete.provider || selectionSource.provider;
  const model =
    requestedBackend === "roder"
      ? effectiveSelectedModel(state.models, state.hiddenModelIds, requestedModel, requestedProvider)
      : (selectedModelRecord(backendModels, requestedModel, requestedProvider) ?? backendModels[0]);
  const selectedModel = model?.id ?? requestedModel;
  const selectedProvider =
    model?.modelProvider ??
    selectedModelProvider(backendModels, selectedModel, requestedProvider) ??
    (requestedBackend === "roder" ? requestedProvider : requestedBackend);
  const resolvedBackend: AgentBackendId =
    requestedBackend !== "roder" ? requestedBackend : selectedProvider === "antigravity" ? "antigravity" : "roder";
  // The engine rejects an effort the model does not advertise, so send only one it accepts.
  const reasoning = resolveReasoningEffort(model, selectionSource.reasoning) ?? undefined;
  const start = (worktreePath?: string) =>
    roderIpc.startThread(selectedModel, threadStartWorkspace(workspaceSelection), selectedProvider, reasoning, {
      cloudMachineId,
      worktreePath,
      ...(resolvedBackend === "roder" ? {} : { agentBackend: resolvedBackend }),
      ...(initialPrompt === undefined ? {} : { initialPrompt }),
      selection:
        resolvedBackend === "roder" && configuredAutoOptionId(selectionMode)
          ? modelSelectChoice(selectionMode, selectionSource.reasoning, state.models)
          : {
              type: "manual",
              provider: selectedProvider,
              model: selectedModel,
              reasoning,
            },
    });
  const result =
    useWorktree && resolvedBackend === "roder"
      ? await startWithDraftWorktree(set, get, draftWorktree, start)
      : await start();
  if (!result.thread) {
    throw new Error("roder app-server did not return a thread");
  }
  const thread = {
    ...normalizeThreadCwd(result.thread, get().status.cwd),
    agentBackend: result.thread.agentBackend ?? resolvedBackend,
  };
  const threadWithPreview = initialPrompt ? threadWithPromptPreview(thread, initialPrompt) : thread;
  const resolvedSelectionMode =
    threadWithPreview.selectionMode ||
    result.selectionMode ||
    manualSelection(
      threadWithPreview.modelProvider || selectedProvider || state.defaultModelProvider,
      threadWithPreview.model || result.model || selectedModel,
      result.reasoning || reasoning,
    );
  set((state) => ({
    draftWorktree: null,
    workspaces: result.desktopWorktreeWorkspace
      ? upsertWorkspace(state.workspaces, result.desktopWorktreeWorkspace)
      : state.workspaces,
    threads: upsertThread(state.threads, threadWithPreview),
    threadDetails: { ...state.threadDetails, [threadWithPreview.id]: threadWithPreview },
    threadGoalsByThread: removeThreadGoal(state.threadGoalsByThread, threadWithPreview.id),
    queuedPromptsByThread: moveNewThreadQueuedPrompts(state.queuedPromptsByThread, threadWithPreview.id),
    activeThreadId: threadWithPreview.id,
    selectedWorkspaceCwd: threadWithPreview.cwd,
    selectedWorkspaceId: threadWithPreview.workspaceId ?? workspaceSelection.workspace.id,
    selectedRootId: threadWithPreview.rootId ?? workspaceSelection.root.id,
    selectedModel: threadWithPreview.model || result.model || selectedModel,
    selectedModelProvider: threadWithPreview.modelProvider || selectedProvider || state.defaultModelProvider,
    selectedSelectionMode: resolvedSelectionMode,
    selectedReasoning: normalizeReasoningEffort(result.reasoning || reasoning),
    selectedPolicyMode: policyMode ?? state.defaultPolicyMode,
    agentSwarmMode: state.agentSwarmMode,
    threadControlsByThread: setThreadControls(state.threadControlsByThread, threadWithPreview.id, {
      model: threadWithPreview.model || result.model || selectedModel,
      modelProvider: threadWithPreview.modelProvider || selectedProvider || state.defaultModelProvider,
      reasoning: normalizeReasoningEffort(result.reasoning || reasoning),
      policyMode,
      agentSwarmMode: state.agentSwarmMode,
      selectionMode: resolvedSelectionMode,
    }),
    workspaceRecents: upsertWorkspaceRecent(state.workspaceRecents, threadWithPreview.cwd),
    backStack:
      options.recordHistory && state.activeThreadId
        ? [...state.backStack, { threadId: state.activeThreadId, at: Date.now() }].slice(-80)
        : state.backStack,
    forwardStack: options.recordHistory ? [] : state.forwardStack,
    busy: options.clearBusy ? false : state.busy,
  }));
  return threadWithPreview.id;
}

async function startWithDraftWorktree<T>(
  set: RoderStoreSet,
  get: () => RoderStore,
  draft: DraftWorktree,
  start: (path: string) => Promise<T>,
): Promise<T> {
  if (get().worktreeSetupStep) throw new Error("A worktree checkout is already being prepared.");
  try {
    let path = draft.path;
    if (!path) {
      set({ worktreeSetupStep: "preparing" });
      const { workspaceId, rootId } = draft;
      const checkout = await window.roderDesktop.createThreadWorktree({ workspaceId, rootId }, (worktreeSetupStep) =>
        set({ worktreeSetupStep }),
      );
      path = checkout.path;
      if (get().draftWorktree === draft) set({ draftWorktree: { ...draft, path } });
    }
    set({ worktreeSetupStep: "starting-thread" });
    return await start(path);
  } finally {
    set({ worktreeSetupStep: null });
  }
}

type WorkspaceSelection = {
  workspace: Workspace;
  root: WorkspaceRoot;
};

async function ensureWorkspaceSelection(state: RoderStore, set: RoderStoreSet): Promise<WorkspaceSelection> {
  const existing = resolveWorkspaceSelection(state.workspaces, {
    workspaceId: state.selectedWorkspaceId,
    rootId: state.selectedRootId,
    path: state.selectedWorkspaceCwd || state.status.cwd || "",
    baseCwd: state.status.cwd,
    preferPath: Boolean(state.selectedWorkspaceCwd),
  });
  if (existing) {
    return existing;
  }

  const cwd = requireAbsoluteCwd(state.selectedWorkspaceCwd || state.status.cwd, state.status.cwd);
  const created = await roderIpc.createWorkspace({ roots: [{ path: cwd }], defaultRootPath: cwd });
  const root = selectedRootForWorkspace(created.workspace);
  if (!root) {
    throw new Error("roder app-server did not return a workspace root");
  }
  set((state) => ({
    workspaces: upsertWorkspace(state.workspaces, created.workspace),
    selectedWorkspaceId: created.workspace.id,
    selectedRootId: root.id,
    selectedWorkspaceCwd: root.path,
  }));
  return { workspace: created.workspace, root };
}

function threadStartWorkspace(selection: WorkspaceSelection): { workspaceId: string; rootId: string; cwd?: string } {
  return {
    workspaceId: selection.workspace.id,
    rootId: selection.root.id,
    cwd: selection.root.path,
  };
}

function resolveWorkspaceSelection(
  workspaces: Workspace[],
  params: {
    workspaceId?: string | null;
    rootId?: string | null;
    path?: string;
    baseCwd?: string;
    preferPath?: boolean;
  },
): WorkspaceSelection | null {
  const path = normalizeCwd(params.path || "", params.baseCwd).replace(/\/+$/, "");
  const rootByPath = path ? workspaceRootByPath(workspaces, path) : null;
  if (params.preferPath && rootByPath) {
    return rootByPath;
  }

  const workspaceById = params.workspaceId ? workspaces.find((workspace) => workspace.id === params.workspaceId) : null;
  const rootFromWorkspace = workspaceById ? rootForWorkspace(workspaceById, params.rootId || undefined) : null;
  if (workspaceById && rootFromWorkspace) {
    return { workspace: workspaceById, root: rootFromWorkspace };
  }

  if (rootByPath) {
    return rootByPath;
  }

  return null;
}

function workspaceRootByPath(workspaces: Workspace[], path: string): WorkspaceSelection | null {
  for (const workspace of workspaces) {
    for (const root of workspace.roots) {
      if (root.path.replace(/\/+$/, "") === path) {
        return { workspace, root };
      }
    }
  }
  return null;
}

function upsertWorkspace(workspaces: Workspace[], workspace: Workspace): Workspace[] {
  return [workspace, ...workspaces.filter((candidate) => candidate.id !== workspace.id)].sort(
    (left, right) => normalizedWorkspaceTimestamp(right.updatedAt) - normalizedWorkspaceTimestamp(left.updatedAt),
  );
}

function selectedRootForWorkspace(workspace: Workspace): WorkspaceRoot | null {
  return rootForWorkspace(workspace, workspace.defaultRootId);
}

function rootForWorkspace(workspace: Workspace, rootId?: string): WorkspaceRoot | null {
  if (rootId) {
    return workspace.roots.find((root) => root.id === rootId) ?? null;
  }
  return workspace.roots[0] ?? null;
}

function patchThreadPreviewFromPrompt(state: RoderStore, threadId: string, prompt: string): Partial<RoderStore> {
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

function threadWithPromptPreview(thread: RoderThread, prompt: string): RoderThread {
  if (!isUntitledThread(thread)) {
    return thread;
  }
  const preview = optimisticThreadPreview(prompt);
  return preview ? { ...thread, name: preview, preview } : thread;
}

function preserveOptimisticThreadTitle(incoming: RoderThread, existing: RoderThread | undefined): RoderThread {
  if (!existing || isUntitledThread(existing) || !isUntitledThread(incoming)) {
    return incoming;
  }
  return {
    ...incoming,
    name: existing.name ?? existing.preview,
    preview: existing.preview,
  };
}

function isUntitledThread(thread: RoderThread): boolean {
  const label = (thread.name ?? thread.preview).trim().toLowerCase();
  return !label || label === "untitled thread" || label === "untitled agent";
}

function optimisticThreadPreview(prompt: string): string {
  const normalized = prompt.replace(/\s+/g, " ").trim();
  if (normalized.length <= 80) {
    return normalized;
  }
  return `${normalized.slice(0, 77).trimEnd()}...`;
}

function normalizedWorkspaceTimestamp(timestamp: number): number {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return 0;
  }
  return timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp;
}

function reduceNotificationBatch(state: RoderStore, notifications: readonly RoderNotification[]): Partial<RoderStore> {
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

function reduceNotification(state: RoderStore, notification: RoderNotification): Partial<RoderStore> {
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
    if (typeof threadId !== "string" || typeof model !== "string" || typeof reasoning !== "string") return waitPatch;
    if (threadBackendFor(threadForState(state, threadId)) !== "pi") return waitPatch;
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
    return {
      ...waitPatch,
      threads: upsertThread(state.threads, { ...thread, turns: undefined }),
      threadDetails: { ...state.threadDetails, [thread.id]: state.threadDetails[thread.id] ?? thread },
      threadGoalsByThread: removeThreadGoal(state.threadGoalsByThread, thread.id),
      activeThreadId: state.activeThreadId || thread.id,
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
    return {
      ...waitPatch,
      threads: upsertThread(state.threads, { ...thread, turns: undefined }),
      threadDetails: { ...state.threadDetails, [thread.id]: thread },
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
      return waitPatch;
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
      return waitPatch;
    }
    return {
      ...waitPatch,
      threadGoalsByThread: updateThreadGoal(state.threadGoalsByThread, threadId, goal),
    };
  }

  if (notification.method === "thread/goal/cleared") {
    const threadId = String(params.threadId ?? "");
    if (!threadId) {
      return waitPatch;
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
    return {
      ...waitPatch,
      activeThreadId: state.activeThreadId || threadId,
      threads: markThreadStatus(state.threads, threadId, status),
      threadDetails: nextThread
        ? { ...state.threadDetails, [threadId]: { ...nextThread, status } }
        : state.threadDetails,
      unreadFinishedThreads: clearThreadUnreadFinished(state.unreadFinishedThreads, threadId),
      busy: threadId === state.activeThreadId ? true : state.busy,
    };
  }

  if (notification.method === "turn/progress") {
    const { threadId, turnId, workingStatus } = params;
    if (typeof threadId !== "string" || typeof turnId !== "string" || typeof workingStatus !== "string") {
      return waitPatch;
    }
    const thread = threadForState(state, threadId);
    if (thread?.agentBackend !== "claude-code" || thread.status.activeTurnId !== turnId) return waitPatch;
    return {
      ...waitPatch,
      threadDetails: {
        ...state.threadDetails,
        [threadId]: {
          ...thread,
          turns: thread.turns?.map((turn) => (turn.id === turnId ? { ...turn, workingStatus } : turn)),
        },
      },
    };
  }

  if (isItemEventNotification(notification.method)) {
    const itemEvent = threadItemEventParam(params);
    if (!itemEvent) {
      return waitPatch;
    }
    const updated = applyThreadItemEvent(threadForState(state, itemEvent.threadId), itemEvent);
    if (!updated) {
      return waitPatch;
    }
    const thread = itemEvent.threadId === state.activeThreadId ? updated : recentThreadItems(updated);
    return {
      ...waitPatch,
      threadDetails: { ...state.threadDetails, [itemEvent.threadId]: thread },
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
      return waitPatch;
    }
    return {
      ...waitPatch,
      hunkRevisionByThread: {
        ...state.hunkRevisionByThread,
        [threadId]: (state.hunkRevisionByThread[threadId] ?? 0) + 1,
      },
    };
  }

  const isSubagentTraceMethod =
    notification.method === "turn/subagentTraceCreated" ||
    notification.method === "turn/subagentTraceDelta" ||
    notification.method === "turn/subagentTraceStatusChanged" ||
    notification.method === "turn/subagentTraceCompleted" ||
    notification.method === "turn/subagentTraceFailed" ||
    notification.method === "team/started" ||
    notification.method === "team/member/started" ||
    notification.method === "team/member/statusChanged" ||
    notification.method === "team/member/messageDelta" ||
    notification.method === "team/member/completed";
  const isSwarmMethod = SWARM_NOTIFICATION_METHODS.has(notification.method);

  if (isSubagentTraceMethod || isSwarmMethod) {
    const fallbackThreadId = state.activeThreadId || null;
    const teamFallbackThreadId = teamNotificationThreadId(params, state.teamLeadThreadByTeamId) ?? fallbackThreadId;
    let subagentPatch: Partial<RoderStore> | null = null;
    if (isSubagentTraceMethod) {
      const threadIdForLifecycle = subagentNotificationThreadId(params) ?? teamFallbackThreadId ?? "";
      const afterMessageId = lastMessageIdForThread(state, threadIdForLifecycle);
      subagentPatch = reduceSubagentTraceNotification(
        {
          subagentTracesByThread: state.subagentTracesByThread,
          subagentLifecycleByThread: state.subagentLifecycleByThread,
          teamLeadThreadByTeamId: state.teamLeadThreadByTeamId,
          teamMemberTitlesByKey: state.teamMemberTitlesByKey,
        },
        notification.method,
        params,
        afterMessageId,
        {
          fallbackThreadId,
          resolveThreadTitle: (threadId) =>
            state.threadDetails[threadId]?.preview ??
            state.threads.find((thread) => thread.id === threadId)?.preview ??
            null,
        },
      );
    }

    const swarmPatch = isSwarmMethod
      ? reduceSwarmNotification(swarmStoreSliceFromState(state), notification.method, params, {
          fallbackThreadId: teamFallbackThreadId,
        })
      : null;

    if (!subagentPatch && !swarmPatch) {
      return waitPatch;
    }
    return { ...waitPatch, ...subagentPatch, ...swarmPatch };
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
        threadDetails: nextThread ? { ...state.threadDetails, [threadId]: nextThread } : state.threadDetails,
      };
    }
    const status: RoderThread["status"] = { type: "idle", activeTurnId: null, activeFlags: [] };
    const viewedThreadId = state.viewingThreadId !== null ? state.viewingThreadId : state.activeThreadId;
    const unreadFinishedThreads =
      threadId && threadId !== viewedThreadId
        ? markThreadUnreadFinished(state.unreadFinishedThreads, threadId)
        : state.unreadFinishedThreads;
    return {
      ...waitPatch,
      threadDetails: nextThread
        ? { ...state.threadDetails, [threadId]: { ...nextThread, status } }
        : state.threadDetails,
      threads: markThreadStatus(state.threads, threadId, status),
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
      return waitPatch;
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
    return {
      ...waitPatch,
      threads: markThreadStatus(state.threads, threadId, status),
      threadDetails: markThreadDetailStatus(state.threadDetails, threadId, status),
      unreadFinishedThreads,
      busy: threadId === state.activeThreadId ? status.type === "running" : state.busy,
    };
  }

  return waitPatch;
}

function markWaitRequestResolving(
  set: (partial: Partial<RoderStore> | ((state: RoderStore) => Partial<RoderStore>)) => void,
  threadId: string,
  requestId: string,
  resolving: boolean,
  error?: string,
): void {
  set((state) => ({
    pendingWaitRequestsByThread: setWaitRequestResolving(
      state.pendingWaitRequestsByThread,
      threadId,
      requestId,
      resolving,
      error,
    ),
  }));
}

function lastMessageIdForThread(state: RoderStore, threadId: string): string | null {
  if (!threadId) {
    return null;
  }
  const messages = messagesFromThread(threadForState(state, threadId));
  return messages.at(-1)?.id ?? null;
}

function subagentNotificationThreadId(params: Record<string, unknown>): string | null {
  const summary = isRecord(params.summary) ? params.summary : null;
  const delta = isRecord(params.delta) ? params.delta : null;
  const parent =
    (summary && isRecord(summary.parent) ? summary.parent : null) ||
    (delta && isRecord(delta.parent) ? delta.parent : null) ||
    (isRecord(params.parent) ? params.parent : null);
  if (!parent) {
    return null;
  }
  const threadId = parent.threadId ?? parent.thread_id;
  return typeof threadId === "string" && threadId ? threadId : null;
}

function teamNotificationThreadId(
  params: Record<string, unknown>,
  teamLeadThreadByTeamId: Record<string, string>,
): string | null {
  const team = isRecord(params.team) ? params.team : null;
  if (team) {
    const leadThreadId = team.leadThreadId ?? team.lead_thread_id;
    if (typeof leadThreadId === "string" && leadThreadId) {
      return leadThreadId;
    }
  }
  const member = isRecord(params.member) ? params.member : null;
  if (member) {
    const parentThreadId = member.parentThreadId ?? member.parent_thread_id;
    if (typeof parentThreadId === "string" && parentThreadId) {
      return parentThreadId;
    }
  }
  const teamId = params.teamId ?? params.team_id;
  if (typeof teamId === "string" && teamId && teamLeadThreadByTeamId[teamId]) {
    return teamLeadThreadByTeamId[teamId];
  }
  return null;
}

const SWARM_NOTIFICATION_METHODS = new Set([
  "team/started",
  "team/member/started",
  "team/member/statusChanged",
  "team/member/messageDelta",
  "team/member/completed",
  "team/cleanupCompleted",
  "agentSwarm/started",
  "agentSwarm/progress",
  "agentSwarm/completed",
]);

function swarmStoreSliceFromState(state: RoderStore): SwarmStoreSlice {
  return {
    swarmTeamsById: state.swarmTeamsById,
    swarmTeamIdsByThread: state.swarmTeamIdsByThread,
    swarmMailboxByTeamId: state.swarmMailboxByTeamId,
    swarmProgressByThread: state.swarmProgressByThread,
  };
}

async function refreshSwarmTeam(teamId: string, set: RoderStoreSet): Promise<void> {
  try {
    const readResult = await roderIpc.readTeam(teamId);
    if (!readResult) {
      return;
    }
    set((state) =>
      hydrateSwarmTeamRead(swarmStoreSliceFromState(state), readResult.team ?? null, readResult.messages ?? []),
    );
  } catch {
    // Non-fatal: the member action already succeeded; live notifications will converge state.
  }
}

async function hydrateSubagentTracesForThread(
  threadId: string,
  turns: RoderTurn[],
  get: () => RoderStore,
  set: (partial: Partial<RoderStore> | ((state: RoderStore) => Partial<RoderStore>)) => void,
): Promise<void> {
  const methods = get().status.appServerMethods ?? [];
  if (methods.length > 0 && !methods.includes("turn/subagentTraces/list")) {
    return;
  }
  const turnIds = turns.map((turn) => turn.id).filter(Boolean);
  if (turnIds.length === 0) {
    return;
  }
  try {
    const pages = [];
    for (let offset = 0; offset < turnIds.length; offset += 4) {
      const batch = await Promise.all(
        turnIds.slice(offset, offset + 4).map(async (turnId) => {
          try {
            return await roderIpc.listSubagentTraces(threadId, turnId);
          } catch {
            // Older binaries or missing turns should not block thread selection.
            return { traces: [] };
          }
        }),
      );
      pages.push(...batch);
    }
    const summaries = pages.flatMap((page) => page.traces ?? []);
    if (summaries.length === 0) {
      return;
    }
    set((state) => {
      if (state.activeThreadId !== threadId && !state.threadDetails[threadId]) {
        return {};
      }
      return {
        subagentTracesByThread: {
          ...state.subagentTracesByThread,
          [threadId]: mergeHydratedSubagentTraces(state.subagentTracesByThread[threadId] ?? [], summaries),
        },
      };
    });
  } catch {
    // Tolerate absent methods (-32601) and transient list failures.
  }
}
