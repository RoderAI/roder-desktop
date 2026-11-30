import type {
  SwarmProgressState,
  SwarmStoreSlice,
  TeamDescriptor,
  TeamMailboxMessage,
  TeamMailboxMessageKind,
  TeamMemberDescriptor,
  TeamMemberStatus,
  TeamTaskDescriptor,
  TeamTaskStatus,
} from "@/types/swarm";
import { normalizedTimestamp } from "@/lib/relative-age";

export type ReduceSwarmNotificationOptions = {
  fallbackThreadId?: string | null;
};

const MAX_MEMBER_DELTA_CHARS = 2000;

export function emptySwarmStoreSlice(): SwarmStoreSlice {
  return {
    swarmTeamsById: {},
    swarmTeamIdsByThread: {},
    swarmMailboxByTeamId: {},
    swarmProgressByThread: {},
  };
}

export function reduceSwarmNotification(
  slice: SwarmStoreSlice,
  method: string,
  params: Record<string, unknown>,
  options?: ReduceSwarmNotificationOptions,
): Partial<SwarmStoreSlice> | null {
  switch (method) {
    case "team/started":
      return reduceTeamStarted(slice, params, options);
    case "team/member/started":
      return reduceTeamMemberStarted(slice, params, options);
    case "team/member/statusChanged":
      return reduceTeamMemberStatusChanged(slice, params, options);
    case "team/member/messageDelta":
      return reduceTeamMemberMessageDelta(slice, params, options);
    case "team/member/completed":
      return reduceTeamMemberCompleted(slice, params, options);
    case "team/cleanupCompleted":
      return reduceTeamCleanupCompleted(slice, params);
    case "agentSwarm/started":
      return reduceAgentSwarmStarted(slice, params, options);
    case "agentSwarm/progress":
      return reduceAgentSwarmProgress(slice, params, options);
    case "agentSwarm/completed":
      return reduceAgentSwarmCompleted(slice, params, options);
    default:
      return null;
  }
}

export function hydrateSwarmTeams(slice: SwarmStoreSlice, teams: readonly TeamDescriptor[]): Partial<SwarmStoreSlice> {
  if (teams.length === 0) {
    return {};
  }

  let nextTeamsById = slice.swarmTeamsById;
  let nextTeamIdsByThread = slice.swarmTeamIdsByThread;
  let changed = false;

  for (const rawTeam of teams) {
    const normalized = normalizeTeamDescriptor(rawTeam);
    if (!normalized) {
      continue;
    }
    const existing = nextTeamsById[normalized.id];
    const merged = mergeTeamDescriptor(existing, normalized, existing?.updatedAt ?? Date.now());
    if (!changed) {
      nextTeamsById = { ...slice.swarmTeamsById };
      nextTeamIdsByThread = { ...slice.swarmTeamIdsByThread };
      changed = true;
    }
    nextTeamsById[merged.id] = merged;
    nextTeamIdsByThread = indexTeamThreads(nextTeamIdsByThread, merged);
  }

  if (!changed) {
    return {};
  }

  return {
    swarmTeamsById: nextTeamsById,
    swarmTeamIdsByThread: nextTeamIdsByThread,
  };
}

export function hydrateSwarmTeamRead(
  slice: SwarmStoreSlice,
  team: TeamDescriptor | null,
  messages: readonly TeamMailboxMessage[],
): Partial<SwarmStoreSlice> {
  const normalizedTeam = team ? normalizeTeamDescriptor(team) : null;
  const normalizedMessages: TeamMailboxMessage[] = [];
  for (const rawMessage of messages) {
    const normalized = normalizeTeamMailboxMessage(rawMessage, normalizedTeam?.id);
    if (normalized) {
      normalizedMessages.push(normalized);
    }
  }

  const teamId = normalizedTeam?.id ?? normalizedMessages[0]?.teamId ?? null;
  if (!normalizedTeam && !teamId) {
    return {};
  }

  const patch: Partial<SwarmStoreSlice> = {};

  if (normalizedTeam) {
    const existing = slice.swarmTeamsById[normalizedTeam.id];
    const merged = mergeTeamDescriptor(existing, normalizedTeam, existing?.updatedAt ?? Date.now());
    patch.swarmTeamsById = {
      ...slice.swarmTeamsById,
      [merged.id]: merged,
    };
    patch.swarmTeamIdsByThread = indexTeamThreads(slice.swarmTeamIdsByThread, merged);
  }

  if (teamId) {
    patch.swarmMailboxByTeamId = {
      ...slice.swarmMailboxByTeamId,
      [teamId]: dedupeAndSortMailbox(normalizedMessages),
    };
  }

  return patch;
}

function reduceTeamStarted(
  slice: SwarmStoreSlice,
  params: Record<string, unknown>,
  options?: ReduceSwarmNotificationOptions,
): Partial<SwarmStoreSlice> | null {
  const rawTeam = readNestedRecord(params, "team") ?? params;
  const at = parseTimestampMs(params.timestamp) ?? Date.now();
  const normalized = normalizeTeamDescriptor(rawTeam, options?.fallbackThreadId ?? null, at);
  if (!normalized) {
    return null;
  }

  const merged = mergeTeamDescriptor(slice.swarmTeamsById[normalized.id], normalized, at);
  return {
    swarmTeamsById: {
      ...slice.swarmTeamsById,
      [merged.id]: merged,
    },
    swarmTeamIdsByThread: indexTeamThreads(slice.swarmTeamIdsByThread, merged),
  };
}

function reduceTeamMemberStarted(
  slice: SwarmStoreSlice,
  params: Record<string, unknown>,
  options?: ReduceSwarmNotificationOptions,
): Partial<SwarmStoreSlice> | null {
  const teamId = stringField(params, "teamId", "team_id");
  const rawMember = readNestedRecord(params, "member");
  if (!teamId || !rawMember) {
    return null;
  }
  const at = parseTimestampMs(params.timestamp) ?? Date.now();
  const member = normalizeTeamMemberDescriptor(rawMember, at);
  if (!member) {
    return null;
  }

  const existingTeam = slice.swarmTeamsById[teamId];
  const leadThreadId =
    existingTeam?.leadThreadId || member.parentThreadId || optionalString(options?.fallbackThreadId) || member.threadId;
  if (!leadThreadId) {
    return null;
  }

  const baseTeam: TeamDescriptor = existingTeam ?? {
    id: teamId,
    leadThreadId,
    members: [],
    tasks: [],
    updatedAt: at,
  };
  const updatedTeam: TeamDescriptor = {
    ...baseTeam,
    leadThreadId: baseTeam.leadThreadId || leadThreadId,
    cleanedUp: false,
    updatedAt: Math.max(baseTeam.updatedAt ?? 0, at),
    members: upsertTeamMember(baseTeam.members, member),
  };

  return {
    swarmTeamsById: {
      ...slice.swarmTeamsById,
      [teamId]: updatedTeam,
    },
    swarmTeamIdsByThread: indexTeamThreads(slice.swarmTeamIdsByThread, updatedTeam),
  };
}

function reduceTeamMemberStatusChanged(
  slice: SwarmStoreSlice,
  params: Record<string, unknown>,
  options?: ReduceSwarmNotificationOptions,
): Partial<SwarmStoreSlice> | null {
  const teamId = stringField(params, "teamId", "team_id");
  const memberId = stringField(params, "memberId", "member_id");
  const status = normalizeTeamMemberStatus(params.status);
  if (!teamId || !memberId || !status) {
    return null;
  }

  const at = parseTimestampMs(params.timestamp) ?? Date.now();
  const team = ensureTeamForMemberEvent(slice, teamId, options?.fallbackThreadId ?? null, at);
  if (!team) {
    return null;
  }

  const existingMember = team.members.find((entry) => entry.id === memberId);
  const nextMember: TeamMemberDescriptor = existingMember
    ? {
        ...existingMember,
        status,
        updatedAt: Math.max(existingMember.updatedAt ?? 0, at),
      }
    : createStubMember(memberId, status, at);

  const updatedTeam: TeamDescriptor = {
    ...team,
    updatedAt: Math.max(team.updatedAt ?? 0, at),
    members: upsertTeamMember(team.members, nextMember),
  };

  return {
    swarmTeamsById: {
      ...slice.swarmTeamsById,
      [teamId]: updatedTeam,
    },
    swarmTeamIdsByThread: indexTeamThreads(slice.swarmTeamIdsByThread, updatedTeam),
  };
}

function reduceTeamMemberMessageDelta(
  slice: SwarmStoreSlice,
  params: Record<string, unknown>,
  options?: ReduceSwarmNotificationOptions,
): Partial<SwarmStoreSlice> | null {
  const teamId = stringField(params, "teamId", "team_id");
  const memberId = stringField(params, "memberId", "member_id");
  const turnId = stringField(params, "turnId", "turn_id");
  const delta = typeof params.delta === "string" ? params.delta : "";
  if (!teamId || !memberId || (!delta && !turnId)) {
    return null;
  }

  const at = parseTimestampMs(params.timestamp) ?? Date.now();
  const team = ensureTeamForMemberEvent(slice, teamId, options?.fallbackThreadId ?? null, at);
  if (!team) {
    return null;
  }

  const existingMember = team.members.find((entry) => entry.id === memberId);
  const isNewTurn = Boolean(existingMember?.currentTurnId && turnId && existingMember.currentTurnId !== turnId);
  const combinedDelta = isNewTurn ? delta : `${existingMember?.latestDeltaText ?? ""}${delta}`;
  const trimmedDelta =
    combinedDelta.length <= MAX_MEMBER_DELTA_CHARS ? combinedDelta : combinedDelta.slice(-MAX_MEMBER_DELTA_CHARS);

  const nextStatus: TeamMemberStatus =
    existingMember && existingMember.status !== "idle" && existingMember.status !== "completed"
      ? existingMember.status
      : "running";

  const nextMember: TeamMemberDescriptor = existingMember
    ? {
        ...existingMember,
        currentTurnId: turnId ?? existingMember.currentTurnId ?? null,
        status: nextStatus,
        latestDeltaText: trimmedDelta || existingMember.latestDeltaText || null,
        updatedAt: Math.max(existingMember.updatedAt ?? 0, at),
      }
    : {
        ...createStubMember(memberId, "running", at),
        currentTurnId: turnId ?? null,
        latestDeltaText: trimmedDelta || null,
      };

  const updatedTeam: TeamDescriptor = {
    ...team,
    updatedAt: Math.max(team.updatedAt ?? 0, at),
    members: upsertTeamMember(team.members, nextMember),
  };

  return {
    swarmTeamsById: {
      ...slice.swarmTeamsById,
      [teamId]: updatedTeam,
    },
    swarmTeamIdsByThread: indexTeamThreads(slice.swarmTeamIdsByThread, updatedTeam),
  };
}

function reduceTeamMemberCompleted(
  slice: SwarmStoreSlice,
  params: Record<string, unknown>,
  options?: ReduceSwarmNotificationOptions,
): Partial<SwarmStoreSlice> | null {
  const teamId = stringField(params, "teamId", "team_id");
  const memberId = stringField(params, "memberId", "member_id");
  if (!teamId || !memberId) {
    return null;
  }

  const at = parseTimestampMs(params.timestamp) ?? Date.now();
  const team = ensureTeamForMemberEvent(slice, teamId, options?.fallbackThreadId ?? null, at);
  if (!team) {
    return null;
  }

  const finalMessage = stringField(params, "finalMessage", "final_message");
  const error = stringField(params, "error", "terminal_error") ?? optionalString(params.terminalError);
  const status = normalizeTeamMemberStatus(params.status) ?? (error ? "failed" : "completed");

  const existingMember = team.members.find((entry) => entry.id === memberId);
  const nextMember: TeamMemberDescriptor = existingMember
    ? {
        ...existingMember,
        status,
        currentTurnId: null,
        finalMessage: finalMessage ?? existingMember.finalMessage ?? null,
        terminalError: error ?? existingMember.terminalError ?? null,
        updatedAt: Math.max(existingMember.updatedAt ?? 0, at),
      }
    : {
        ...createStubMember(memberId, status, at),
        currentTurnId: null,
        finalMessage: finalMessage ?? null,
        terminalError: error ?? null,
      };

  const updatedTeam: TeamDescriptor = {
    ...team,
    updatedAt: Math.max(team.updatedAt ?? 0, at),
    members: upsertTeamMember(team.members, nextMember),
  };

  return {
    swarmTeamsById: {
      ...slice.swarmTeamsById,
      [teamId]: updatedTeam,
    },
    swarmTeamIdsByThread: indexTeamThreads(slice.swarmTeamIdsByThread, updatedTeam),
  };
}

function reduceTeamCleanupCompleted(
  slice: SwarmStoreSlice,
  params: Record<string, unknown>,
): Partial<SwarmStoreSlice> | null {
  const teamId = stringField(params, "teamId", "team_id");
  if (!teamId) {
    return null;
  }
  const existingTeam = slice.swarmTeamsById[teamId];
  if (!existingTeam) {
    return null;
  }
  const at = parseTimestampMs(params.timestamp) ?? Date.now();
  const updatedMembers = existingTeam.members.map((member) => {
    if (member.status === "running" || member.status === "idle" || member.status === "blocked") {
      return {
        ...member,
        status: "closed" as const,
        currentTurnId: null,
        updatedAt: Math.max(member.updatedAt ?? 0, at),
      };
    }
    return member;
  });

  const updatedTeam: TeamDescriptor = {
    ...existingTeam,
    cleanedUp: true,
    updatedAt: Math.max(existingTeam.updatedAt ?? 0, at),
    members: updatedMembers,
  };

  return {
    swarmTeamsById: {
      ...slice.swarmTeamsById,
      [teamId]: updatedTeam,
    },
  };
}

function reduceAgentSwarmStarted(
  slice: SwarmStoreSlice,
  params: Record<string, unknown>,
  options?: ReduceSwarmNotificationOptions,
): Partial<SwarmStoreSlice> | null {
  const threadId = stringField(params, "threadId", "thread_id") ?? optionalString(options?.fallbackThreadId);
  const toolId = stringField(params, "toolId", "tool_id");
  if (!threadId || !toolId) {
    return null;
  }
  const turnId = stringField(params, "turnId", "turn_id") ?? "";
  const total = nonNegativeNumberField(params, "childCount", "child_count") ?? nonNegativeNumber(params.total) ?? 0;
  const at = parseTimestampMs(params.timestamp) ?? Date.now();

  const existingList = slice.swarmProgressByThread[threadId] ?? [];
  const nextEntry: SwarmProgressState = {
    toolId,
    threadId,
    turnId,
    total,
    completed: 0,
    failed: 0,
    aborted: 0,
    active: true,
    updatedAt: at,
  };

  return {
    swarmProgressByThread: {
      ...slice.swarmProgressByThread,
      [threadId]: upsertProgress(existingList, nextEntry),
    },
  };
}

function reduceAgentSwarmProgress(
  slice: SwarmStoreSlice,
  params: Record<string, unknown>,
  options?: ReduceSwarmNotificationOptions,
): Partial<SwarmStoreSlice> | null {
  const threadId = stringField(params, "threadId", "thread_id") ?? optionalString(options?.fallbackThreadId);
  const toolId = stringField(params, "toolId", "tool_id");
  if (!threadId || !toolId) {
    return null;
  }
  const turnId = stringField(params, "turnId", "turn_id") ?? "";
  const snapshot = readNestedRecord(params, "snapshot") ?? params;
  const at = parseTimestampMs(params.timestamp) ?? Date.now();

  const existingList = slice.swarmProgressByThread[threadId] ?? [];
  const previous = existingList.find((entry) => entry.toolId === toolId);

  const completed = nonNegativeNumber(snapshot.completed) ?? previous?.completed ?? 0;
  const failed = nonNegativeNumber(snapshot.failed) ?? previous?.failed ?? 0;
  const aborted = nonNegativeNumber(snapshot.aborted) ?? previous?.aborted ?? 0;
  const total = Math.max(nonNegativeNumber(snapshot.total) ?? previous?.total ?? 0, completed + failed + aborted);

  const nextEntry: SwarmProgressState = {
    toolId,
    threadId,
    turnId: turnId || previous?.turnId || "",
    total,
    completed,
    failed,
    aborted,
    active: true,
    updatedAt: Math.max(previous?.updatedAt ?? 0, at),
  };

  return {
    swarmProgressByThread: {
      ...slice.swarmProgressByThread,
      [threadId]: upsertProgress(existingList, nextEntry),
    },
  };
}

function reduceAgentSwarmCompleted(
  slice: SwarmStoreSlice,
  params: Record<string, unknown>,
  options?: ReduceSwarmNotificationOptions,
): Partial<SwarmStoreSlice> | null {
  const threadId = stringField(params, "threadId", "thread_id") ?? optionalString(options?.fallbackThreadId);
  const toolId = stringField(params, "toolId", "tool_id");
  if (!threadId || !toolId) {
    return null;
  }
  const turnId = stringField(params, "turnId", "turn_id") ?? "";
  const snapshot = readNestedRecord(params, "snapshot") ?? params;
  const at = parseTimestampMs(params.timestamp) ?? Date.now();

  const existingList = slice.swarmProgressByThread[threadId] ?? [];
  const previous = existingList.find((entry) => entry.toolId === toolId);

  const completed = nonNegativeNumber(snapshot.completed) ?? previous?.completed ?? 0;
  const failed = nonNegativeNumber(snapshot.failed) ?? previous?.failed ?? 0;
  const aborted = nonNegativeNumber(snapshot.aborted) ?? previous?.aborted ?? 0;
  const total = Math.max(nonNegativeNumber(snapshot.total) ?? previous?.total ?? 0, completed + failed + aborted);

  const nextEntry: SwarmProgressState = {
    toolId,
    threadId,
    turnId: turnId || previous?.turnId || "",
    total,
    completed,
    failed,
    aborted,
    active: false,
    updatedAt: Math.max(previous?.updatedAt ?? 0, at),
  };

  return {
    swarmProgressByThread: {
      ...slice.swarmProgressByThread,
      [threadId]: upsertProgress(existingList, nextEntry),
    },
  };
}

function normalizeTeamDescriptor(
  value: unknown,
  fallbackThreadId: string | null = null,
  at?: number,
): TeamDescriptor | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = stringField(value, "id", "team_id") ?? optionalString(value.teamId);
  const leadThreadId = stringField(value, "leadThreadId", "lead_thread_id") ?? optionalString(fallbackThreadId);
  if (!id || !leadThreadId) {
    return null;
  }

  const rawMembers = Array.isArray(value.members) ? value.members : [];
  const members: TeamMemberDescriptor[] = [];
  for (const rawMember of rawMembers) {
    const member = normalizeTeamMemberDescriptor(rawMember, at);
    if (member) {
      members.push(member);
    }
  }

  const rawTasks = Array.isArray(value.tasks) ? value.tasks : [];
  const tasks: TeamTaskDescriptor[] = [];
  for (const rawTask of rawTasks) {
    const task = normalizeTeamTaskDescriptor(rawTask);
    if (task) {
      tasks.push(task);
    }
  }

  const displayMode = stringField(value, "displayMode", "display_mode");
  const updatedAt = parseTimestampMs(value.updatedAt ?? value.updated_at) ?? at;

  return {
    id,
    leadThreadId,
    ...(displayMode ? { displayMode } : {}),
    members,
    tasks,
    ...(typeof value.cleanedUp === "boolean" ? { cleanedUp: value.cleanedUp } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

function normalizeTeamMemberDescriptor(value: unknown, at?: number): TeamMemberDescriptor | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = stringField(value, "id", "member_id");
  if (!id) {
    return null;
  }
  const role = optionalString(value.role) ?? (id === "lead" ? "lead" : "teammate");
  const name = optionalString(value.name) ?? (id === "lead" ? "Lead" : id);
  const threadId = stringField(value, "threadId", "thread_id") ?? "";
  const status = normalizeTeamMemberStatus(value.status) ?? "idle";
  const updatedAt = parseTimestampMs(value.updatedAt ?? value.updated_at) ?? at;

  return {
    id,
    role,
    name,
    taskName: stringField(value, "taskName", "task_name"),
    agentPath: stringField(value, "agentPath", "agent_path"),
    threadId,
    parentThreadId: stringField(value, "parentThreadId", "parent_thread_id"),
    currentTurnId: stringField(value, "currentTurnId", "current_turn_id"),
    modelProvider: stringField(value, "modelProvider", "model_provider"),
    model: optionalString(value.model),
    policyMode: stringField(value, "policyMode", "policy_mode"),
    status,
    finalMessage: stringField(value, "finalMessage", "final_message"),
    terminalError: stringField(value, "terminalError", "terminal_error"),
    paneId: stringField(value, "paneId", "pane_id"),
    ...(optionalString(value.latestDeltaText) ? { latestDeltaText: optionalString(value.latestDeltaText) } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

function normalizeTeamTaskDescriptor(value: unknown): TeamTaskDescriptor | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = optionalString(value.id);
  const title = optionalString(value.title);
  if (!id || !title) {
    return null;
  }
  const status = normalizeTeamTaskStatus(value.status) ?? "pending";
  return {
    id,
    title,
    status,
    assigneeMemberId: stringField(value, "assigneeMemberId", "assignee_member_id"),
  };
}

function normalizeTeamMailboxMessage(value: unknown, fallbackTeamId?: string): TeamMailboxMessage | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = optionalString(value.id);
  const teamId = stringField(value, "teamId", "team_id") ?? optionalString(fallbackTeamId);
  const toMemberId = stringField(value, "toMemberId", "to_member_id");
  const text = typeof value.text === "string" ? value.text : null;
  if (!id || !teamId || !toMemberId || text === null) {
    return null;
  }
  const kind = normalizeMailboxKind(value.kind) ?? "MESSAGE";
  const timestamp = optionalString(value.timestamp) ?? new Date(0).toISOString();

  return {
    id,
    teamId,
    fromMemberId: stringField(value, "fromMemberId", "from_member_id"),
    toMemberId,
    kind,
    text,
    delivered: Boolean(value.delivered),
    timestamp,
  };
}

function mergeTeamDescriptor(
  existing: TeamDescriptor | undefined,
  incoming: TeamDescriptor,
  at: number,
): TeamDescriptor {
  if (!existing) {
    return {
      ...incoming,
      updatedAt: incoming.updatedAt ?? at,
    };
  }

  const existingById = new Map(existing.members.map((member) => [member.id, member]));
  const mergedMembers: TeamMemberDescriptor[] = [];
  const seen = new Set<string>();

  for (const incomingMember of incoming.members) {
    seen.add(incomingMember.id);
    const prev = existingById.get(incomingMember.id);
    mergedMembers.push(mergeTeamMember(prev, incomingMember, at));
  }

  // Retain members learned from live notifications if a stale snapshot omitted them.
  for (const prev of existing.members) {
    if (!seen.has(prev.id)) {
      mergedMembers.push(prev);
    }
  }

  return {
    ...existing,
    ...incoming,
    displayMode: incoming.displayMode ?? existing.displayMode,
    members: mergedMembers,
    tasks: incoming.tasks.length > 0 ? incoming.tasks : existing.tasks,
    cleanedUp: incoming.cleanedUp ?? existing.cleanedUp,
    updatedAt: Math.max(existing.updatedAt ?? 0, incoming.updatedAt ?? at),
  };
}

function mergeTeamMember(
  existing: TeamMemberDescriptor | undefined,
  incoming: TeamMemberDescriptor,
  at: number,
): TeamMemberDescriptor {
  if (!existing) {
    return {
      ...incoming,
      updatedAt: incoming.updatedAt ?? at,
    };
  }
  return {
    ...existing,
    ...incoming,
    taskName: incoming.taskName ?? existing.taskName ?? null,
    agentPath: incoming.agentPath ?? existing.agentPath ?? null,
    threadId: incoming.threadId || existing.threadId,
    parentThreadId: incoming.parentThreadId ?? existing.parentThreadId ?? null,
    modelProvider: incoming.modelProvider ?? existing.modelProvider ?? null,
    model: incoming.model ?? existing.model ?? null,
    policyMode: incoming.policyMode ?? existing.policyMode ?? null,
    finalMessage: incoming.finalMessage ?? existing.finalMessage ?? null,
    terminalError: incoming.terminalError ?? existing.terminalError ?? null,
    paneId: incoming.paneId ?? existing.paneId ?? null,
    latestDeltaText: incoming.latestDeltaText ?? existing.latestDeltaText ?? null,
    updatedAt: Math.max(existing.updatedAt ?? 0, incoming.updatedAt ?? at),
  };
}

function upsertTeamMember(
  members: readonly TeamMemberDescriptor[],
  next: TeamMemberDescriptor,
): TeamMemberDescriptor[] {
  const index = members.findIndex((member) => member.id === next.id);
  if (index === -1) {
    return [...members, next];
  }
  const copy = [...members];
  copy[index] = next;
  return copy;
}

function upsertProgress(existing: readonly SwarmProgressState[], next: SwarmProgressState): SwarmProgressState[] {
  const index = existing.findIndex((entry) => entry.toolId === next.toolId);
  if (index === -1) {
    return [...existing, next];
  }
  const copy = [...existing];
  copy[index] = next;
  return copy;
}

function ensureTeamForMemberEvent(
  slice: SwarmStoreSlice,
  teamId: string,
  fallbackThreadId: string | null,
  at: number,
): TeamDescriptor | null {
  const existing = slice.swarmTeamsById[teamId];
  if (existing) {
    return existing;
  }
  const leadThreadId = optionalString(fallbackThreadId);
  if (!leadThreadId) {
    return null;
  }
  return {
    id: teamId,
    leadThreadId,
    members: [],
    tasks: [],
    updatedAt: at,
  };
}

function createStubMember(id: string, status: TeamMemberStatus, at: number): TeamMemberDescriptor {
  const isLead = id === "lead";
  return {
    id,
    role: isLead ? "lead" : "teammate",
    name: isLead ? "Lead" : id,
    threadId: "",
    status,
    updatedAt: at,
  };
}

function indexTeamThreads(teamIdsByThread: Record<string, string[]>, team: TeamDescriptor): Record<string, string[]> {
  const threadIds = new Set<string>();
  if (team.leadThreadId) {
    threadIds.add(team.leadThreadId);
  }
  for (const member of team.members) {
    if (member.parentThreadId) {
      threadIds.add(member.parentThreadId);
    }
    if (member.threadId) {
      threadIds.add(member.threadId);
    }
  }

  let next = teamIdsByThread;
  let cloned = false;
  for (const threadId of threadIds) {
    const current = next[threadId];
    if (current?.includes(team.id)) {
      continue;
    }
    if (!cloned) {
      next = { ...teamIdsByThread };
      cloned = true;
    }
    next[threadId] = current ? [...current, team.id] : [team.id];
  }
  return next;
}

function dedupeAndSortMailbox(messages: readonly TeamMailboxMessage[]): TeamMailboxMessage[] {
  const byId = new Map<string, TeamMailboxMessage>();
  for (const message of messages) {
    byId.set(message.id, message);
  }
  return [...byId.values()].toSorted((left, right) => {
    const leftTs = parseTimestampMs(left.timestamp) ?? 0;
    const rightTs = parseTimestampMs(right.timestamp) ?? 0;
    if (leftTs !== rightTs) {
      return leftTs - rightTs;
    }
    return left.id.localeCompare(right.id);
  });
}

function normalizeTeamMemberStatus(value: unknown): TeamMemberStatus | null {
  if (typeof value !== "string") {
    return null;
  }
  switch (value) {
    case "idle":
    case "running":
    case "blocked":
    case "completed":
    case "failed":
    case "interrupted":
    case "closed":
      return value;
    case "cancelled":
      return "interrupted";
    default:
      return null;
  }
}

function normalizeTeamTaskStatus(value: unknown): TeamTaskStatus | null {
  if (typeof value !== "string") {
    return null;
  }
  switch (value) {
    case "pending":
    case "in_progress":
    case "completed":
    case "failed":
      return value;
    default:
      return null;
  }
}

function normalizeMailboxKind(value: unknown): TeamMailboxMessageKind | null {
  if (typeof value !== "string") {
    return null;
  }
  switch (value.toUpperCase()) {
    case "MESSAGE":
      return "MESSAGE";
    case "NEW_TASK":
      return "NEW_TASK";
    case "FINAL_ANSWER":
      return "FINAL_ANSWER";
    default:
      return null;
  }
}

function parseTimestampMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return normalizedTimestamp(value);
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function readNestedRecord(value: Record<string, unknown>, key: string): Record<string, unknown> | null {
  const nested = value[key];
  return isRecord(nested) ? nested : null;
}

function stringField(value: Record<string, unknown>, camel: string, snake: string): string | null {
  return optionalString(value[camel]) ?? optionalString(value[snake]);
}

function nonNegativeNumberField(value: Record<string, unknown>, camel: string, snake: string): number | null {
  return nonNegativeNumber(value[camel]) ?? nonNegativeNumber(value[snake]);
}

function nonNegativeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
