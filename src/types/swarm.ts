import type { SubagentDestination, SubagentTraceView } from "@/types/roder";

export type SwarmTabId = "overview" | "board" | "issues" | "owners";

export type SwarmOwnerStatus =
  | "running"
  | "queued"
  | "waiting_for_approval"
  | "blocked"
  | "idle"
  | "completed"
  | "failed"
  | "cancelled";

export type SwarmOwnerRole = "coordinator" | "worker";

export type SwarmOwnerSource = "team" | "native_trace" | "orchestrator";

export type SwarmIssueStatus = "blocked" | "in_progress" | "open" | "completed" | "failed";

export type SwarmIssueSource = "board_work" | "team_task" | "task_ledger" | "agent_swarm" | "delegation";

export type SwarmBoardEntryKind = "task" | "message" | "handoff" | "claim" | "final_answer" | "lifecycle";

export type SwarmBoardEntrySource = "board_post" | "team_mailbox" | "tool_dispatch" | "subagent_message" | "lifecycle";

export type SwarmMode = "team" | "fanout" | "orchestrator" | "mixed" | "none";

export type TokenUsageSummary = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedPromptTokens?: number;
  cacheCreationPromptTokens?: number;
};

// Raw Roder app-server team protocol DTOs (camelCase fields; enums snake_case except mailbox kind).
export type TeamDisplayMode = "auto" | "in_process" | "tmux" | "iterm2" | (string & {});

export type TeamMemberRole = "lead" | "teammate" | (string & {});

export type TeamMemberStatus = "idle" | "running" | "blocked" | "completed" | "failed" | "interrupted" | "closed";

export type TeamMemberDescriptor = {
  id: string;
  role: TeamMemberRole;
  name: string;
  taskName?: string | null;
  agentPath?: string | null;
  threadId: string;
  parentThreadId?: string | null;
  currentTurnId?: string | null;
  modelProvider?: string | null;
  model?: string | null;
  policyMode?: string | null;
  status: TeamMemberStatus;
  finalMessage?: string | null;
  terminalError?: string | null;
  paneId?: string | null;
  /** Client-side timestamp (epoch ms) of the latest update for this member. */
  updatedAt?: number;
  /** Client-side rolling activity text accumulated from message deltas. */
  latestDeltaText?: string | null;
};

export type TeamTaskStatus = "pending" | "in_progress" | "completed" | "failed";

export type TeamTaskDescriptor = {
  id: string;
  title: string;
  status: TeamTaskStatus;
  assigneeMemberId?: string | null;
};

export type TeamDescriptor = {
  id: string;
  leadThreadId: string;
  displayMode?: TeamDisplayMode;
  members: TeamMemberDescriptor[];
  tasks: TeamTaskDescriptor[];
  /** Set when team/cleanupCompleted arrives. */
  cleanedUp?: boolean;
  /** Client-side timestamp (epoch ms) of the latest update for this team. */
  updatedAt?: number;
};

export type TeamMailboxMessageKind = "MESSAGE" | "NEW_TASK" | "FINAL_ANSWER";

export type TeamMailboxMessage = {
  id: string;
  teamId: string;
  fromMemberId: string | null;
  toMemberId: string;
  kind: TeamMailboxMessageKind;
  text: string;
  delivered: boolean;
  timestamp: string;
};

export type TeamListResult = {
  data: TeamDescriptor[];
  nextCursor: string | null;
};

export type TeamReadResult = {
  team: TeamDescriptor | null;
  messages: TeamMailboxMessage[];
};

export type TeamMemberMessageResult = {
  turnId: string;
};

export type TeamMemberInterruptResult = {
  interrupted: boolean;
  turnId: string | null;
};

export type TeamMemberFocusResult = {
  focusedMemberId: string;
};

export type SwarmProgressState = {
  toolId: string;
  threadId: string;
  turnId: string;
  total: number;
  completed: number;
  failed: number;
  aborted: number;
  active: boolean;
  updatedAt: number;
};

export type SwarmStoreSlice = {
  swarmTeamsById: Record<string, TeamDescriptor>;
  swarmTeamIdsByThread: Record<string, string[]>;
  swarmMailboxByTeamId: Record<string, TeamMailboxMessage[]>;
  swarmProgressByThread: Record<string, SwarmProgressState[]>;
};

// Canonical view-model types consumed by Swarm UI tabs.
export type SwarmOwner = {
  id: string;
  handle: string;
  name: string;
  role: SwarmOwnerRole;
  roleLabel: string;
  status: SwarmOwnerStatus;
  source: SwarmOwnerSource;
  teamId?: string;
  memberId?: string;
  traceId?: string;
  childThreadId?: string;
  parentOwnerId?: string | null;
  agentPath?: string;
  taskName?: string;
  model?: string;
  lane?: string;
  destination?: SubagentDestination;
  elapsedMs?: number;
  usage?: TokenUsageSummary;
  latestActivity?: string;
  errorSummary?: string;
  updatedAt: number;
  issueCount: number;
  activeIssueCount: number;
  trace?: SubagentTraceView;
  canMessage?: boolean;
  canInterrupt?: boolean;
};

export type SwarmIssue = {
  id: string;
  key: string;
  title: string;
  description?: string;
  evidence?: string;
  status: SwarmIssueStatus;
  source: SwarmIssueSource;
  ownerId?: string | null;
  ownerHandle?: string | null;
  ownerName?: string | null;
  channel?: string;
  childThreadId?: string;
  traceId?: string;
  updatedAt: number;
  postId?: string;
};

export type SwarmBoardEntry = {
  id: string;
  seq: number;
  kind: SwarmBoardEntryKind;
  channel?: string;
  fromOwnerId?: string | null;
  fromHandle: string;
  toOwnerIds: string[];
  toHandles: string[];
  text: string;
  timestamp: number;
  replyToId?: string | null;
  delivered?: boolean;
  workStatus?: "open" | "claimed" | "completed" | null;
  workOwnerHandle?: string | null;
  workEvidence?: string | null;
  postId?: string;
  source: SwarmBoardEntrySource;
};

export type SwarmOverviewCounts = {
  ownersTotal: number;
  ownersActive: number;
  issuesTotal: number;
  issuesOpen: number;
  issuesInProgress: number;
  issuesBlocked: number;
  issuesCompleted: number;
  issuesFailed: number;
  boardTotal: number;
  attentionCount: number;
};

export type SwarmSnapshot = {
  threadId: string;
  title: string;
  subtitle?: string;
  isLive: boolean;
  hasSwarmData: boolean;
  mode: SwarmMode;
  teamId?: string;
  channels: string[];
  owners: SwarmOwner[];
  issues: SwarmIssue[];
  board: SwarmBoardEntry[];
  progress: SwarmProgressState | null;
  counts: SwarmOverviewCounts;
};
