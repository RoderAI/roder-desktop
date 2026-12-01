import type { ProjectPickerSearchRequest } from "@/types/project-picker";
import type {
  BlaxelCliStatus,
  BlaxelSandboxSummary,
  BlaxelWorkspaceInfo,
  BoatCredentialStatus,
  BoatOAuthState,
  BoatSandboxSize,
  BoatSandboxSummary,
  CloudMachine,
  CloudMachineInput,
  CloudMachineProfileDetail,
  CloudMachineTestResult,
  CloudProviderCredentialStatus,
  CloudRunnerProvider,
  LocalSshEnvironment,
  LocalTailscaleStatus,
  RemoteRunnerStatusSnapshot,
  TailscaleCredentialStatus,
} from "@/lib/cloud-machines";
import type { IndexedTranscriptHistory, IndexedTranscriptPage, HistoryRange } from "@/lib/sparse-transcript-history";
import { attachmentImageType } from "@/lib/attachment-preparation";
import type {
  AgentBackendId,
  AgentBackendsSnapshot,
  BackendSetupState,
  CommandsListResult,
  CommandsRunResult,
  DesktopAttachment,
  DesignDocumentResult,
  DesignEditorStateResult,
  DesignExportNodesResult,
  DesignGuidelinesResult,
  DesignPatchOperation,
  DesignPatchResult,
  DesignScreenshotResult,
  DesignSpawnAgentsResult,
  DesignSnapshotLayoutResult,
  DesignVariablesResult,
  ExternalAgentBackendId,
  FileSystemReadDirectoryResult,
  FileSystemReadFileResult,
  AgentsListResult,
  HunkListResult,
  HunkRollbackResult,
  InferenceRoutingStatusResult,
  SubagentTraceReadResult,
  SubagentTracesListResult,
  HunkReadResult,
  PolicyMode,
  ProviderDescriptor,
  ProviderModelDescriptor,
  ProcessesListResult,
  ProcessesStopAllResult,
  ProcessesStopResult,
  ModelSelectChoice,
  ModelSelectResult,
  ProvidersListResult,
  RoderModel,
  RoderStatus,
  RoderThread,
  RoderThreadGoal,
  SkillExposure,
  SkillsListResult,
  SkillsUpdateResult,
  SystemAppearance,
  TasksGetResult,
  TasksListResult,
  ThreadCompactResult,
  ThreadForkOptions,
  ThreadForkResult,
  ThreadGoalClearResult,
  ThreadGoalSetParams,
  ThreadGoalSetResult,
  TurnInputItem,
  VcsChangeArea,
  VcsChangesListResult,
  VcsChangesReadResult,
  VcsOperationResult,
  VcsSnapshot,
  WorkflowsListResult,
  ModelSelectionMode,
  SpeechProviderDescriptor,
  SpeechTranscribeResult,
  Workspace,
  WorkspaceChangesListResult,
  WorkspaceFilesChildrenResult,
  WorkspaceFilesQueryResult,
  WorkspaceFilesReadResult,
  WorkspaceFilesRebuildResult,
  WorkspaceFilesStatusResult,
  WorkspaceRoot,
} from "@/types/roder";
import type { ModelTokenUsage } from "@/lib/thread-cost";
import type {
  TeamListResult,
  TeamMemberFocusResult,
  TeamMemberInterruptResult,
  TeamMemberMessageResult,
  TeamReadResult,
} from "@/types/swarm";

export type ThreadListResult = {
  data: RoderThread[];
  nextCursor: string | null;
  backwardsCursor: string | null;
};

export type ThreadReadResult = {
  thread: RoderThread | null;
};

export type ThreadHistoryReadResult = ThreadReadResult & {
  before: string | null;
  hasMore: boolean;
};

export type ThreadStartOptions = {
  initialPrompt?: string;
  selection?: ModelSelectChoice;
  cloudMachineId?: string;
  worktreePath?: string;
  agentBackend?: AgentBackendId;
  serviceTier?: string;
};

export type ThreadStartWorkspace = {
  workspaceId: string;
  rootId?: string;
  cwd?: string;
};

export type SkillsListOptions = {
  workspaceId?: string;
  rootId?: string;
  cwd?: string;
};

export type ThreadStartResult = {
  thread: RoderThread;
  model: string;
  modelProvider: string;
  reasoning: string;
  selectionMode?: RoderThread["selectionMode"];
  workspaceId: string;
  rootId: string;
  cwd: string;
  desktopWorktreeWorkspace?: Workspace;
};

export type WorkspaceListResult = {
  workspaces: Workspace[];
};

export type WorkspaceCreateParams = {
  name?: string;
  roots: Array<{ path: string; name?: string }>;
  defaultRootPath?: string;
};

export type WorkspaceCreateResult = {
  workspace: Workspace;
};

export type WorkspaceUpdateParams = {
  workspaceId: string;
  name?: string;
  roots?: Array<{ path: string; name?: string }>;
  defaultRootId?: string;
};

export type WorkspaceUpdateResult = {
  workspace: Workspace;
};

export type WorkspaceForgetResult = {
  forgotten: boolean;
};

type WireModelSelectionMode =
  | {
      type: "manual";
      provider: string;
      model: string;
      reasoning?: string | null;
    }
  | {
      type: "auto";
      option_id?: string | null;
      router_id?: string | null;
      label?: string | null;
      baseline?: { provider?: string | null; model?: string | null } | null;
      profile?: string | null;
      reasoning?: string | null;
    };

type WireModelSelectChoice =
  | {
      type: "manual";
      provider: string;
      model: string;
      reasoning?: string;
    }
  | {
      type: "auto";
      option_id: string;
    };

type WireModelSelectResult = Omit<ModelSelectResult, "selectionMode"> & {
  selectionMode: WireModelSelectionMode;
};

// providers/list is snake_case per model and per provider; model/list is camelCase. Only the
// providers/list shape is adapted here (`supported_reasoning` is a list of {effort, description}).
type WireProviderModelDescriptor = Omit<ProviderModelDescriptor, "defaultReasoningEffort" | "reasoningEfforts"> & {
  default_reasoning?: string | null;
  supported_reasoning?: Array<{ effort: string; description?: string | null }> | null;
  context_window?: number | null;
};

type WireProviderDescriptor = Omit<
  ProviderDescriptor,
  "authType" | "authLabel" | "authDetail" | "sortOrder" | "models"
> & {
  auth_type?: string;
  auth_label?: string | null;
  auth_detail?: string | null;
  sort_order?: number;
  models?: WireProviderModelDescriptor[];
};

type WireProvidersListResult = Omit<ProvidersListResult, "providers" | "selectionMode"> & {
  providers: WireProviderDescriptor[];
  selectionMode?: WireModelSelectionMode | null;
};

type WireThread = Omit<RoderThread, "selectionMode"> & {
  selectionMode?: WireModelSelectionMode | null;
};

type WireThreadStartResult = Omit<ThreadStartResult, "selectionMode" | "thread"> & {
  selectionMode?: WireModelSelectionMode | null;
  thread: WireThread;
};

function modelSelectChoiceToWire(selection: ModelSelectChoice): WireModelSelectChoice {
  if (selection.type === "auto") {
    return {
      type: "auto",
      option_id: selection.optionId,
    };
  }
  return selection;
}

function modelSelectionModeFromWire(selectionMode: WireModelSelectionMode): ModelSelectionMode {
  if (selectionMode.type === "auto") {
    if (!selectionMode.option_id) {
      return {
        type: "manual",
        provider: selectionMode.baseline?.provider ?? "",
        model: selectionMode.baseline?.model ?? "",
        reasoning: selectionMode.reasoning ?? null,
      };
    }
    const mode: ModelSelectionMode = {
      type: "auto",
      optionId: selectionMode.option_id,
      routerId: selectionMode.router_id ?? "",
      label: selectionMode.label ?? "Auto",
      baseline: {
        provider: selectionMode.baseline?.provider ?? "",
        model: selectionMode.baseline?.model ?? "",
      },
    };
    if ("profile" in selectionMode) {
      mode.profile = selectionMode.profile ?? null;
    }
    if ("reasoning" in selectionMode) {
      mode.reasoning = selectionMode.reasoning ?? null;
    }
    return mode;
  }
  return selectionMode;
}

function providerDescriptorFromWire(provider: WireProviderDescriptor): ProviderDescriptor {
  const { auth_type, auth_label, auth_detail, sort_order, models, ...domainProvider } = provider;
  return {
    ...domainProvider,
    authType: auth_type === "o_auth" ? "oauth" : auth_type,
    authLabel: auth_label,
    authDetail: auth_detail,
    sortOrder: sort_order,
    models: models?.map(providerModelDescriptorFromWire),
  };
}

function providerModelDescriptorFromWire(model: WireProviderModelDescriptor): ProviderModelDescriptor {
  const { default_reasoning, supported_reasoning, context_window, ...domainModel } = model;
  return {
    ...domainModel,
    defaultReasoningEffort: default_reasoning || undefined,
    reasoningEfforts: supported_reasoning?.map((option) => option.effort) ?? [],
    contextWindow: context_window ?? null,
  };
}

function modelSelectResultFromWire(result: WireModelSelectResult): ModelSelectResult {
  return {
    ...result,
    selectionMode: modelSelectionModeFromWire(result.selectionMode),
  };
}

function providersListResultFromWire(result: WireProvidersListResult): ProvidersListResult {
  return {
    ...result,
    providers: result.providers.map(providerDescriptorFromWire),
    selectionMode: result.selectionMode ? modelSelectionModeFromWire(result.selectionMode) : result.selectionMode,
  };
}

function threadStartResultFromWire(result: WireThreadStartResult): ThreadStartResult {
  const { selectionMode, thread, ...rest } = result;
  const { selectionMode: threadSelectionMode, ...threadRest } = thread;
  return {
    ...rest,
    selectionMode: selectionMode ? modelSelectionModeFromWire(selectionMode) : selectionMode,
    thread: {
      ...threadRest,
      selectionMode: threadSelectionMode ? modelSelectionModeFromWire(threadSelectionMode) : threadSelectionMode,
    },
  };
}

export type WorkspaceFilesStatusParams = {
  workspaceId: string;
  rootId?: string;
};

export type WorkspaceFilesChildrenParams = {
  workspaceId: string;
  rootId?: string;
  path?: string;
};

export type WorkspaceFilesQueryParams = {
  workspaceId: string;
  rootId?: string;
  query: string;
  limit?: number;
};

export type WorkspaceFilesReadParams = {
  workspaceId: string;
  rootId: string;
  path: string;
  offset?: number;
  limit?: number;
};

export type ProviderSelectResult = {
  provider: string;
  model: string;
  reasoning: string;
};

export type ProviderConfigureResult = {
  provider: string;
  authenticated: boolean;
};

export type ThreadArchiveResult = {
  threadId: string;
  archived: boolean;
};

export type ThreadGoalGetResult = {
  goal: RoderThreadGoal | null;
};

export type ToolCallResult = {
  text: string;
  data: unknown;
  is_error: boolean;
};

export type ModelListResult = {
  models: RoderModel[];
};

export type HostedWebSearchMode = "disabled" | "cached" | "live";

export type WebSearchProviderStatus = {
  id: string;
  enabled: boolean;
  configured: boolean;
  active: boolean;
};

export type WebSearchSettings = {
  mode: HostedWebSearchMode;
  external_enabled?: boolean;
  external_provider?: string | null;
  providers?: WebSearchProviderStatus[];
};

export type SearchIndexSettings = {
  enabled: boolean;
};

export type ShellSettings = {
  shell: string;
  options: string[];
};

export type SettingsGetResult = {
  model_context_window?: number | null;
  web_search?: WebSearchSettings;
  search_index?: SearchIndexSettings;
  shell?: ShellSettings;
  default_backend?: string;
  default_provider: string;
  default_model: string;
  default_reasoning: string;
  default_mode: PolicyMode;
  agent_swarm_mode?: boolean;
  agentSwarmMode?: boolean;
  ultra_mode?: boolean;
  file_backed_dynamic_context?: boolean;
};

export type SettingsSetWebSearchResult = {
  web_search: WebSearchSettings;
};

export type SettingsSetSearchIndexResult = {
  search_index: SearchIndexSettings;
};

export type SettingsSetShellResult = {
  shell: ShellSettings;
};

export type SettingsSetFileBackedDynamicContextResult = {
  enabled: boolean;
};

export type SettingsSetModelContextWindowResult = {
  model_context_window: number | null;
  config_path: string;
};

export type SearchIndexStatusState = "disabled" | "missing" | "building" | "ready" | "stale" | "failed" | "cleared";

export type SearchIndexStatus = {
  state: SearchIndexStatusState;
  enabled: boolean;
  workspace: string;
  storeDir: string;
  indexVersion?: string | null;
  documentCount?: number | null;
  indexBytes?: number | null;
  buildTimeMs?: number | null;
  stale: boolean;
  message?: string | null;
};

export type SearchIndexStatusResult = {
  status: SearchIndexStatus;
};

export type ChromePermissionMode = "observe" | "assist" | "control";

export type ReviewTarget =
  | { kind: "uncommittedChanges" }
  | { kind: "baseBranch"; branch: string }
  | { kind: "commit"; sha: string; title?: string }
  | { kind: "custom"; instructions: string };

export type ReviewDelivery = "inline" | "detached";

export type ReviewPriority = "p0" | "p1" | "p2" | "p3";

export type ReviewFinding = {
  title: string;
  body: string;
  confidenceScore?: number | null;
  priority: ReviewPriority;
  codeLocation: {
    absoluteFilePath: string;
    lineRange: {
      start: number;
      end: number;
    };
  };
};

export type ReviewOutput = {
  findings: ReviewFinding[];
  overallCorrectness?: string | null;
  overallExplanation?: string | null;
  overallConfidenceScore?: number | null;
};

export type ReviewDestination = {
  publisherId?: string;
  target?: string;
  options?: Record<string, unknown>;
};

export type ReviewPublishSkip = {
  findingIndex: number;
  reason: string;
};

export type ReviewPublishResult = {
  publisherId: string;
  url?: string | null;
  publishedFindings: number;
  skipped?: ReviewPublishSkip[];
  payloadPreview?: unknown;
};

export type ReviewPublisherCapabilities = {
  inlineComments: boolean;
  summaryBody: boolean;
  autodetectDestination: boolean;
  dryRun: boolean;
};

export type ReviewPublisherDescriptor = {
  id: string;
  displayName: string;
  capabilities: ReviewPublisherCapabilities;
};

export type ReviewPublishersListResult = {
  publishers: ReviewPublisherDescriptor[];
};

export type ReviewStartParams = {
  threadId: string;
  target?: ReviewTarget;
  delivery?: ReviewDelivery;
  publish?: ReviewDestination;
};

export type ReviewStartResult = {
  turnId: string;
  reviewId: string;
  reviewThreadId: string;
  output?: ReviewOutput | null;
  published?: ReviewPublishResult | null;
};

export type ReviewPublishParams = {
  reviewId: string;
  publisherId?: string;
  findingIndexes?: number[];
  destination?: ReviewDestination;
  dryRun?: boolean;
};

export type VcsLineKind = "branch" | "bookmark" | "working_copy" | "revision" | "provider_native" | (string & {});

export type VcsLineOfWork = {
  id: string;
  name: string;
  kind: VcsLineKind;
};

export type VcsCapabilityState = "supported" | "unsupported" | "partial" | "provider_native";

export type VcsOperation =
  | "status"
  | "file_list"
  | "changes_list"
  | "changes_read"
  | "selection"
  | "snapshot_create"
  | "restore"
  | "line_list"
  | "line_switch"
  | "sync_fetch"
  | "sync_pull"
  | "sync_push";

export type VcsOperationCapability = {
  operation: VcsOperation;
  state: VcsCapabilityState;
  reason?: string | null;
  providerNamespace?: string | null;
};

export type VcsStatus = {
  provider: {
    id: string;
    displayName: string;
  };
  workspace: {
    root: string;
    id?: string | null;
  };
  activeLine?: VcsLineOfWork | null;
  base?: {
    refName?: string | null;
    sha?: string | null;
  } | null;
  capabilities?: {
    operations?: VcsOperationCapability[];
  };
  changedFileCount: number;
};

export type VcsSyncOperation = "fetch" | "pull" | "push";

export type ThreadStateResult = {
  mode: PolicyMode;
  pendingPlanExit: {
    threadId: string;
    turnId: string;
    requestId: string;
    targetMode: PolicyMode;
    planSummary: string | null;
    requestedAt: string;
    expiresAt: string | null;
  } | null;
};

export type ThreadSetModeResult = {
  mode: PolicyMode;
};

export type ThreadSetAgentSwarmModeResult = {
  enabled: boolean;
  threadId?: string | null;
  thread_id?: string | null;
};

export type SettingsSetDefaultModeResult = {
  default_mode: PolicyMode;
};

export type TurnStartResult = {
  turnId: string;
};

export type TurnStartOptions = {
  modelProvider?: string;
  model?: string;
  reasoning?: string;
  policyMode?: PolicyMode;
};

export type TurnSteerResult = {
  turnId: string;
};

export type TurnInterruptResult = {
  turnId: string | null;
};

export type CommandRunParams = {
  threadId: string;
  name: string;
  arguments: string;
  workspace?: string;
};

export type HunkListOptions = {
  turnId?: string;
  reviewId?: string;
};

export type HunkReadOptions = {
  offset?: number;
  limit?: number;
};

export type WorkspaceChangesListOptions = {
  turnId?: string;
};

export type VcsChangesListOptions = {
  limit?: number;
};

export type VcsChangesReadOptions = {
  offset?: number;
  limit?: number;
  area?: VcsChangeArea;
  ignoreWhitespace?: boolean;
};

export const roderIpc = {
  threadTokenUsage: (threadId: string) =>
    window.roderDesktop.request("stats/tokens", {
      filter: { threadId, limit: 1000 },
      group: "model",
    }) as Promise<{ rows: ModelTokenUsage[] }>,
  start: () => window.roderDesktop.start(),
  restart: () => window.roderDesktop.restart(),
  startProviderOAuth: (method: string) => window.roderDesktop.request(method, {}),
  status: () => window.roderDesktop.status(),
  appearance: () => window.roderDesktop.appearance(),
  openWorkspaceFolder: (defaultPath?: string) => window.roderDesktop.openWorkspaceFolder(defaultPath),
  openWorkspaceFolders: (defaultPath?: string) => window.roderDesktop.openWorkspaceFolders(defaultPath),
  projectPickerList: (path: string) => window.roderDesktop.projectPickerList(path),
  projectPickerSearch: (request: ProjectPickerSearchRequest) => window.roderDesktop.projectPickerSearch(request),
  projectPickerCancelSearch: () => window.roderDesktop.projectPickerCancelSearch(),
  listWorkspaces: () => window.roderDesktop.request("workspace/list", {}) as Promise<WorkspaceListResult>,
  createWorkspace: (params: WorkspaceCreateParams) =>
    window.roderDesktop.request("workspace/create", params) as Promise<WorkspaceCreateResult>,
  updateWorkspace: (params: WorkspaceUpdateParams) =>
    window.roderDesktop.request("workspace/update", params) as Promise<WorkspaceUpdateResult>,
  forgetWorkspace: (workspaceId: string) =>
    window.roderDesktop.request("workspace/forget", { workspaceId }) as Promise<WorkspaceForgetResult>,
  readDirectory: (path: string) =>
    window.roderDesktop.request("fs/readDirectory", { path }) as Promise<FileSystemReadDirectoryResult>,
  readFile: (path: string) => window.roderDesktop.request("fs/readFile", { path }) as Promise<FileSystemReadFileResult>,

  workspaceFilesStatus: (params: WorkspaceFilesStatusParams) =>
    window.roderDesktop.request("workspace/files/status", {
      workspaceId: params.workspaceId,
      rootId: params.rootId || undefined,
    }) as Promise<WorkspaceFilesStatusResult>,
  rebuildWorkspaceFiles: (params: WorkspaceFilesStatusParams) =>
    window.roderDesktop.request("workspace/files/rebuild", {
      workspaceId: params.workspaceId,
      rootId: params.rootId || undefined,
    }) as Promise<WorkspaceFilesRebuildResult>,
  listWorkspaceFileChildren: (params: WorkspaceFilesChildrenParams) =>
    window.roderDesktop.request("workspace/files/children", {
      workspaceId: params.workspaceId,
      rootId: params.rootId || undefined,
      path: params.path || undefined,
    }) as Promise<WorkspaceFilesChildrenResult>,
  queryWorkspaceFiles: (params: WorkspaceFilesQueryParams) =>
    window.roderDesktop.request("workspace/files/query", {
      workspaceId: params.workspaceId,
      rootId: params.rootId || undefined,
      query: params.query,
      limit: params.limit,
    }) as Promise<WorkspaceFilesQueryResult>,
  readWorkspaceFile: (params: WorkspaceFilesReadParams) =>
    window.roderDesktop.request("workspace/files/read", {
      workspaceId: params.workspaceId,
      rootId: params.rootId,
      path: params.path,
      offset: params.offset,
      limit: params.limit,
    }) as Promise<WorkspaceFilesReadResult>,
  readDesign: (workspaceId: string, rootId?: string) =>
    window.roderDesktop.request("design/read", {
      workspaceId,
      rootId: rootId || undefined,
    }) as Promise<DesignDocumentResult>,
  patchDesign: (workspaceId: string, rootId: string | undefined, operations: DesignPatchOperation[]) =>
    window.roderDesktop.request("design/patch", {
      workspaceId,
      rootId: rootId || undefined,
      operations,
    }) as Promise<DesignPatchResult>,
  designVariables: (workspaceId: string, rootId?: string) =>
    window.roderDesktop.request("design/get_variables", {
      workspaceId,
      rootId: rootId || undefined,
    }) as Promise<DesignVariablesResult>,
  designSetVariables: (
    workspaceId: string,
    rootId: string | undefined,
    variables: Record<string, unknown>,
    replace = false,
  ) =>
    window.roderDesktop.request("design/set_variables", {
      workspaceId,
      rootId: rootId || undefined,
      variables,
      replace,
    }) as Promise<DesignPatchResult>,
  designSetSelection: (workspaceId: string, rootId: string | undefined, selectedNodeIds: string[]) =>
    window.roderDesktop.request("design/set_selection", {
      workspaceId,
      rootId: rootId || undefined,
      selectedNodeIds,
    }) as Promise<DesignEditorStateResult>,
  designSnapshotLayout: (workspaceId: string, rootId?: string) =>
    window.roderDesktop.request("design/snapshot_layout", {
      workspaceId,
      rootId: rootId || undefined,
    }) as Promise<DesignSnapshotLayoutResult>,
  designGuidelines: (workspaceId: string, rootId?: string) =>
    window.roderDesktop.request("design/get_guidelines", {
      workspaceId,
      rootId: rootId || undefined,
    }) as Promise<DesignGuidelinesResult>,
  designExportNodes: (workspaceId: string, rootId: string | undefined, nodeIds: string[], outputDir?: string) =>
    window.roderDesktop.request("design/export_nodes", {
      workspaceId,
      rootId: rootId || undefined,
      nodeIds,
      outputDir: outputDir || undefined,
      format: "svg",
    }) as Promise<DesignExportNodesResult>,
  designGetScreenshot: (workspaceId: string, rootId: string | undefined, nodeId?: string) =>
    window.roderDesktop.request("design/get_screenshot", {
      workspaceId,
      rootId: rootId || undefined,
      nodeId: nodeId || undefined,
      format: "svg",
    }) as Promise<DesignScreenshotResult>,
  designSpawnAgents: (
    workspaceId: string,
    rootId: string | undefined,
    scopeNodeIds: string[],
    options: { prompt?: string; allowPatch: boolean; allowExport: boolean; requireReview: boolean },
  ) =>
    window.roderDesktop.request("design/spawn_agents", {
      workspaceId,
      rootId: rootId || undefined,
      scopeNodeIds,
      prompt: options.prompt || undefined,
      allowPatch: options.allowPatch,
      allowExport: options.allowExport,
      requireReview: options.requireReview,
    }) as Promise<DesignSpawnAgentsResult>,

  listThreads: (limit = 50, cursor?: string | null) =>
    window.roderDesktop.request("thread/list", { limit, cursor: cursor || undefined }) as Promise<ThreadListResult>,
  readThread: (threadId: string, includeTurns = true) =>
    window.roderDesktop.request("thread/read", { threadId, includeTurns }) as Promise<ThreadReadResult>,
  readThreadHistory: (threadId: string, options: { before?: string; limit?: number; maxBytes?: number } = {}) =>
    window.roderDesktop.request("thread/history/read", {
      threadId,
      ...options,
    }) as Promise<ThreadHistoryReadResult>,
  readThreadHistoryIndex: (threadId: string, before: string | null) =>
    window.roderDesktop.request("desktop/thread/history/index", { threadId, before }) as Promise<
      IndexedTranscriptHistory | { supported: false; reason: string }
    >,
  readThreadHistoryRange: (
    params: HistoryRange & Pick<IndexedTranscriptHistory, "threadId" | "before" | "olderCount">,
  ) => window.roderDesktop.request("desktop/thread/history/range", params) as Promise<IndexedTranscriptPage>,
  threadGoal: (threadId: string) =>
    window.roderDesktop.request("thread/goal/get", { threadId }) as Promise<ThreadGoalGetResult>,
  setThreadGoal: (threadId: string, params: ThreadGoalSetParams) =>
    window.roderDesktop.request("thread/goal/set", {
      threadId,
      ...(params.objective !== undefined ? { objective: params.objective } : {}),
      ...(params.status !== undefined ? { status: params.status } : {}),
      ...(params.tokenBudget !== undefined ? { tokenBudget: params.tokenBudget } : {}),
    }) as Promise<ThreadGoalSetResult>,
  clearThreadGoal: (threadId: string) =>
    window.roderDesktop.request("thread/goal/clear", { threadId }) as Promise<ThreadGoalClearResult>,
  compactThread: (threadId: string, turnId = "", preserveHint?: string) =>
    window.roderDesktop.request("thread/compact", {
      threadId,
      turnId,
      ...(preserveHint ? { preserveHint } : {}),
    }) as Promise<ThreadCompactResult>,
  forkThread: (threadId: string, options: ThreadForkOptions = {}) =>
    window.roderDesktop.request("thread/fork", {
      threadId,
      name: options.name?.trim() || `fork-${Date.now().toString(36).slice(-4)}`,
      ...(options.fromTurnId ? { fromTurnId: options.fromTurnId } : {}),
      ...(options.provider ? { provider: options.provider } : {}),
      ...(options.providerConfig ? { providerConfig: options.providerConfig } : {}),
    }) as Promise<ThreadForkResult>,
  createGoal: (threadId: string, objective: string) =>
    window.roderDesktop.request("tools/call", {
      thread_id: threadId,
      tool_name: "create_goal",
      arguments: { objective },
    }) as Promise<ToolCallResult>,
  archiveThread: (threadId: string) =>
    window.roderDesktop.request("thread/archive", { threadId }) as Promise<ThreadArchiveResult>,
  startThread: (
    model: string,
    workspace: ThreadStartWorkspace,
    modelProvider?: string,
    reasoning?: string,
    options: ThreadStartOptions = {},
  ) =>
    window.roderDesktop
      .request("thread/start", {
        workspaceId: workspace.workspaceId,
        rootId: workspace.rootId || undefined,
        model,
        cwd: workspace.cwd || undefined,
        modelProvider,
        reasoning,
        selection: options.selection ? modelSelectChoiceToWire(options.selection) : undefined,
        ephemeral: false,
        initialPrompt: options.initialPrompt || undefined,
        ...(options.cloudMachineId === undefined ? {} : { desktopCloudMachineId: options.cloudMachineId }),
        ...(options.worktreePath === undefined ? {} : { desktopWorktreePath: options.worktreePath }),
        ...(options.agentBackend === undefined ? {} : { agentBackend: options.agentBackend }),
        ...(options.serviceTier === undefined ? {} : { serviceTier: options.serviceTier }),
      })
      .then((result) => threadStartResultFromWire(result as WireThreadStartResult)) as Promise<ThreadStartResult>,
  selectProviderDefaults: (provider: string, model?: string, reasoning?: string) =>
    window.roderDesktop.request("providers/select", { provider, model, reasoning }) as Promise<ProviderSelectResult>,
  listRunners: () => window.roderDesktop.request("runners/list", {}) as Promise<{ providers: CloudRunnerProvider[] }>,
  pauseThreadRunner: (threadId: string) =>
    window.roderDesktop.request("runners/pause", { threadId }) as Promise<Record<string, unknown>>,
  resumeThreadRunner: (threadId: string) =>
    window.roderDesktop.request("runners/resume", { threadId }) as Promise<Record<string, unknown>>,
  detachThreadRunner: (threadId: string) =>
    window.roderDesktop.request("runners/detach", { threadId }) as Promise<Record<string, unknown>>,
  rejoinThreadRunner: (threadId: string, sandbox?: string) =>
    window.roderDesktop.request("runners/rejoin", { threadId, ...(sandbox ? { sandbox } : {}) }) as Promise<
      Record<string, unknown>
    >,
  listCloudMachines: () =>
    window.roderDesktop.request("desktop/cloud-machines/list", {}) as Promise<{ machines: CloudMachine[] }>,
  getCloudMachineProfile: (id: string) =>
    window.roderDesktop.request("desktop/cloud-machines/get", { id }) as Promise<{
      machine: CloudMachineProfileDetail;
    }>,
  saveCloudMachine: (input: CloudMachineInput) =>
    window.roderDesktop.request("desktop/cloud-machines/save", input) as Promise<{ machine: CloudMachine }>,
  removeCloudMachine: (id: string) =>
    window.roderDesktop.request("desktop/cloud-machines/remove", { id }) as Promise<{ removed: true }>,
  testCloudMachine: (
    params: { id: string } | { providerId: string; workspace: string; config: Record<string, unknown> },
  ) => window.roderDesktop.request("desktop/cloud-machines/test", params) as Promise<CloudMachineTestResult>,
  cloudCredentialsStatus: () =>
    window.roderDesktop.request("desktop/cloud-machines/credentials/status", {}) as Promise<{
      statuses: CloudProviderCredentialStatus[];
      blaxelCli: BlaxelCliStatus;
      boatCredentials?: BoatCredentialStatus;
      boatAuthState?: BoatOAuthState;
      tailscaleCredentials: TailscaleCredentialStatus;
      localTailscale: LocalTailscaleStatus;
      localSsh?: LocalSshEnvironment;
    }>,
  boatStatus: () =>
    window.roderDesktop.request("desktop/cloud-machines/boat/status", {}) as Promise<{
      credentials: BoatCredentialStatus;
      authState: BoatOAuthState;
    }>,
  startBoatOAuth: () =>
    window.roderDesktop.request("desktop/cloud-machines/boat/startOAuth", {}) as Promise<{
      authState: BoatOAuthState;
    }>,
  cancelBoatOAuth: () =>
    window.roderDesktop.request("desktop/cloud-machines/boat/cancelOAuth", {}) as Promise<{
      authState: BoatOAuthState;
    }>,
  saveBoatApiKey: (apiKey: string) =>
    window.roderDesktop.request("desktop/cloud-machines/boat/saveApiKey", { apiKey }) as Promise<{
      status: BoatCredentialStatus;
    }>,
  listBoatSandboxes: () =>
    window.roderDesktop.request("desktop/cloud-machines/boat/sandboxes", {}) as Promise<{
      sandboxes: BoatSandboxSummary[];
    }>,
  createBoatSandbox: (params: { name?: string; type?: BoatSandboxSize; environment?: string; workingDir?: string }) =>
    window.roderDesktop.request("desktop/cloud-machines/boat/createSandbox", params) as Promise<{
      sandbox: BoatSandboxSummary;
    }>,
  stopBoatSandbox: (sandboxId: string) =>
    window.roderDesktop.request("desktop/cloud-machines/boat/stopSandbox", { sandboxId }) as Promise<{
      stopped: true;
    }>,
  resumeBoatSandbox: (sandboxId: string) =>
    window.roderDesktop.request("desktop/cloud-machines/boat/resumeSandbox", { sandboxId }) as Promise<{
      sandbox: BoatSandboxSummary;
    }>,
  sshStatus: () =>
    window.roderDesktop.request("desktop/cloud-machines/ssh/status", {}) as Promise<{
      local: LocalSshEnvironment;
    }>,
  tailscaleStatus: () =>
    window.roderDesktop.request("desktop/cloud-machines/tailscale/status", {}) as Promise<{
      local: LocalTailscaleStatus;
      credentials: TailscaleCredentialStatus;
    }>,
  saveTailscaleAuthKey: (params: { authKey: string; preferForSandboxes?: boolean }) =>
    window.roderDesktop.request("desktop/cloud-machines/credentials/saveTailscaleAuthKey", params) as Promise<{
      status: TailscaleCredentialStatus;
    }>,
  saveTailscaleOAuth: (params: {
    oauthClientId: string;
    oauthClientSecret: string;
    tags?: string[] | string;
    tailnet?: string;
    preferForSandboxes?: boolean;
  }) =>
    window.roderDesktop.request("desktop/cloud-machines/credentials/saveTailscaleOAuth", params) as Promise<{
      status: TailscaleCredentialStatus;
    }>,
  setTailscaleSandboxPreference: (preferForSandboxes: boolean) =>
    window.roderDesktop.request("desktop/cloud-machines/credentials/setTailscaleSandboxPreference", {
      preferForSandboxes,
    }) as Promise<{
      status: TailscaleCredentialStatus;
    }>,
  saveBlaxelCredentials: (params: { apiKey: string; workspace?: string }) =>
    window.roderDesktop.request("desktop/cloud-machines/credentials/saveBlaxel", params) as Promise<{
      status: CloudProviderCredentialStatus;
      workspaces: BlaxelWorkspaceInfo[];
    }>,
  importBlaxelCliCredentials: (workspace?: string) =>
    window.roderDesktop.request(
      "desktop/cloud-machines/credentials/importBlaxelCli",
      workspace ? { workspace } : {},
    ) as Promise<{
      status: CloudProviderCredentialStatus;
      workspaces: BlaxelWorkspaceInfo[];
    }>,
  saveProviderCredentialToken: (providerId: string, token: string) =>
    window.roderDesktop.request("desktop/cloud-machines/credentials/saveProviderToken", {
      providerId,
      token,
    }) as Promise<{
      status: CloudProviderCredentialStatus;
    }>,
  clearProviderCredentials: (providerId: string) =>
    window.roderDesktop.request("desktop/cloud-machines/credentials/clear", { providerId }) as Promise<{
      cleared: true;
    }>,
  listBlaxelWorkspaces: () =>
    window.roderDesktop.request("desktop/cloud-machines/blaxel/workspaces", {}) as Promise<{
      workspaces: BlaxelWorkspaceInfo[];
    }>,
  listBlaxelSandboxes: (workspace?: string) =>
    window.roderDesktop.request("desktop/cloud-machines/blaxel/sandboxes", workspace ? { workspace } : {}) as Promise<{
      sandboxes: BlaxelSandboxSummary[];
      workspace: string | null;
    }>,
  createBlaxelSandbox: (params: {
    name: string;
    workspace?: string;
    image?: string;
    memory?: number;
    region?: string;
    workingDir?: string;
  }) =>
    window.roderDesktop.request("desktop/cloud-machines/blaxel/createSandbox", params) as Promise<{
      sandbox: BlaxelSandboxSummary;
    }>,
  remoteRunnerStatus: (workspaceId: string) =>
    window.roderDesktop.request("desktop/cloud-machines/remote/status", { workspaceId }) as Promise<{
      status: RemoteRunnerStatusSnapshot;
    }>,
  wakeRemoteRunner: (workspaceId: string) =>
    window.roderDesktop.request("desktop/cloud-machines/remote/wake", { workspaceId }) as Promise<{
      status: RemoteRunnerStatusSnapshot;
    }>,
  stopRemoteRunner: (workspaceId: string) =>
    window.roderDesktop.request("desktop/cloud-machines/remote/stop", { workspaceId }) as Promise<{
      status: RemoteRunnerStatusSnapshot;
    }>,
  setupRemoteTailscaleTunnel: (workspaceId: string) =>
    window.roderDesktop.request("desktop/cloud-machines/remote/setupTailscale", { workspaceId }) as Promise<{
      status: RemoteRunnerStatusSnapshot;
    }>,
  openRemotePreviewPort: (workspaceId: string, port: number) =>
    window.roderDesktop.request("desktop/cloud-machines/remote/previewPort", { workspaceId, port }) as Promise<{
      url: string;
      port: number;
      transport?: "tailscale" | "ssh-forward" | "blaxel-preview" | "boat-host";
    }>,
  listProviders: () =>
    window.roderDesktop
      .request("providers/list", {})
      .then((result) => providersListResultFromWire(result as WireProvidersListResult)) as Promise<ProvidersListResult>,
  configureProvider: (provider: string, apiKey: string) =>
    window.roderDesktop.request("providers/configure", {
      provider,
      api_key: apiKey,
    }) as Promise<ProviderConfigureResult>,
  selectModel: (selection: ModelSelectChoice, threadId?: string, agentBackend?: AgentBackendId) =>
    window.roderDesktop
      .request("model/select", {
        ...(threadId ? { threadId } : {}),
        ...(agentBackend ? { agentBackend } : {}),
        selection: modelSelectChoiceToWire(selection),
      })
      .then((result) => modelSelectResultFromWire(result as WireModelSelectResult)) as Promise<ModelSelectResult>,
  agentBackendsSnapshot: () => window.roderDesktop.agentBackendsSnapshot() as Promise<AgentBackendsSnapshot>,
  selectAgentBackend: (backend: AgentBackendId) =>
    window.roderDesktop.agentBackendsSelect(backend) as Promise<AgentBackendsSnapshot>,
  connectAgentBackend: (backend: ExternalAgentBackendId, options?: { forceRefresh?: boolean }) =>
    window.roderDesktop.agentBackendsConnect(backend, options) as Promise<AgentBackendsSnapshot>,
  logoutAgentBackend: (backend: ExternalAgentBackendId) =>
    window.roderDesktop.agentBackendsLogout(backend) as Promise<AgentBackendsSnapshot>,
  backendSetupState: () => window.roderDesktop.agentBackendsSetupState() as Promise<BackendSetupState>,
  startBackendSetup: (backend: ExternalAgentBackendId, options?: { forceInstall?: boolean }) =>
    window.roderDesktop.agentBackendsStartSetup(backend, options) as Promise<BackendSetupState>,
  submitBackendSetupCode: (code: string) =>
    window.roderDesktop.agentBackendsSubmitSetupCode(code) as Promise<BackendSetupState>,
  cancelBackendSetup: () => window.roderDesktop.agentBackendsCancelSetup() as Promise<BackendSetupState>,
  startTurn: (
    threadId: string,
    prompt: string,
    attachments: DesktopAttachment[] = [],
    options: TurnStartOptions = {},
  ) => {
    const input = turnInput(prompt, attachments);
    if (input.length > 0) {
      return window.roderDesktop.request("turn/start", { threadId, input, ...options }) as Promise<TurnStartResult>;
    }
    return window.roderDesktop.request("turn/start", { threadId, prompt, ...options }) as Promise<TurnStartResult>;
  },
  steerTurn: (threadId: string, expectedTurnId: string, prompt: string, attachments: DesktopAttachment[] = []) => {
    const input = turnInput(prompt, attachments);
    const params = input.length > 0 ? { threadId, expectedTurnId, input } : { threadId, expectedTurnId, prompt };
    return window.roderDesktop.request("turn/steer", params) as Promise<TurnSteerResult>;
  },
  interruptTurn: (threadId: string, turnId?: string) =>
    window.roderDesktop.request("turn/interrupt", {
      threadId,
      turnId: turnId || undefined,
    }) as Promise<TurnInterruptResult>,
  listHunks: (threadId: string, options: HunkListOptions = {}) =>
    window.roderDesktop.request("hunk/list", {
      threadId,
      turnId: options.turnId || undefined,
      reviewId: options.reviewId || undefined,
    }) as Promise<HunkListResult>,
  readHunk: (threadId: string, hunkId: string, options: HunkReadOptions = {}) =>
    window.roderDesktop.request("hunk/read", {
      threadId,
      hunkId,
      offset: options.offset,
      limit: options.limit,
    }) as Promise<HunkReadResult>,
  rollbackHunk: (threadId: string, hunkId: string, confirmed = true) =>
    window.roderDesktop.request("hunk/rollback", {
      threadId,
      hunkId,
      confirmed,
    }) as Promise<HunkRollbackResult>,
  listWorkspaceChanges: (threadId: string, options: WorkspaceChangesListOptions = {}) =>
    window.roderDesktop.request("workspace/changes/list", {
      threadId,
      turnId: options.turnId || undefined,
    }) as Promise<WorkspaceChangesListResult>,
  listVcsChanges: (
    workspace: Pick<WorkspaceRoot, "id"> & { workspaceId: string },
    options: VcsChangesListOptions = {},
  ) =>
    window.roderDesktop.request("vcs/changes/list", {
      workspaceId: workspace.workspaceId,
      rootId: workspace.id,
      limit: options.limit,
    }) as Promise<VcsChangesListResult>,
  readVcsChange: (
    workspace: Pick<WorkspaceRoot, "id"> & { workspaceId: string },
    path: string,
    options: VcsChangesReadOptions = {},
  ) =>
    window.roderDesktop.request("vcs/changes/read", {
      workspaceId: workspace.workspaceId,
      rootId: workspace.id,
      path,
      offset: options.offset,
      limit: options.limit,
      area: options.area,
      ignoreWhitespace: options.ignoreWhitespace,
    }) as Promise<VcsChangesReadResult>,
  createVcsSnapshot: (
    workspace: Pick<WorkspaceRoot, "id"> & { workspaceId: string },
    message: string,
    paths: string[] = [],
  ) =>
    window.roderDesktop.request("vcs/snapshot/create", {
      workspaceId: workspace.workspaceId,
      rootId: workspace.id,
      message,
      paths,
    }) as Promise<VcsSnapshot>,
  restoreVcsPaths: (workspace: Pick<WorkspaceRoot, "id"> & { workspaceId: string }, paths: string[]) =>
    window.roderDesktop.request("vcs/restore", {
      workspaceId: workspace.workspaceId,
      rootId: workspace.id,
      paths,
    }) as Promise<VcsOperationResult>,
  vcsStatus: (workspace: Pick<WorkspaceRoot, "id"> & { workspaceId: string }, options: { providerId?: string } = {}) =>
    window.roderDesktop.request("vcs/status", {
      workspaceId: workspace.workspaceId,
      rootId: workspace.id || undefined,
      ...(options.providerId ? { providerId: options.providerId } : {}),
    }) as Promise<VcsStatus>,
  listVcsLines: (
    workspace: Pick<WorkspaceRoot, "id"> & { workspaceId: string },
    options: { providerId?: string } = {},
  ) =>
    window.roderDesktop.request("vcs/lines/list", {
      workspaceId: workspace.workspaceId,
      rootId: workspace.id || undefined,
      ...(options.providerId ? { providerId: options.providerId } : {}),
    }) as Promise<VcsLineOfWork[]>,
  switchVcsLine: (
    workspace: Pick<WorkspaceRoot, "id"> & { workspaceId: string },
    lineId: string,
    options: { providerId?: string } = {},
  ) =>
    window.roderDesktop.request("vcs/lines/switch", {
      workspaceId: workspace.workspaceId,
      rootId: workspace.id || undefined,
      lineId,
      ...(options.providerId ? { providerId: options.providerId } : {}),
    }) as Promise<VcsOperationResult>,
  syncVcs: (
    workspace: Pick<WorkspaceRoot, "id"> & { workspaceId: string },
    operation: VcsSyncOperation,
    options: { providerId?: string } = {},
  ) =>
    window.roderDesktop.request("vcs/sync", {
      workspaceId: workspace.workspaceId,
      rootId: workspace.id || undefined,
      operation,
      ...(options.providerId ? { providerId: options.providerId } : {}),
    }) as Promise<VcsOperationResult>,
  startReview: (params: ReviewStartParams) =>
    window.roderDesktop.request("review/start", {
      threadId: params.threadId,
      ...(params.target ? { target: params.target } : {}),
      ...(params.delivery ? { delivery: params.delivery } : {}),
      ...(params.publish ? { publish: params.publish } : {}),
    }) as Promise<ReviewStartResult>,
  publishReview: (params: ReviewPublishParams) =>
    window.roderDesktop.request("review/publish", {
      reviewId: params.reviewId,
      ...(params.publisherId ? { publisherId: params.publisherId } : {}),
      ...(params.findingIndexes ? { findingIndexes: params.findingIndexes } : {}),
      ...(params.destination ? { destination: params.destination } : {}),
      ...(params.dryRun !== undefined ? { dryRun: params.dryRun } : {}),
    }) as Promise<ReviewPublishResult>,
  listReviewPublishers: () =>
    window.roderDesktop.request("review/publishers/list", {}) as Promise<ReviewPublishersListResult>,
  listWorkflows: (options: { threadId?: string; includeTerminal?: boolean } = {}) =>
    window.roderDesktop.request("workflows/list", {
      ...(options.threadId ? { threadId: options.threadId } : {}),
      includeTerminal: options.includeTerminal ?? true,
    }) as Promise<WorkflowsListResult>,
  routingStatus: (threadId: string, turnId?: string) =>
    window.roderDesktop.request("inference/routing/status", {
      threadId,
      ...(turnId ? { turnId } : {}),
    }) as Promise<InferenceRoutingStatusResult>,
  threadState: () => window.roderDesktop.request("thread/state", {}) as Promise<ThreadStateResult>,
  resolveApproval: (params: { approvalId: string; approved: boolean }) =>
    window.roderDesktop.request("thread/resolve_approval", {
      approvalId: params.approvalId,
      approved: params.approved,
    }),
  resolveUserInput: (params: { requestId: string; answers: Record<string, string> }) =>
    window.roderDesktop.request("thread/resolve_user_input", { requestId: params.requestId, answers: params.answers }),
  exitPlan: (params: { requestId: string; approved: boolean }) =>
    window.roderDesktop.request("thread/exit_plan", { requestId: params.requestId, approved: params.approved }),
  setThreadMode: (mode: PolicyMode, reason: string, threadId?: string) =>
    window.roderDesktop.request("thread/set_mode", {
      mode,
      reason,
      ...(threadId ? { threadId } : {}),
    }) as Promise<ThreadSetModeResult>,
  setThreadServiceTier: (threadId: string, serviceTier: string | null) =>
    window.roderDesktop.request("thread/set_service_tier", { threadId, serviceTier }) as Promise<{
      threadId: string;
      serviceTier: string | null;
    }>,
  setThreadAgentSwarmMode: (enabled: boolean, threadId?: string) =>
    window.roderDesktop.request("thread/set_agent_swarm_mode", {
      enabled,
      trigger: "manual",
      threadId: threadId || undefined,
    }) as Promise<ThreadSetAgentSwarmModeResult>,
  setDefaultMode: (mode: PolicyMode) =>
    window.roderDesktop.request("settings/set_default_mode", { mode }) as Promise<SettingsSetDefaultModeResult>,
  setWebSearch: (params: { mode: HostedWebSearchMode; externalProvider?: string }) =>
    window.roderDesktop.request("settings/set_web_search", {
      mode: params.mode,
      ...(params.externalProvider ? { external_provider: params.externalProvider } : {}),
    }) as Promise<SettingsSetWebSearchResult>,
  setSearchIndex: (enabled: boolean) =>
    window.roderDesktop.request("settings/set_search_index", { enabled }) as Promise<SettingsSetSearchIndexResult>,
  setShell: (shell: string) =>
    window.roderDesktop.request("settings/set_shell", { shell }) as Promise<SettingsSetShellResult>,
  setFileBackedDynamicContext: (enabled: boolean) =>
    window.roderDesktop.request("settings/set_file_backed_dynamic_context", {
      enabled,
    }) as Promise<SettingsSetFileBackedDynamicContextResult>,
  setModelContextWindow: (modelContextWindow: number | null) =>
    window.roderDesktop.request("settings/set_model_context_window", {
      model_context_window: modelContextWindow,
    }) as Promise<SettingsSetModelContextWindowResult>,
  searchIndexStatus: (workspace?: string) =>
    window.roderDesktop.request(
      "search_index/status",
      workspace ? { workspace } : {},
    ) as Promise<SearchIndexStatusResult>,
  rebuildSearchIndex: (workspace?: string) =>
    window.roderDesktop.request(
      "search_index/rebuild",
      workspace ? { workspace } : {},
    ) as Promise<SearchIndexStatusResult>,
  clearSearchIndex: (workspace?: string) =>
    window.roderDesktop.request(
      "search_index/clear",
      workspace ? { workspace } : {},
    ) as Promise<SearchIndexStatusResult>,
  chromeSetMode: (mode: ChromePermissionMode) => window.roderDesktop.request("chrome/setMode", { mode }),
  chromeListPermissions: (origin?: string) =>
    window.roderDesktop.request("chrome/permissions/list", origin ? { origin } : {}),
  chromeUpdatePermissions: (origin: string, perms: Record<string, unknown>) =>
    window.roderDesktop.request("chrome/permissions/update", { origin, perms }),
  settings: () => window.roderDesktop.request("settings/get", {}) as Promise<SettingsGetResult>,
  listModels: () => window.roderDesktop.request("model/list", {}) as Promise<ModelListResult>,
  listCommands: () => window.roderDesktop.request("commands/list", {}) as Promise<CommandsListResult>,
  runCommand: (params: CommandRunParams) =>
    window.roderDesktop.request("commands/run", {
      thread_id: params.threadId,
      name: params.name,
      arguments: params.arguments,
      workspace: params.workspace || undefined,
    }) as Promise<CommandsRunResult>,
  listAgents: () => window.roderDesktop.request("agents/list", {}) as Promise<AgentsListResult>,
  listTeams: (limit?: number) =>
    window.roderDesktop.request("team/list", limit !== undefined ? { limit } : {}) as Promise<TeamListResult>,
  readTeam: (teamId: string) => window.roderDesktop.request("team/read", { teamId }) as Promise<TeamReadResult>,
  messageTeamMember: (params: { teamId: string; memberId: string; text: string; expectedTurnId?: string }) =>
    window.roderDesktop.request("team/member/message", {
      teamId: params.teamId,
      memberId: params.memberId,
      text: params.text,
      ...(params.expectedTurnId ? { expectedTurnId: params.expectedTurnId } : {}),
    }) as Promise<TeamMemberMessageResult>,
  interruptTeamMember: (params: { teamId: string; memberId: string; turnId?: string }) =>
    window.roderDesktop.request("team/member/interrupt", {
      teamId: params.teamId,
      memberId: params.memberId,
      ...(params.turnId ? { turnId: params.turnId } : {}),
    }) as Promise<TeamMemberInterruptResult>,
  focusTeamMember: (params: { teamId: string; memberId: string }) =>
    window.roderDesktop.request("team/member/focus", {
      teamId: params.teamId,
      memberId: params.memberId,
    }) as Promise<TeamMemberFocusResult>,
  listSubagentTraces: (threadId: string, turnId: string) =>
    window.roderDesktop.request("turn/subagentTraces/list", {
      threadId,
      turnId,
    }) as Promise<SubagentTracesListResult>,
  readSubagentTrace: (threadId: string, traceId: string, options: { offset?: number; limit?: number } = {}) =>
    window.roderDesktop.request("turn/subagentTrace/read", {
      threadId,
      traceId,
      offset: options.offset ?? 0,
      limit: options.limit,
    }) as Promise<SubagentTraceReadResult>,
  listTasks: () => window.roderDesktop.request("tasks/list", {}) as Promise<TasksListResult>,
  generateSessionTitle: (input: { prompt: string; provider: string; model: string }) =>
    window.roderDesktop.request("desktop/thread/title/generate", input) as Promise<string | null>,
  getTask: (taskId: string) => window.roderDesktop.request("tasks/get", { task_id: taskId }) as Promise<TasksGetResult>,
  listProcesses: (includeCompleted = false) =>
    window.roderDesktop.request("processes/list", { includeCompleted }) as Promise<ProcessesListResult>,
  stopProcess: (processId: string, reason?: string) =>
    window.roderDesktop.request("processes/stop", {
      processId,
      reason: reason || undefined,
    }) as Promise<ProcessesStopResult>,
  stopAllProcesses: (reason?: string) =>
    window.roderDesktop.request("processes/stopAll", {
      reason: reason || undefined,
    }) as Promise<ProcessesStopAllResult>,
  listSkills: (options: SkillsListOptions = {}) =>
    window.roderDesktop.request("skills/list", {
      workspaceId: options.workspaceId || undefined,
      rootId: options.rootId || undefined,
      cwd: options.cwd || undefined,
    }) as Promise<SkillsListResult>,
  setSkillEnabled: (canonicalPath: string, enabled: boolean) =>
    window.roderDesktop.request("skills/setEnabled", {
      selector: { path: { path: canonicalPath } },
      enabled,
    }) as Promise<SkillsUpdateResult>,
  setSkillExposure: (canonicalPath: string, exposure: SkillExposure) =>
    window.roderDesktop.request("skills/setExposure", {
      selector: { path: { path: canonicalPath } },
      exposure,
    }) as Promise<SkillsUpdateResult>,
  listSpeechProviders: () =>
    window.roderDesktop.request("speech/providers/list", {}) as Promise<{ providers: SpeechProviderDescriptor[] }>,
  transcribeSpeech: (params: {
    provider?: string;
    model?: string;
    audio: {
      bytesBase64: string;
      mimeType: string;
      filename?: string;
    };
    language?: string;
    prompt?: string;
    diarization?: boolean;
  }) => window.roderDesktop.request("speech/transcribe", params) as Promise<SpeechTranscribeResult>,
  onStatus: (callback: (status: RoderStatus) => void) => window.roderDesktop.onStatus(callback),
  onNotification: (callback: Parameters<typeof window.roderDesktop.onNotification>[0]) =>
    window.roderDesktop.onNotification(callback),
  onStderr: (callback: Parameters<typeof window.roderDesktop.onStderr>[0]) => window.roderDesktop.onStderr(callback),
  onAppearance: (callback: (appearance: SystemAppearance) => void) => window.roderDesktop.onAppearance(callback),
};

function turnInput(prompt: string, attachments: DesktopAttachment[]): TurnInputItem[] {
  const input: TurnInputItem[] = [];
  const text = prompt.trim();
  if (text) {
    input.push({ type: "text", text });
  }
  for (const attachment of attachments) {
    if (attachmentImageType(attachment)) {
      if (!attachment.imageUrl) {
        throw new Error(`Image "${attachment.name}" is not ready to send. Please remove it and reattach it.`);
      }
      input.push({ type: "image", imageUrl: attachment.imageUrl });
    } else if (attachment.path) {
      input.push({ type: "local_file", path: attachment.path });
    }
  }
  return input;
}
