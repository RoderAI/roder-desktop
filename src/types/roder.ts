import type { AppUpdateStatus } from "@/lib/app-update";
import type { MarkdownShellCommand, MarkdownShellResult } from "@/lib/markdown-shell-command";
import type { ExtensionCatalogSnapshot, ExtensionTheme } from "@/types/extensions";
import type {
  ProjectPickerListing,
  ProjectPickerSearchRequest,
  ProjectPickerSearchResult,
} from "@/types/project-picker";

export type RoderStatus = {
  state: "starting" | "ready" | "stopped" | "error";
  binary: string;
  appServerMethods?: string[];
  cwd?: string;
  message?: string;
};

export type RoderNotification = {
  method: string;
  params: unknown;
};

export type AgentSwarmModeChangedNotification = {
  thread_id?: string;
  threadId?: string;
  turn_id?: string | null;
  turnId?: string | null;
  enabled: boolean;
  trigger?: "manual" | "task" | "tool" | string;
  timestamp?: string;
};

export type RoderActiveFlag = "approvalRequired" | "userInputRequired" | "planExitRequired" | string;

export type RoderQuestionOption = {
  label: string;
  description?: string;
};

export type RoderUserInputQuestion = {
  id: string;
  question: string;
  options?: RoderQuestionOption[];
  textInput?: { placeholder: string; prefill: string; multiline: boolean };
};

export type ApprovalRequestedNotification = {
  threadId: string;
  turnId?: string;
  approvalId: string;
  toolId?: string;
  toolName?: string;
  reason?: string;
};

export type ApprovalResolvedNotification = {
  threadId: string;
  turnId?: string;
  approvalId: string;
  toolId?: string;
  toolName?: string;
  approved: boolean;
};

export type UserInputRequestedNotification = {
  threadId: string;
  turnId?: string;
  requestId: string;
  questions: RoderUserInputQuestion[];
};

export type UserInputResolvedNotification = {
  threadId: string;
  turnId?: string;
  requestId: string;
  answers: Record<string, string>;
};

export type PlanExitRequestedNotification = {
  threadId: string;
  turnId?: string;
  requestId: string;
  targetMode?: string;
  planSummary?: string;
};

export type PlanExitResolvedNotification = {
  threadId: string;
  turnId?: string;
  requestId: string;
  approved: boolean;
  targetMode?: string;
  resolvedMode?: string;
};

export type ApprovalWaitRequest = {
  kind: "approval";
  id: string;
  approvalId: string;
  threadId: string;
  turnId?: string;
  toolId?: string;
  toolName: string;
  reason?: string;
  resolving?: boolean;
  error?: string;
};

export type UserInputWaitRequest = {
  kind: "userInput";
  id: string;
  requestId: string;
  threadId: string;
  turnId?: string;
  questions: RoderUserInputQuestion[];
  resolving?: boolean;
  error?: string;
};

export type PlanExitWaitRequest = {
  kind: "planExit";
  id: string;
  requestId: string;
  threadId: string;
  turnId?: string;
  targetMode?: string;
  planSummary?: string;
  resolving?: boolean;
  error?: string;
};

export type McpAuthWaitRequest = {
  kind: "mcpAuth";
  id: string;
  serviceName: string;
  authType: "oauth" | "apikey";
  oauthUrl?: string;
  apiKeyLabel?: string;
  status: "pending" | "authenticating" | "complete" | "skipped" | "failed";
  resolving?: boolean;
  error?: string;
};

export type AgentWaitRequest = ApprovalWaitRequest | UserInputWaitRequest | PlanExitWaitRequest | McpAuthWaitRequest;

export type PendingWaitRequestsByThread = Record<string, AgentWaitRequest[]>;

export type AppServerEvent = {
  id: number;
  at: string;
  kind: "request" | "response" | "error" | "notification" | "status" | "stderr";
  method?: string;
  payload: unknown;
};

export type RoderThread = {
  id: string;
  preview: string;
  agentBackend?: AgentBackendId;
  modelProvider: string;
  model: string;
  selectionMode?: ModelSelectionMode | null;
  /** Default provider service tier for the thread; `priority` is Fast mode. */
  serviceTier?: string | null;
  parentThreadId?: string | null;
  workspaceFork?: unknown;
  usage?: RoderTokenUsage | null;
  createdAt: number;
  updatedAt: number;
  status: {
    type: string;
    activeTurnId: string | null;
    activeFlags: RoderActiveFlag[];
  };
  workspaceId?: string | null;
  rootId?: string | null;
  cwd: string;
  runner?: {
    providerId: string;
    workspace: string;
    config?: Record<string, unknown>;
    readRoots?: string[];
  } | null;
  name?: string | null;
  messageCount?: number | null;
  turns?: RoderTurn[];
  /**
   * Set when the app titled the thread itself because it is a Roder's thread or worker
   * (src/lib/roder-thread-titles.ts). `name` and `preview` then hold the app's title, and this
   * keeps the engine's.
   */
  roderTitle?: { role: "roder" | "worker" | "generated"; engineName: string | null; enginePreview: string };
};

export type RoderThreadGoalStatus = "active" | "paused" | "blocked" | "usageLimited" | "budgetLimited" | "complete";

export type RoderThreadGoal = {
  threadId: string;
  objective: string;
  status: RoderThreadGoalStatus;
  tokenBudget?: number | null;
  tokensUsed: number;
  timeUsedSeconds: number;
  createdAt: string;
  updatedAt: string;
};

export type CommandDescriptor = {
  name: string;
  description: string | null;
  argument_hint: string | null;
  source: string;
  model: string | null;
  agent: string | null;
  has_shell_includes: boolean;
  has_url_includes: boolean;
};

export type CommandsListResult = {
  commands: CommandDescriptor[];
};

export type CommandContextBlockKind =
  | "Instruction"
  | "RepositoryFact"
  | "Memory"
  | "RetrievedDocument"
  | "Environment"
  | "ToolAvailability"
  | "SafetyPolicy"
  | "TaskMetadata"
  | "PriorSummary"
  | "EntrypointHint"
  | "RetrievalHint"
  | { Other: string };

export type CommandContextBlock = {
  id: string;
  kind: CommandContextBlockKind;
  text: string;
  priority: number;
  token_estimate: number | null;
  metadata: unknown;
};

export type CommandsExpandedResult = {
  command: CommandDescriptor;
  message: string;
  context_blocks: CommandContextBlock[];
  allowed_tools: string[];
  model: string | null;
  agent: string | null;
};

export type CommandsRunResult = {
  turn_id: string;
  expanded: CommandsExpandedResult;
};

export type AgentDescriptor = {
  agent_type: string;
  description: string;
  tools: string[];
  model: string | null;
  permission_mode: string;
  max_turns: number | null;
  max_result_chars: number | null;
};

export type AgentsListResult = {
  agents: AgentDescriptor[];
};

export type SubagentTraceStatus = "queued" | "running" | "waiting_for_approval" | "completed" | "failed" | "cancelled";

export type ParentTurnRef = {
  threadId: string;
  turnId: string;
};

export type SubagentDestination = {
  kind: "in_process" | "local_worktree" | "remote_runner";
  label: string;
  path?: string | null;
  providerId?: string | null;
  destinationId?: string | null;
};

export type SubagentTraceSummary = {
  traceId: string;
  parent: ParentTurnRef;
  childThreadId: string;
  childTurnId: string;
  title: string;
  role: string;
  model?: string | null;
  lane?: string | null;
  status: SubagentTraceStatus;
  elapsedMs: number;
  usage?: unknown;
  destination?: SubagentDestination | null;
  latestActivity?: string | null;
  errorSummary?: string | null;
  exitReason?: string | null;
};

export type SubagentTracesListResult = {
  traces: SubagentTraceSummary[];
};

export type SubagentTraceItem =
  | { type: "message"; role: string; content: { text: string; truncated?: boolean; nextOffset?: number | null } }
  | { type: "reasoning"; content: { text: string; truncated?: boolean; nextOffset?: number | null } }
  | { type: "toolCall"; toolId: string; toolName: string; input?: unknown }
  | {
      type: "toolResult";
      toolId: string;
      isError: boolean;
      output: { text: string; truncated?: boolean; nextOffset?: number | null };
    }
  | { type: "status"; status: SubagentTraceStatus; detail?: string | null };

export type SubagentTraceDelta = {
  traceId: string;
  parent: ParentTurnRef;
  item: SubagentTraceItem;
};

export type SubagentTraceReadResult = {
  traceId: string;
  events: SubagentTraceDelta[];
  nextOffset?: number | null;
};

/** UI-enriched summary kept in the desktop store. */
export type SubagentTraceView = SubagentTraceSummary & {
  createdAt: number;
  updatedAt: number;
  source?: "native" | "orchestrator";
  prompt?: string | null;
  output?: string | null;
};

export type SubagentLifecycleVerb = "started working" | "updated" | "finished" | "failed";

export type SubagentLifecycleEvent = {
  id: string;
  traceId: string;
  threadId: string;
  turnId: string;
  title: string;
  role: string;
  verb: SubagentLifecycleVerb;
  at: number;
  afterMessageId: string | null;
};

export type TaskSpec = {
  kind: string;
  description: string;
  input_schema: unknown;
  default_timeout_seconds?: number | null;
  metadata: unknown;
};

export type TaskState = "queued" | "running" | "completed" | "failed" | "cancelled";

export type TaskHandle = {
  task_id: string;
  executor_id: string;
  spec: TaskSpec;
  state: TaskState;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

export type TasksListResult = {
  tasks: TaskHandle[];
};

export type TaskLogDescriptor = {
  stream: "stdout" | "stderr" | "log";
  chunk: string;
  timestamp: string;
};

export type TasksGetResult = {
  task: TaskHandle;
  logs: TaskLogDescriptor[];
  dropped_bytes: number;
};

export type ProcessState =
  | "starting"
  | "running"
  | "stopping"
  | "stopped"
  | { exited: { exitCode?: number | null } }
  | { failed: { error: string } };

export type ProcessDescriptor = {
  processId: string;
  origin: "command_exec" | "background_task" | "shell_tool" | "remote_runner";
  state: ProcessState;
  command: string[];
  commandSummary: string;
  cwd?: string | null;
  pid?: number | null;
  taskId?: string | null;
  threadId?: string | null;
  turnId?: string | null;
  runnerDestinationId?: string | null;
  runnerSessionId?: string | null;
  stoppable: boolean;
  startedAt: string;
  updatedAt: string;
  stdoutTail?: string | null;
  stderrTail?: string | null;
};

export type ProcessesListResult = {
  processes: ProcessDescriptor[];
};

export type ProcessesStopResult = {
  result: {
    processId: string;
    stopped: boolean;
    process?: ProcessDescriptor | null;
    error?: string | null;
  };
};

export type ProcessesStopAllResult = {
  results: ProcessesStopResult["result"][];
};

export type RoderTokenUsage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cached_prompt_tokens?: number;
  cache_creation_prompt_tokens?: number;
  service_tier?: string | null;
  /**
   * Tokens in the context window after the turn's latest model request. Only providers that run
   * several requests per turn report it; the other counts sum every request.
   */
  context_tokens?: number | null;
};

export type RoderTurn = {
  id: string;
  items: RoderItem[];
  itemsView: string;
  status: "inProgress" | "completed" | "failed" | "interrupted";
  error?: {
    message: string;
  } | null;
  startedAt?: number | null;
  completedAt?: number | null;
  durationMs?: number | null;
  usage?: RoderTokenUsage | null;
  workingStatus?: string;
};

export type RoderItemStatus = "inProgress" | "completed" | "failed";

export type RoderUserMessageItem = {
  id: string;
  type: "userMessage";
  text: string;
  images?: { imageUrl?: string; image_url?: string }[];
  status?: RoderItemStatus;
};

export type RoderAgentMessageItem = {
  id: string;
  type: "agentMessage";
  text: string;
  phase?: string;
  status?: RoderItemStatus;
};

export type RoderReasoningItem = {
  id: string;
  type: "reasoning";
  summary?: string[];
  content?: string[];
  status?: RoderItemStatus;
};

export type RoderToolExecutionItem = {
  id: string;
  type: "toolExecution";
  toolCallId: string;
  toolName: string;
  status: RoderItemStatus;
  input?: unknown;
  output?: string;
  error?: string;
};

export type RoderRoutingDecisionItem = {
  id: string;
  type: "routingDecision";
  decision: InferenceRoutingDecisionEvent;
  status?: RoderItemStatus;
};

export type RoderCompactionItem = {
  id: string;
  type: "compaction";
  summary: string;
  status?: RoderItemStatus;
};

export type RoderErrorItem = {
  id: string;
  type: "error";
  message: string;
  status?: RoderItemStatus;
};

export type RoderRawItem = {
  id: string;
  type: "raw";
  payload: unknown;
  status?: RoderItemStatus;
};

export type RoderItem =
  | RoderUserMessageItem
  | RoderAgentMessageItem
  | RoderReasoningItem
  | RoderToolExecutionItem
  | RoderRoutingDecisionItem
  | RoderCompactionItem
  | RoderErrorItem
  | RoderRawItem;

export type RoderThreadItemDelta =
  | { type: "agentMessageText"; delta: string; phase?: string }
  | { type: "reasoningText"; delta: string; contentIndex: number }
  | { type: "reasoningSummaryPartAdded"; summaryIndex: number }
  | { type: "reasoningSummaryText"; delta: string; summaryIndex: number };

export type RoderThreadItemEventKind =
  | { type: "itemStarted"; item: RoderItem }
  | { type: "itemDelta"; itemId: string; delta: RoderThreadItemDelta }
  | { type: "itemCompleted"; item: RoderItem };

export type RoderThreadItemEvent = {
  seq: number;
  eventId: string;
  threadId: string;
  turnId: string;
  timestamp: string;
  event: RoderThreadItemEventKind;
};

export type RoderModel = {
  id: string;
  rawId?: string;
  name: string;
  displayName?: string;
  description?: string;
  backend?: AgentBackendId;
  modelProvider: string;
  upstreamProvider?: string;
  modelRef?: string;
  contextWindow?: number | null;
  defaultReasoningEffort?: string;
  reasoningEfforts?: string[];
  isDefault?: boolean;
};

export type ModelSelection = {
  provider: string;
  model: string;
};

export type ModelSelectionMode =
  | {
      type: "manual";
      provider: string;
      model: string;
      reasoning?: string | null;
    }
  | {
      type: "auto";
      optionId: string;
      routerId?: string | null;
      label?: string | null;
      baseline?: ModelSelection | null;
      profile?: string | null;
      reasoning?: string | null;
    };

export type ModelSelectChoice =
  | {
      type: "manual";
      provider: string;
      model: string;
      reasoning?: string;
    }
  | {
      type: "auto";
      optionId: string;
    };

export type ModelSelectResult = {
  selectionMode: ModelSelectionMode;
  provider: string;
  model: string;
  reasoning: string;
  modelProfile?: string | null;
  modelSwitchSummary?: string | null;
};

export type ProviderAuthType = "none" | "api_key" | "oauth" | string;

export type ProviderModelDescriptor = {
  id: string;
  name: string;
  description?: string | null;
  defaultReasoningEffort?: string;
  reasoningEfforts?: string[];
  contextWindow?: number | null;
  isDefault?: boolean;
};

export type ProviderDescriptor = {
  id: string;
  name: string;
  description?: string | null;
  authType?: ProviderAuthType;
  authLabel?: string | null;
  authenticated?: boolean;
  authDetail?: string | null;
  recommended?: boolean;
  sortOrder?: number;
  capabilities?: Record<string, unknown>;
  models?: ProviderModelDescriptor[];
};

export type InferenceRoutingOptionDescriptor = {
  id: string;
  label: string;
  routerId: string;
  baseline: ModelSelection;
  profile?: string | null;
  objective?: string | null;
  reasoning?: string | null;
  available?: boolean;
  unavailableReason?: string | null;
  metadata?: unknown;
};

export type ProvidersListResult = {
  active_provider: string;
  active_model: string;
  active_reasoning: string;
  providers: ProviderDescriptor[];
  routingOptions?: InferenceRoutingOptionDescriptor[];
  selectionMode?: ModelSelectionMode | null;
};

export type InferenceRoutingOutcome = "selected" | "escalated" | "fallback" | "abstained" | (string & {});

export type ReasoningConfig = {
  enabled: boolean;
  level?: string | null;
};

export type InferenceRoutingDecision = {
  routerId: string;
  outcome: InferenceRoutingOutcome;
  selected?: ModelSelection | null;
  reasoning?: ReasoningConfig | null;
  reason: string;
  confidence?: number | null;
  matchedSignals?: Array<{
    key: string;
    value: string;
    source?: string | null;
    weight?: number | null;
  }>;
  baseline?: ModelSelection | null;
  costDelta?: unknown;
  metadata?: unknown;
};

export type InferenceRoutingDecisionEvent = {
  threadId: string;
  turnId: string;
  roundIndex?: number | null;
  defaultSelection: ModelSelection;
  selectedSelection: ModelSelection;
  decision: InferenceRoutingDecision;
  timestamp: string;
};

export type InferenceRoutingStatusResult = {
  threadId: string;
  turnId?: string | null;
  active: boolean;
  decisionCount: number;
  routerId?: string | null;
  latestOutcome?: InferenceRoutingOutcome | null;
  defaultSelection?: ModelSelection | null;
  selectedSelection?: ModelSelection | null;
  latestDecision?: InferenceRoutingDecisionEvent | null;
  summary?: {
    text: string;
    notes?: string[];
    truncated?: boolean;
  } | null;
};

export type ThreadCompactResult = {
  compacted: boolean;
  reason?: string | null;
  estimatedTokensBefore: number;
  estimatedTokensAfter: number;
};

export type ThreadGoalSetParams = {
  objective?: string;
  status?: RoderThreadGoalStatus;
  tokenBudget?: number | null;
};

export type ThreadGoalSetResult = {
  goal: RoderThreadGoal;
};

export type ThreadGoalClearResult = {
  cleared: boolean;
};

export type ThreadForkOptions = {
  name?: string;
  fromTurnId?: string;
  provider?: string;
  providerConfig?: Record<string, unknown>;
};

export type ThreadForkResult = {
  thread: RoderThread;
  fork: unknown;
  warnings?: string[];
};

export type HunkRollbackResult = {
  rolledBack: boolean;
  error?: string | null;
};

export type VcsSnapshot = {
  providerId: string;
  id: string;
  label?: string | null;
};

export type VcsOperationResult = {
  providerId: string;
  message?: string | null;
};

export type WorkflowRunSummary = {
  runId: string;
  status: string;
  title?: string | null;
  phaseCount?: number;
  completedPhaseCount?: number;
  agentCount?: number;
  completedAgentCount?: number;
  failedAgentCount?: number;
  concurrencyPeak?: number;
  elapsedMs?: number;
};

export type WorkflowsListResult = {
  runs: WorkflowRunSummary[];
};

// Engine efforts are per model (see ProviderModelDescriptor.reasoningEfforts). The known names are
// listed for autocomplete; `(string & {})` keeps unknown names from a newer engine representable.
export type ReasoningEffort =
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max"
  | "ultra"
  | (string & {});

export type PolicyMode = "default" | "accept_all" | "plan" | "bypass";

export type SkillSource =
  | "builtIn"
  | "workspace"
  | "user"
  | "system"
  | { plugin: { pluginId: string } }
  | { pluginId: string }
  | { imported: { importId: string } }
  | { importId: string };

export type SkillExposure = "global" | "direct_only";

export type SkillActivationState = "enabled" | "disabled" | "experimental";

// The engine's SkillSelector is externally tagged with a struct payload, so the wire form is
// {"path": {"path": "..."}} or {"name": {"name": "..."}}, not {"path": "..."}.
export type SkillSelector = { path: { path: string } } | { name: { name: string } };

export type SkillAgentMetadata = {
  interface?: string;
  dependencies?: string[];
  policies?: string[];
  raw?: unknown;
};

export type SkillDescriptor = {
  id: string;
  name: string;
  canonicalPath: string;
  source: SkillSource;
  exposure: SkillExposure;
  activation: SkillActivationState;
  description: string;
  shortDescription?: string | null;
  experimental: boolean;
  diagnostics: string[];
  agentMetadata?: SkillAgentMetadata | null;
};

export type SkillsListResult = {
  skills: SkillDescriptor[];
  diagnostics: string[];
};

export type SkillsUpdateResult = SkillsListResult;

export type OrchestratorSubagentToolKind =
  | "invoke_subagent"
  | "send_message"
  | "manage_subagents"
  | "define_subagent"
  | "swarm"
  | "run_workflow"
  | "post_message"
  | "read_board"
  | "swarm_wait"
  | "agent_swarm"
  | "agent_message_board"
  | "spawn_agent"
  | "followup_task";

export type OrchestratorSubagentMeta = {
  toolKind: OrchestratorSubagentToolKind;
  title: string;
  role: string;
  prompt?: string;
  model?: string;
  workspace?: string;
  recipient?: string;
  action?: string;
  conversationId?: string;
  swarmTitle?: string;
  tasks?: string[];
  n?: number;
  fork?: string;
  channel?: string;
};

export type ConversationMessage = {
  id: string;
  threadId?: string;
  turnId?: string;
  role: "user" | "assistant" | "system" | "tool";
  text: string;
  images?: { imageUrl: string }[];
  status?: "streaming" | "complete" | "failed";
  phase?: string;
  toolName?: string;
  toolCallId?: string;
  toolStatus?: "running" | "complete" | "failed";
  toolInput?: string;
  toolOutput?: string;
  toolPreview?: string;
  toolPreviewKind?: "text" | "patch";
  toolSubject?: string;
  toolSummary?: string;
  orchestratorSubagent?: OrchestratorSubagentMeta;
};

export type NavigationEntry = {
  threadId: string;
  at: number;
};

export type SystemAppearance = "dark" | "light";

export type WorkspaceFolder = {
  path: string;
  name: string;
  lastUsedAt: number;
};

export type WorkspaceRoot = {
  id: string;
  path: string;
  name: string;
};

export type Workspace = {
  id: string;
  name: string;
  roots: WorkspaceRoot[];
  defaultRootId: string;
  updatedAt: number;
};

export type FileSystemDirectoryEntry = {
  fileName: string;
  isDirectory: boolean;
  isFile: boolean;
};

export type FileSystemReadDirectoryResult = {
  entries: FileSystemDirectoryEntry[];
};

export type FileSystemReadFileResult = {
  dataBase64: string;
};

export type WorkspaceFileIndexState = "missing" | "building" | "ready" | "stale" | "failed";

export type WorkspaceFilesStatusRoot = {
  rootId?: string;
  id?: string;
  name?: string;
  path?: string;
  state?: WorkspaceFileIndexState;
  stale?: boolean;
  fileCount?: number;
  directoryCount?: number;
  message?: string | null;
};

export type WorkspaceFilesStatus = {
  workspaceId: string;
  state: WorkspaceFileIndexState;
  stale: boolean;
  roots: WorkspaceFilesStatusRoot[];
  fileCount: number;
  directoryCount: number;
  message?: string | null;
};

export type WorkspaceFileEntry = {
  rootId: string;
  rootName: string;
  path: string;
  name: string;
  kind: "file" | "directory";
  hasChildren: boolean;
  size?: number | null;
  modifiedMs?: number | null;
};

export type WorkspaceFilesStatusResult = {
  status: WorkspaceFilesStatus;
};

export type WorkspaceFilesRebuildResult = {
  status?: WorkspaceFilesStatus;
};

export type WorkspaceFilesChildrenResult = {
  status: WorkspaceFilesStatus;
  entries: WorkspaceFileEntry[];
};

export type WorkspaceFilesQueryMatch = {
  entry: WorkspaceFileEntry;
  score: number;
  matchPositions: number[];
};

export type WorkspaceFilesQueryResult = {
  status: WorkspaceFilesStatus;
  matches: WorkspaceFilesQueryMatch[];
  indexedFileCount: number;
};

export type WorkspaceFilesReadResult = {
  entry: WorkspaceFileEntry;
  encoding: "utf8" | "binary" | "unsupported";
  text?: string;
  offset: number;
  limit: number;
  totalBytes: number;
  hasMore: boolean;
  truncated: boolean;
};

export type TerminalSnapshot = {
  id: string;
  pid: number;
  remote?: boolean;
};

export type ChromeBridgeStatus = {
  state: "stopped" | "starting" | "running" | "error";
  url: string | null;
  token: string | null;
  tokenPreview: string | null;
  pairingUrl: string | null;
  pid: number | null;
  clientCount: number;
  lastEvent?: string;
  message?: string;
};

export type BrowserBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type BrowserSnapshot = {
  visible: boolean;
  url: string;
  cdpUrl: string;
  canGoBack: boolean;
  canGoForward: boolean;
  annotating: boolean;
};

export type CodexRateWindow = {
  label: string;
  usedPercent: number;
  remainingPercent: number;
  windowMinutes: number | null;
  resetsAt: number | null;
  resetLabel: string;
};

export type OnboardingRecord = {
  onboarded: boolean;
  completedAt: string | null;
};

export type EnvironmentProvider = {
  providerId: string;
  label: string;
  envVar: string;
};

export type ClaudeCliStatus = {
  installed: boolean;
  onPath: boolean;
  runnable: boolean;
  path: string | null;
};

export type CodexAccountSnapshot = {
  signedIn: boolean;
  roderSignedIn: boolean;
  codexSignedIn: boolean;
  displayName: string | null;
  accountId: string | null;
  planType: string | null;
  loginPending: boolean;
  limits: {
    primary: CodexRateWindow | null;
    secondary: CodexRateWindow | null;
    updatedAt: string | null;
  } | null;
  error?: string;
};

export type DesktopAttachment = {
  id: string;
  name: string;
  path: string;
  type: string;
  size: number;
  imageUrl?: string;
  source?: "browser" | "canvas" | "clipboard" | "file";
};

export type QueuedPrompt = {
  id: string;
  prompt: string;
  attachments: DesktopAttachment[];
  createdAt: number;
};

export type ResolvedDesktopFile = Omit<DesktopAttachment, "id">;

export type TurnInputItem = {
  type: "image" | "local_file" | "text";
  imageUrl?: string;
  text?: string;
  path?: string;
};

export type SpeechProviderDescriptor = {
  id: string;
  name: string;
  description?: string;
  authType: string;
  authLabel?: string;
  authenticated: boolean;
  authDetail?: string;
  recommended: boolean;
  sortOrder: number;
  capabilities: {
    batch?: boolean;
    streaming?: boolean;
    diarization?: boolean;
    timestamps?: boolean;
    languageHints?: boolean;
    prompt?: boolean;
  };
  models: Array<{
    id: string;
    name: string;
    description?: string;
  }>;
};

export type SpeechTranscribeResult = {
  provider: string;
  model: string;
  text: string;
  language?: string;
  durationMillis?: number;
  segments: Array<{
    text: string;
    startMillis?: number;
    endMillis?: number;
    speaker?: string;
    confidence?: number;
  }>;
  providerResponseId?: string;
  metadata?: unknown;
};

export type HunkDiffLineKind = "context" | "added" | "removed";

export type HunkDiffLine = {
  kind: HunkDiffLineKind;
  text: string;
  oldLine?: number | null;
  newLine?: number | null;
};

export type HunkRollbackState =
  | "available"
  | "applied"
  | { unavailable: { reason: string } }
  | { conflict: { reason: string } };

export type HunkRecord = {
  id: string;
  threadId: string;
  turnId: string;
  path: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  diff: HunkDiffLine[];
  toolCallId: string;
  toolName: string;
  planReviewId?: string | null;
  planStepId?: string | null;
  timelineEventId?: string | null;
  checkpointId?: string | null;
  rollback: HunkRollbackState;
  reversePatch?: string | null;
  createdAt: string;
};

export type PagedHunkDiff = {
  hunk: HunkRecord;
  offset: number;
  limit: number;
  totalLines: number;
  lines: HunkDiffLine[];
  nextOffset?: number | null;
};

export type HunkListResult = {
  hunks: HunkRecord[];
};

export type HunkReadResult = {
  page: PagedHunkDiff | null;
};

export type VcsChangeStatus = "modified" | "added" | "deleted" | "renamed" | "untracked" | "provider_native";

export type VcsChangeArea = "committed" | "staged" | "unstaged" | "untracked";

export type WorkspaceChangeSource = "gitReconciled";

export type WorkspaceChangeConfidence = "observedAfterTool";

export type WorkspaceObservedFile = {
  path: string;
  oldPath?: string | null;
  status: VcsChangeStatus;
  additions: number;
  deletions: number;
  binary: boolean;
};

export type WorkspaceChangeObservation = {
  id: string;
  threadId: string;
  turnId: string;
  toolCallId: string;
  toolName: string;
  source: WorkspaceChangeSource;
  confidence: WorkspaceChangeConfidence;
  files: WorkspaceObservedFile[];
  createdAt: string;
};

export type WorkspaceChangesListResult = {
  changes: WorkspaceChangeObservation[];
};

export type VcsChangedFile = {
  path: string;
  oldPath?: string | null;
  status: VcsChangeStatus;
  areas?: VcsChangeArea[];
  additions: number;
  deletions: number;
  binary: boolean;
};

export type VcsChangesListResult = {
  status: {
    provider: {
      id: string;
      displayName: string;
    };
    workspace: {
      root: string;
      id?: string | null;
    };
    activeLine?: {
      id: string;
      name: string;
      kind: string;
    } | null;
    base?: {
      refName?: string | null;
      sha?: string | null;
    } | null;
    changedFileCount: number;
  };
  files: VcsChangedFile[];
  totals: {
    files: number;
    additions: number;
    deletions: number;
  };
  truncated?: boolean;
};

export type VcsChangesReadResult = {
  path: string;
  content?: string | null;
  offset: number;
  totalLines: number;
  nextOffset?: number | null;
  binary: boolean;
};

export type RoderDesignNode = {
  id: string;
  type: string;
  name: string;
  parentId?: string | null;
  childIds?: string[];
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number | null;
  opacity?: number | null;
  visible?: boolean | null;
  locked?: boolean | null;
  fill?: unknown;
  stroke?: unknown;
  [key: string]: unknown;
};

export type RoderDesignDocument = {
  version: string;
  documentId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  nodes: Record<string, RoderDesignNode>;
  rootIds: string[];
  variables: Record<string, unknown>;
  assets: Record<string, unknown>;
  metadata: {
    workspaceId?: string | null;
    rootId?: string | null;
    workspaceRoot?: string | null;
    selectedNodeIds?: string[];
  };
};

export type DesignDocumentResult = {
  path: string;
  document: RoderDesignDocument;
};

export type DesignPatchOperation =
  | { op: "insert_node"; parentId?: string | null; index?: number; node: RoderDesignNode }
  | { op: "update_node"; nodeId: string; patch: Partial<RoderDesignNode> }
  | { op: "delete_node"; nodeId: string; recursive?: boolean }
  | { op: "reorder_node"; nodeId: string; index: number }
  | { op: "set_variables"; variables: Record<string, unknown>; replace?: boolean };

export type DesignPatchResult = DesignDocumentResult & {
  applied: number;
};

export type DesignLayoutNode = {
  id: string;
  type: string;
  name: string;
  parentId?: string | null;
  childIds?: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  problems?: string[];
};

export type DesignSnapshotLayoutResult = {
  path: string;
  nodes?: DesignLayoutNode[];
};

export type DesignVariablesResult = {
  path: string;
  variables: Record<string, unknown>;
};

export type DesignNodeAlias = {
  alias: string;
  nodeId: string;
  name: string;
  type: string;
};

export type DesignEditorStateResult = DesignDocumentResult & {
  selectedNodeIds?: string[];
  nodeAliases?: DesignNodeAlias[];
  schema?: unknown;
  rules?: string | null;
};

export type DesignBatchGetResult = {
  path: string;
  nodes: RoderDesignNode[];
  nodeAliases?: DesignNodeAlias[];
};

export type DesignGuidelinesResult = {
  categories: Array<{ name: string; description: string; guidelines: string[] }>;
};

export type DesignExportNodesResult = {
  exported: Array<{ nodeId: string; path: string }>;
};

export type DesignScreenshotResult = {
  path: string;
  nodeId?: string | null;
  mimeType: string;
  dataUrl: string;
};

export type DesignSpawnAgentsResult = {
  path: string;
  planned: Array<{
    alias: string;
    scopeNodeId: string;
    scopeName: string;
    type: string;
    childCount: number;
    prompt: string;
  }>;
  allowPatch: boolean;
  allowExport: boolean;
  requireReview: boolean;
  instructions: string;
};

export type AgentBackendId = "roder" | ExternalAgentBackendId;
export type ExternalAgentBackendId = "codex" | "antigravity" | "claude-code" | "pi";

export type AgentBackendStatus = {
  id: AgentBackendId;
  name: string;
  description: string;
  state: "connected" | "disconnected" | "missing-runtime" | "connecting" | "error";
  runtimeInstalled: boolean;
  runtimePath: string | null;
  connected: boolean;
  modelCount: number;
  models: RoderModel[];
  error?: string | null;
};

export type AgentBackendsSnapshot = {
  activeBackend: AgentBackendId;
  backends: Record<AgentBackendId, AgentBackendStatus>;
};

export type BackendSetupPhase =
  | "idle"
  | "checking"
  | "downloading"
  | "extracting"
  | "verifying"
  | "awaiting-browser"
  | "awaiting-code"
  | "submitting-code"
  | "connecting"
  | "completed"
  | "error";

export type BackendSetupState = {
  backend: ExternalAgentBackendId | null;
  phase: BackendSetupPhase;
  message: string;
  authUrl?: string | null;
  downloadBytes?: number;
  downloadTotal?: number | null;
  error?: string | null;
};

export type AntigravityStatus = {
  state: "connected" | "disconnected" | "missing-runtime" | "connecting" | "error";
  runtimeInstalled: boolean;
  runtimePath: string | null;
  connected: boolean;
  modelCount: number;
  error?: string | null;
};

export type AppCommand = {
  command:
    | "newProject"
    | "newThread"
    | "openSettings"
    | "openBrowser"
    | "openFileSearch"
    | "openCommandPalette"
    | "checkForUpdates";
};

export type { AppUpdateStatus } from "@/lib/app-update";

declare global {
  interface Window {
    roderDesktop: {
      platform: NodeJS.Platform;
      homeDir: string;
      hostName: string;
      request: (method: string, params?: unknown) => Promise<unknown>;
      setMinWindowWidth: (width: number) => Promise<void>;
      start: () => Promise<RoderStatus>;
      restart: () => Promise<RoderStatus>;
      configureImageGeneration: (params: { apiKey: string }) => Promise<{ configured: boolean }>;
      status: () => Promise<RoderStatus>;
      appearance: () => Promise<SystemAppearance>;
      openExternal: (url: string) => Promise<void>;
      listWorktrees: (
        context: import("../lib/local-worktrees").LocalWorktreeContext,
      ) => Promise<import("../lib/local-worktrees").LocalWorktreeList>;
      createWorktree: (
        context: import("../lib/local-worktrees").LocalWorktreeContext,
        branch: string,
      ) => Promise<import("../lib/local-worktrees").LocalWorktree>;
      createThreadWorktree: (
        context: import("../lib/local-worktrees").LocalWorktreeContext,
        onProgress: (step: import("../lib/local-worktrees").WorktreeCheckoutStep) => void,
      ) => Promise<import("../lib/local-worktrees").LocalWorktree>;
      removeWorktree: (
        context: import("../lib/local-worktrees").LocalWorktreeContext,
        path: string,
      ) => Promise<Workspace[]>;
      openWorkspaceFolder: (defaultPath?: string) => Promise<string | null>;
      openWorkspaceFolders: (defaultPath?: string) => Promise<string[] | null>;
      projectPickerList: (path: string) => Promise<ProjectPickerListing>;
      projectPickerSearch: (request: ProjectPickerSearchRequest) => Promise<ProjectPickerSearchResult>;
      projectPickerCancelSearch: () => Promise<void>;
      terminalStart: (options?: {
        id?: string;
        cols?: number;
        rows?: number;
        cwd?: string;
        remoteWorkspaceId?: string;
        forceRestart?: boolean;
      }) => Promise<TerminalSnapshot>;
      terminalWrite: (data: string, id?: string) => Promise<void>;
      runMarkdownShellCommand: (command: MarkdownShellCommand) => Promise<MarkdownShellResult>;
      terminalResize: (cols: number, rows: number, id?: string) => Promise<void>;
      terminalStop: (id?: string) => Promise<void>;
      browserToggle: (bounds?: BrowserBounds) => Promise<BrowserSnapshot>;
      browserShow: (bounds: BrowserBounds) => Promise<BrowserSnapshot>;
      browserHide: () => Promise<BrowserSnapshot>;
      browserNavigate: (url: string) => Promise<BrowserSnapshot>;
      browserBack: () => Promise<BrowserSnapshot>;
      browserForward: () => Promise<BrowserSnapshot>;
      browserRefresh: () => Promise<BrowserSnapshot>;
      browserCaptureScreenshot: () => Promise<ResolvedDesktopFile>;
      browserToggleAnnotation: () => Promise<BrowserSnapshot>;
      browserSetBounds: (bounds: BrowserBounds) => Promise<BrowserSnapshot>;
      browserSnapshot: () => Promise<BrowserSnapshot>;
      chromeBridgeStatus: () => Promise<ChromeBridgeStatus>;
      chromeBridgeStart: () => Promise<ChromeBridgeStatus>;
      chromeBridgeStop: () => Promise<ChromeBridgeStatus>;
      chromeBridgeRestart: () => Promise<ChromeBridgeStatus>;
      chromeBridgeOpenExtensionOptions: () => Promise<void>;
      canvasSavePng: (dataUrl: string) => Promise<ResolvedDesktopFile>;
      clipboardSaveImage: (dataUrl: string) => Promise<ResolvedDesktopFile>;
      codexAccount: () => Promise<CodexAccountSnapshot>;
      codexLogin: () => Promise<CodexAccountSnapshot>;
      codexLogout: () => Promise<CodexAccountSnapshot>;
      codexCancelLogin: () => Promise<CodexAccountSnapshot>;
      usageOverview: (request: import("./usage").UsageOverviewRequest) => Promise<import("./usage").UsageOverview>;
      usageSessions: (request: import("./usage").UsageSessionsRequest) => Promise<import("./usage").UsageSessionsPage>;
      usagePlanLimits: (request: import("./usage").PlanLimitsRequest) => Promise<import("./usage").PlanLimits>;
      agentBackendsSnapshot: () => Promise<AgentBackendsSnapshot>;
      agentBackendsSelect: (backend: AgentBackendId) => Promise<AgentBackendsSnapshot>;
      agentBackendsConnect: (
        backend: ExternalAgentBackendId,
        options?: { forceRefresh?: boolean },
      ) => Promise<AgentBackendsSnapshot>;
      agentBackendsLogout: (backend: ExternalAgentBackendId) => Promise<AgentBackendsSnapshot>;
      agentBackendsSetupState: () => Promise<BackendSetupState>;
      agentBackendsStartSetup: (
        backend: ExternalAgentBackendId,
        options?: { forceInstall?: boolean },
      ) => Promise<BackendSetupState>;
      agentBackendsSubmitSetupCode: (code: string) => Promise<BackendSetupState>;
      agentBackendsCancelSetup: () => Promise<BackendSetupState>;
      antigravityStatus: () => Promise<AntigravityStatus>;
      antigravityConnect: (options?: { forceRefresh?: boolean }) => Promise<AntigravityStatus>;
      antigravityLogout: () => Promise<AntigravityStatus>;
      claudeCliStatus: () => Promise<ClaudeCliStatus>;
      onboardingState: () => Promise<OnboardingRecord>;
      onboardingComplete: () => Promise<void>;
      onboardingEnvironment: () => Promise<EnvironmentProvider[]>;
      macComputerUsePermissions: () => Promise<import("../lib/macos-computer-use").MacComputerUsePermissions>;
      openMacFullDiskAccessSettings: () => Promise<void>;
      openMacComputerUseSettings: (
        permission: import("../lib/macos-computer-use").MacComputerUsePermission,
      ) => Promise<void>;
      codexOpenRateLimitHelp: () => Promise<void>;
      extensionsList: () => Promise<ExtensionCatalogSnapshot>;
      extensionsInstallFromFolder: (folderPath: string) => Promise<ExtensionCatalogSnapshot>;
      extensionsInstallFromArchive: (archivePath: string) => Promise<ExtensionCatalogSnapshot>;
      extensionsSelectAndInstallFolder: () => Promise<ExtensionCatalogSnapshot>;
      extensionsSelectAndInstallArchive: () => Promise<ExtensionCatalogSnapshot>;
      extensionsUninstall: (id: string) => Promise<ExtensionCatalogSnapshot>;
      extensionsEnable: (id: string) => Promise<ExtensionCatalogSnapshot>;
      extensionsDisable: (id: string) => Promise<ExtensionCatalogSnapshot>;
      extensionsReload: (id: string) => Promise<ExtensionCatalogSnapshot>;
      extensionsUpdatePreference: (
        id: string,
        key: string,
        value: string | boolean | null,
      ) => Promise<ExtensionCatalogSnapshot>;
      extensionsReadLogs: (id: string) => Promise<string[]>;
      extensionsActivate: (id: string) => Promise<ExtensionCatalogSnapshot>;
      extensionsExecuteCommand: (commandId: string, args?: unknown[]) => Promise<unknown>;
      extensionsExecuteTool: (toolId: string, input?: Record<string, unknown>) => Promise<unknown>;
      extensionsReadPanel: (extensionId: string, panelId: string) => Promise<string>;
      extensionsReadTheme: (extensionId: string, themeId: string) => Promise<ExtensionTheme>;
      appServerEvents: () => Promise<AppServerEvent[]>;
      resolveDroppedFiles: (files: File[]) => ResolvedDesktopFile[];
      onNotification: (callback: (notification: RoderNotification) => void) => () => void;
      onStatus: (callback: (status: RoderStatus) => void) => () => void;
      onStderr: (callback: (message: string) => void) => () => void;
      onAppearance: (callback: (appearance: SystemAppearance) => void) => () => void;
      onAppServerEvent: (callback: (event: AppServerEvent) => void) => () => void;
      onAppCommand: (callback: (command: AppCommand) => void) => () => void;
      onTerminalData: (callback: (payload: { id: string; data: string }) => void) => () => void;
      onChromeBridgeStatus: (callback: (status: ChromeBridgeStatus) => void) => () => void;
      onTerminalExit: (callback: (payload: { id: string; exitCode: number; signal?: number }) => void) => () => void;
      onMcpAuthRequested: (callback: (request: McpAuthWaitRequest) => void) => () => void;
      onMcpOAuthCallback: (
        callback: (payload: { id: string; status: "complete" | "failed"; error?: string }) => void,
      ) => () => void;
      mcpAuthSkip: (id: string) => Promise<void>;
      mcpApiKeySubmit: (id: string, apiKey: string) => Promise<void>;
      mcpOAuthStart: (id: string, url: string) => Promise<void>;
      mcpReadConfig: (configPath: string) => Promise<{ config: unknown; error: string | null }>;
      mcpWriteConfig: (configPath: string, config: unknown) => Promise<{ error: string | null }>;
      appUpdateStatus: () => Promise<AppUpdateStatus>;
      appUpdateCheck: (interactive?: boolean) => Promise<AppUpdateStatus>;
      appUpdateInstall: () => Promise<AppUpdateStatus>;
      onAppUpdateStatus: (callback: (status: AppUpdateStatus) => void) => () => void;
    };
  }
}
