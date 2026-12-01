import type { DraftWorktree, WorktreeSetupStep } from "@/lib/local-worktrees";
import type { CommandInvocation } from "@/lib/roder-commands";
import type { WorkspaceCreateParams } from "@/lib/roder-ipc";
import type { GeneratedSessionTitle, RoderThreadTitles } from "@/lib/roder-thread-titles";
import type { UnreadFinishedThreads } from "@/lib/sidebar-thread-indicators";
import type { SubagentLifecycleByThread, SubagentTracesByThread } from "@/lib/subagent-traces";
import type { ThreadHistoryState } from "@/lib/thread-history-state";
import type {
  AgentBackendId,
  AgentBackendStatus,
  AgentBackendsSnapshot,
  ApprovalWaitRequest,
  BackendSetupState,
  DesktopAttachment,
  ExternalAgentBackendId,
  InferenceRoutingOptionDescriptor,
  McpAuthWaitRequest,
  ModelSelectionMode,
  NavigationEntry,
  PendingWaitRequestsByThread,
  PlanExitWaitRequest,
  PolicyMode,
  ProviderDescriptor,
  QueuedPrompt,
  ReasoningEffort,
  RoderModel,
  RoderNotification,
  RoderStatus,
  RoderThread,
  RoderThreadGoal,
  SystemAppearance,
  UserInputWaitRequest,
  Workspace,
  WorkspaceFolder,
  WorkspaceRoot,
} from "@/types/roder";
import type { SwarmStoreSlice } from "@/types/swarm";

export type ThreadControlState = {
  model: string;
  modelProvider: string;
  reasoning: ReasoningEffort;
  policyMode?: PolicyMode;
  agentSwarmMode: boolean;
  /** Fast mode, sent to Roder as the thread's `priority` service tier. */
  fastMode?: boolean;
  selectionMode: ModelSelectionMode;
};

export type WorkspaceSelection = {
  workspace: Workspace;
  root: WorkspaceRoot;
};

export type RoderStore = SwarmStoreSlice & {
  status: RoderStatus;
  stderr: string[];
  threads: RoderThread[];
  threadDetails: Record<string, RoderThread>;
  /** Explicit LRU recency order (oldest -> newest) for `threadDetails`. */
  threadDetailsOrder: string[];
  threadHistoryByThread: Record<string, ThreadHistoryState>;
  nextThreadCursor: string | null;
  loadingMoreThreads: boolean;
  threadGoalsByThread: Record<string, RoderThreadGoal>;
  threadControlsByThread: Record<string, ThreadControlState>;
  draftComposerPreferences: Partial<Pick<ThreadControlState, "reasoning" | "policyMode" | "fastMode">>;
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
  fastMode: boolean;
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
  setFastMode: (enabled: boolean) => Promise<void>;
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

export type PersistedRoderState = Pick<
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

export type RoderStoreSet = (partial: Partial<RoderStore> | ((state: RoderStore) => Partial<RoderStore>)) => void;
export type RoderStoreGet = () => RoderStore;

export const initialStatus: RoderStatus = {
  state: "starting",
  binary: "unresolved",
};

export const initialBackendSetup: BackendSetupState = {
  backend: null,
  phase: "idle",
  message: "",
  authUrl: null,
  error: null,
};

export const initialAgentBackends: Record<AgentBackendId, AgentBackendStatus> = {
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

export const initialManualSelection: ModelSelectionMode = {
  type: "manual",
  provider: "",
  model: "",
  reasoning: "medium",
};
