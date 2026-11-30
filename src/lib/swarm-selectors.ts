import type { RoderThread, SubagentLifecycleEvent, SubagentTraceStatus, SubagentTraceView } from "@/types/roder";
import type {
  SwarmBoardEntry,
  SwarmBoardEntrySource,
  SwarmIssue,
  SwarmIssueSource,
  SwarmIssueStatus,
  SwarmMode,
  SwarmOverviewCounts,
  SwarmOwner,
  SwarmOwnerRole,
  SwarmOwnerSource,
  SwarmOwnerStatus,
  SwarmProgressState,
  SwarmSnapshot,
  TeamDescriptor,
  TeamMailboxMessage,
  TeamMemberDescriptor,
  TokenUsageSummary,
} from "@/types/swarm";
import { mergeThreadSubagentTraces } from "@/lib/orchestrator-subagents";
import { normalizedTimestamp } from "@/lib/relative-age";
import { subagentDisplayName } from "@/lib/subagent-messages";
import { teamTraceId } from "@/lib/subagent-traces";
import {
  boardActionToEntryKind,
  compactSnippet,
  extractMentionHandles,
  firstLineTitle,
  firstString,
  formatBoardActionText,
  humanizeDisplayName,
  isBoardNotificationEcho,
  isTeamLeadMember,
  lastPathSegment,
  mapBoardWorkStatusToIssueStatus,
  mapFanoutOutcomeToIssueStatus,
  mapMailboxKindToBoardKind,
  mapOwnerStatusToIssueStatus,
  mapTeamMemberStatusToOwnerStatus,
  mapTeamTaskStatus,
  normalizeHandle,
  normalizeMemberRefToHandle,
  normalizeTextForDedupe,
  parentAgentPath,
  parseDateMs,
  parseTokenUsageSummary,
  shouldAdvanceBoardWork,
  splitTeamMemberName,
  stripFinalAnswerHeader,
  type BoardWorkState,
  type ParsedBoardPost,
} from "@/lib/swarm-parsers";
import {
  collectThreadsToScan,
  scanSwarmThreads,
  type SwarmScanContext,
  type SyntheticOwnerOptions,
} from "@/lib/swarm-thread-scan";

export type SelectThreadSwarmSnapshotInput = {
  threadId: string;
  thread?: RoderThread | null;
  /** Loaded thread details keyed by threadId (e.g. store.threadDetails) for scanning child teammate threads. */
  childThreadsById?: Record<string, RoderThread | undefined>;
  /** Native traces for this thread (from store.subagentTracesByThread[threadId]). */
  nativeTraces?: readonly SubagentTraceView[];
  /** Lifecycle milestones for this thread (from store.subagentLifecycleByThread[threadId]). */
  lifecycleEvents?: readonly SubagentLifecycleEvent[];
  /** Teams indexed by teamId (from store.swarmTeamsById). */
  swarmTeamsById?: Record<string, TeamDescriptor>;
  /** Team IDs indexed by threadId (from store.swarmTeamIdsByThread). */
  swarmTeamIdsByThread?: Record<string, string[]>;
  /** Persisted mailbox messages indexed by teamId (from store.swarmMailboxByTeamId). */
  swarmMailboxByTeamId?: Record<string, TeamMailboxMessage[]>;
  /** Live or completed agent_swarm progress entries for this thread (from store.swarmProgressByThread[threadId]). */
  swarmProgress?: readonly SwarmProgressState[];
  /** True when the active backend supports team/member/message & team/member/interrupt RPCs. */
  supportsTeamControls?: boolean;
};

type SwarmContext = SwarmScanContext & {
  ownerById: Map<string, SwarmOwner>;
  ownerByMemberKey: Map<string, SwarmOwner>;
  ownerByMemberId: Map<string, SwarmOwner>;
  ownerByAgentPath: Map<string, SwarmOwner>;
  ownerByHandle: Map<string, SwarmOwner>;
  ownerByTraceId: Map<string, SwarmOwner>;
  ownerByConversationId: Map<string, SwarmOwner>;
  mailboxTaskTextByMemberId: Map<string, string>;
  synthesizedProgress: SwarmProgressState | null;
};

type ReconciledBoardPostState = {
  post: ParsedBoardPost;
  latestWork: BoardWorkState | null;
  updatedAt: number;
  hadExplicitMutatingEntry: boolean;
};

const ACTIVE_OWNER_STATUSES = new Set<SwarmOwnerStatus>(["running", "queued", "waiting_for_approval", "blocked"]);
const LIVE_OWNER_STATUSES = new Set<SwarmOwnerStatus>(["running", "queued", "waiting_for_approval"]);
const ATTENTION_OWNER_STATUSES = new Set<SwarmOwnerStatus>(["waiting_for_approval", "blocked", "failed"]);
const ACTIVE_ISSUE_STATUSES = new Set<SwarmIssueStatus>(["open", "in_progress", "blocked"]);

export function selectThreadSwarmSnapshot(input: SelectThreadSwarmSnapshotInput): SwarmSnapshot {
  const { threadId } = input;
  const thread = input.thread ?? input.childThreadsById?.[threadId] ?? null;
  const threadUpdatedAt = normalizedTimestamp(thread?.updatedAt ?? thread?.createdAt ?? 0);
  const supportsTeamControls = Boolean(input.supportsTeamControls);

  const matchedTeams = resolveMatchedTeams(threadId, input.swarmTeamsById, input.swarmTeamIdsByThread);
  const primaryTeam = matchedTeams[0] ?? null;
  const nativeTraces = input.nativeTraces ?? [];
  const mergedTraces = mergeThreadSubagentTraces(nativeTraces, thread ?? undefined);
  const lifecycleEvents = input.lifecycleEvents ?? [];

  const ctx = createSwarmContext(threadId, matchedTeams.length > 0, (input.swarmProgress?.length ?? 0) > 0);

  ingestNativeTeams(ctx, matchedTeams, threadUpdatedAt, supportsTeamControls);

  const threadsToScan = collectThreadsToScan(threadId, thread, matchedTeams, nativeTraces, input.childThreadsById);
  scanSwarmThreads(ctx, threadsToScan);

  const boardPostStates = reconcileBoardObservations(ctx, primaryTeam?.id);
  const mailboxFingerprints = ingestTeamMailboxes(
    ctx,
    matchedTeams,
    input.swarmMailboxByTeamId,
    boardPostStates,
    threadUpdatedAt,
  );

  mergeSubagentTraces(ctx, mergedTraces, input.childThreadsById, threadUpdatedAt);
  ingestFanoutIssues(ctx);
  ensureSyntheticCoordinator(ctx, thread, threadUpdatedAt);
  ingestTaskLedgers(ctx);
  ingestLifecycleEvents(ctx, lifecycleEvents);
  ensureWorkerDelegationIssues(ctx);

  const board = finalizeBoardEntries(ctx, primaryTeam?.id, mailboxFingerprints);
  const { issues, sortedOwners, counts } = finalizeIssuesAndCounts(ctx, primaryTeam?.id, board.length);

  const progress = pickPrimaryProgress(input.swarmProgress, ctx.synthesizedProgress);
  const hasSwarmData = hasAnySwarmSignal(ctx);
  const isLive = Boolean(
    progress?.active ||
    sortedOwners.some((owner) => owner.role === "worker" && LIVE_OWNER_STATUSES.has(owner.status)) ||
    (primaryTeam && !primaryTeam.cleanedUp && sortedOwners.some((owner) => owner.status === "running")),
  );
  const mode = computeSwarmMode(ctx.hasTeamSignal, ctx.hasFanoutSignal, ctx.hasOrchestratorSignal, hasSwarmData);
  const title = resolveSwarmTitle(ctx.explicitSwarmTitle, ctx.fanoutDescription, thread);
  const subtitle = resolveSwarmSubtitle(ctx.fanoutSummary, primaryTeam, mode, sortedOwners.length, issues.length);
  const channels = [...ctx.channelSet].toSorted((left, right) => left.localeCompare(right));

  return {
    threadId,
    title,
    ...(subtitle ? { subtitle } : {}),
    isLive,
    hasSwarmData,
    mode,
    ...(primaryTeam ? { teamId: primaryTeam.id } : {}),
    channels,
    owners: sortedOwners,
    issues,
    board,
    progress,
    counts,
  };
}

function createSwarmContext(threadId: string, hasTeamSignal: boolean, hasFanoutSignal: boolean): SwarmContext {
  const owners: SwarmOwner[] = [];
  const ownerById = new Map<string, SwarmOwner>();
  const ownerByMemberKey = new Map<string, SwarmOwner>();
  const ownerByMemberId = new Map<string, SwarmOwner>();
  const ownerByThreadId = new Map<string, SwarmOwner>();
  const ownerByAgentPath = new Map<string, SwarmOwner>();
  const ownerByHandle = new Map<string, SwarmOwner>();
  const ownerByTraceId = new Map<string, SwarmOwner>();
  const ownerByConversationId = new Map<string, SwarmOwner>();
  const usedHandles = new Set<string>();
  let orderCounter = 0;

  const ctx: SwarmContext = {
    threadId,
    coordinatorOwner: undefined,
    owners,
    ownerById,
    ownerByMemberKey,
    ownerByMemberId,
    ownerByThreadId,
    ownerByAgentPath,
    ownerByHandle,
    ownerByTraceId,
    ownerByConversationId,
    teamMemberThreadToOwner: new Map(),
    rawIssues: [],
    rawBoard: [],
    channelSet: new Set(),
    boardObservations: [],
    shardedOrchestratorTraceIds: new Set(),
    latestLedgerByThread: new Map(),
    fanoutCalls: [],
    orchestratorDelegationsByOwnerId: new Map(),
    mailboxTaskTextByMemberId: new Map(),
    explicitSwarmTitle: undefined,
    fanoutDescription: undefined,
    fanoutSummary: undefined,
    synthesizedProgress: null,
    hasTeamSignal,
    hasFanoutSignal,
    hasOrchestratorSignal: false,
    hasTaskLedgerSignal: false,
    nextOrder: () => {
      orderCounter += 1;
      return orderCounter;
    },
    registerOwner: (owner, aliases) => {
      const existing = ownerById.get(owner.id);
      if (existing) {
        return existing;
      }
      owners.push(owner);
      ownerById.set(owner.id, owner);
      usedHandles.add(owner.handle);
      if (!ownerByHandle.has(owner.handle)) {
        ownerByHandle.set(owner.handle, owner);
      }
      if (owner.role === "coordinator" && !ctx.coordinatorOwner) {
        ctx.coordinatorOwner = owner;
      }
      if (owner.memberId) {
        if (aliases?.memberKey) {
          ownerByMemberKey.set(aliases.memberKey, owner);
        }
        if (!ownerByMemberId.has(owner.memberId)) {
          ownerByMemberId.set(owner.memberId, owner);
        }
      }
      if (owner.childThreadId) {
        ownerByThreadId.set(owner.childThreadId, owner);
      }
      if (owner.agentPath) {
        ownerByAgentPath.set(owner.agentPath, owner);
      }
      if (owner.traceId) {
        ownerByTraceId.set(owner.traceId, owner);
      }
      if (aliases?.conversationId) {
        ownerByConversationId.set(aliases.conversationId, owner);
      }
      return owner;
    },
    allocateHandle: (candidate, isCoordinator = false) => {
      if (isCoordinator) {
        return "coordinator";
      }
      const base = normalizeHandle(candidate) || "worker";
      if (!usedHandles.has(base)) {
        return base;
      }
      let suffix = 2;
      while (usedHandles.has(`${base}-${suffix}`)) {
        suffix += 1;
      }
      return `${base}-${suffix}`;
    },
    findOwnerByRef: (ref, teamId) => {
      if (!ref) {
        return undefined;
      }
      const trimmed = ref.trim();
      if (!trimmed) {
        return undefined;
      }
      if (trimmed === "lead" || trimmed === "/root" || trimmed.toLowerCase() === "coordinator") {
        if (teamId) {
          const teamLead = ownerByMemberKey.get(`${teamId}:lead`);
          if (teamLead) {
            return teamLead;
          }
        }
        return ctx.coordinatorOwner;
      }
      if (teamId) {
        const keyed = ownerByMemberKey.get(`${teamId}:${trimmed}`);
        if (keyed) {
          return keyed;
        }
      }
      const direct =
        ownerById.get(trimmed) ??
        ownerByMemberId.get(trimmed) ??
        ownerByThreadId.get(trimmed) ??
        ownerByAgentPath.get(trimmed) ??
        ownerByConversationId.get(trimmed) ??
        ownerByTraceId.get(trimmed);
      if (direct) {
        return direct;
      }
      const cleanRef = trimmed.startsWith("@") ? trimmed.slice(1) : trimmed;
      const normalized = normalizeHandle(lastPathSegment(cleanRef) ?? cleanRef);
      return ownerByHandle.get(normalized);
    },
    ensureSyntheticOwnerFromHandle: (rawHandle, opts: SyntheticOwnerOptions) => {
      const existing = ctx.findOwnerByRef(opts.agentPath ?? rawHandle);
      if (existing) {
        if (opts.agentPath && !existing.agentPath) {
          existing.agentPath = opts.agentPath;
          ownerByAgentPath.set(opts.agentPath, existing);
        }
        if (opts.childThreadId && !existing.childThreadId && opts.childThreadId !== threadId) {
          existing.childThreadId = opts.childThreadId;
          ownerByThreadId.set(opts.childThreadId, existing);
        }
        if (opts.model && !existing.model) {
          existing.model = opts.model;
        }
        if (opts.updatedAt > existing.updatedAt) {
          existing.updatedAt = opts.updatedAt;
        }
        return existing;
      }

      const isCoordinator = rawHandle === "coordinator" || rawHandle === "lead" || opts.agentPath === "/root";
      const handle = ctx.allocateHandle(rawHandle, isCoordinator);
      const name = isCoordinator
        ? "Coordinator"
        : opts.agentPath
          ? subagentDisplayName(opts.agentPath)
          : humanizeDisplayName(rawHandle);
      const id = isCoordinator ? `coordinator:${threadId}` : `${opts.source}:${handle}`;

      return ctx.registerOwner({
        id,
        handle,
        name,
        role: isCoordinator ? "coordinator" : "worker",
        roleLabel: isCoordinator ? "Coordinator" : opts.roleLabel || "Worker",
        status: opts.status ?? (isCoordinator ? "idle" : "running"),
        source: opts.source,
        ...(opts.childThreadId && opts.childThreadId !== threadId ? { childThreadId: opts.childThreadId } : {}),
        parentOwnerId: isCoordinator ? null : (opts.parentOwnerId ?? undefined),
        ...(opts.agentPath ? { agentPath: opts.agentPath } : {}),
        ...(opts.taskName ? { taskName: opts.taskName } : {}),
        ...(opts.model ? { model: opts.model } : {}),
        updatedAt: opts.updatedAt,
        issueCount: 0,
        activeIssueCount: 0,
      });
    },
  };

  return ctx;
}

function ingestNativeTeams(
  ctx: SwarmContext,
  matchedTeams: readonly TeamDescriptor[],
  threadUpdatedAt: number,
  supportsTeamControls: boolean,
): void {
  for (const team of matchedTeams) {
    const teamOwners: Array<{ member: TeamMemberDescriptor; owner: SwarmOwner }> = [];
    const teamOwnerByThread = new Map<string, SwarmOwner>();
    const teamOwnerByPath = new Map<string, SwarmOwner>();
    let teamLeadOwner: SwarmOwner | undefined;

    for (const member of team.members) {
      const isLead = isTeamLeadMember(member);
      const parsedName = splitTeamMemberName(member);
      const rawHandle = isLead
        ? "coordinator"
        : lastPathSegment(member.taskName) || lastPathSegment(member.agentPath) || parsedName.baseName || member.id;
      const handle = ctx.allocateHandle(rawHandle, isLead);
      const displayName = isLead
        ? member.name && member.name !== "Lead"
          ? member.name
          : "Coordinator"
        : parsedName.displayName;
      const roleLabel = isLead
        ? "Coordinator"
        : parsedName.agentType
          ? humanizeDisplayName(parsedName.agentType)
          : member.role && member.role !== "teammate"
            ? humanizeDisplayName(member.role)
            : "Teammate";
      const status = mapTeamMemberStatusToOwnerStatus(member, isLead);
      const canMessage = Boolean(supportsTeamControls && !isLead && !team.cleanedUp && member.status !== "closed");
      const canInterrupt = Boolean(
        supportsTeamControls &&
        !isLead &&
        !team.cleanedUp &&
        (member.status === "running" || member.status === "blocked"),
      );
      const latestActivity = compactSnippet(member.finalMessage ?? member.latestDeltaText ?? undefined) || undefined;
      const ownerId = teamTraceId(team.id, member.id);
      const childThreadId = member.threadId && member.threadId !== ctx.threadId ? member.threadId : undefined;

      const owner = ctx.registerOwner(
        {
          id: ownerId,
          handle,
          name: displayName,
          role: isLead ? "coordinator" : "worker",
          roleLabel,
          status,
          source: "team",
          teamId: team.id,
          memberId: member.id,
          ...(childThreadId ? { childThreadId } : {}),
          parentOwnerId: isLead ? null : undefined,
          ...(member.agentPath ? { agentPath: member.agentPath } : {}),
          ...(member.taskName ? { taskName: member.taskName } : {}),
          ...(member.model ? { model: member.model } : {}),
          ...(latestActivity ? { latestActivity } : {}),
          ...(member.terminalError ? { errorSummary: member.terminalError } : {}),
          updatedAt: member.updatedAt ?? team.updatedAt ?? threadUpdatedAt,
          issueCount: 0,
          activeIssueCount: 0,
          canMessage,
          canInterrupt,
        },
        { memberKey: `${team.id}:${member.id}` },
      );

      if (member.threadId) {
        teamOwnerByThread.set(member.threadId, owner);
        ctx.teamMemberThreadToOwner.set(member.threadId, owner);
        ctx.ownerByThreadId.set(member.threadId, owner);
      }
      if (member.agentPath) {
        teamOwnerByPath.set(member.agentPath, owner);
      }
      if (isLead) {
        teamLeadOwner = owner;
      }
      teamOwners.push({ member, owner });
    }

    for (const { member, owner } of teamOwners) {
      if (owner.role === "coordinator") {
        owner.parentOwnerId = null;
        continue;
      }
      let parentOwner: SwarmOwner | undefined;
      if (member.parentThreadId) {
        const byThread = teamOwnerByThread.get(member.parentThreadId);
        if (byThread && byThread.id !== owner.id) {
          parentOwner = byThread;
        }
      }
      if (!parentOwner && member.agentPath) {
        const parentPath = parentAgentPath(member.agentPath);
        if (parentPath) {
          const byPath = teamOwnerByPath.get(parentPath) ?? ctx.ownerByAgentPath.get(parentPath);
          if (byPath && byPath.id !== owner.id) {
            parentOwner = byPath;
          }
        }
      }
      if (!parentOwner && teamLeadOwner && teamLeadOwner.id !== owner.id) {
        parentOwner = teamLeadOwner;
      }
      if (parentOwner) {
        owner.parentOwnerId = parentOwner.id;
      }
    }

    for (const task of team.tasks) {
      const assignee = ctx.findOwnerByRef(task.assigneeMemberId, team.id);
      ctx.rawIssues.push({
        id: `team-task:${team.id}:${task.id}`,
        title: task.title,
        status: mapTeamTaskStatus(task.status),
        source: "team_task",
        ownerId: assignee?.id ?? null,
        ownerHandle: assignee?.handle ?? null,
        ownerName: assignee?.name ?? null,
        ...(assignee?.childThreadId ? { childThreadId: assignee.childThreadId } : {}),
        updatedAt: team.updatedAt ?? threadUpdatedAt,
        order: ctx.nextOrder(),
      });
    }
  }
}

function reconcileBoardObservations(
  ctx: SwarmContext,
  primaryTeamId: string | undefined,
): Map<string, ReconciledBoardPostState> {
  const boardPostStates = new Map<string, ReconciledBoardPostState>();
  const sortedObs = [...ctx.boardObservations].toSorted((left, right) =>
    left.observedAt !== right.observedAt ? left.observedAt - right.observedAt : left.order - right.order,
  );
  const seenBoardActivityKeys = new Set<string>();
  const boardPostIdsOnFeed = new Set<string>();

  for (const obs of sortedObs) {
    const { post } = obs;
    if (post.channel) {
      ctx.channelSet.add(post.channel);
    }

    const existing = boardPostStates.get(post.id);
    if (!existing) {
      boardPostStates.set(post.id, {
        post,
        latestWork: post.work,
        updatedAt: obs.observedAt || post.createdAt,
        hadExplicitMutatingEntry: !obs.readOnly,
      });
    } else {
      if (!obs.isPreviewOnly && post.text.length >= existing.post.text.length) {
        existing.post = { ...existing.post, text: post.text };
      }
      if (post.channel && !existing.post.channel) {
        existing.post.channel = post.channel;
      }
      if (post.replyTo && !existing.post.replyTo) {
        existing.post.replyTo = post.replyTo;
      }
      if (shouldAdvanceBoardWork(existing.latestWork, post.work, obs.action, obs.readOnly)) {
        existing.latestWork = post.work;
        existing.updatedAt = Math.max(existing.updatedAt, obs.observedAt || post.createdAt);
      }
      if (!obs.readOnly) {
        existing.hadExplicitMutatingEntry = true;
      }
    }

    if (!obs.readOnly) {
      const action = obs.action;
      const activityKey = `${post.id}|${action}|${post.work?.status ?? ""}|${post.work?.owner ?? ""}|${post.work?.evidence ?? ""}`;
      if (seenBoardActivityKeys.has(activityKey)) {
        continue;
      }
      seenBoardActivityKeys.add(activityKey);
      boardPostIdsOnFeed.add(post.id);

      const authorRef =
        action === "post"
          ? post.author
          : action === "claim" || action === "complete"
            ? (post.work?.owner ?? obs.actorMemberRef)
            : obs.actorMemberRef;
      const fromOwner = ctx.findOwnerByRef(authorRef, primaryTeamId);
      const fromHandle = fromOwner?.handle ?? normalizeMemberRefToHandle(authorRef);
      const workOwner = post.work?.owner ? ctx.findOwnerByRef(post.work.owner, primaryTeamId) : undefined;
      const workOwnerHandle =
        workOwner?.handle ?? (post.work?.owner ? normalizeMemberRefToHandle(post.work.owner) : null);

      const toHandleSet = new Set(extractMentionHandles(post.text));
      if (action === "handoff" && workOwnerHandle) {
        toHandleSet.add(workOwnerHandle);
      }
      const toHandles = [...toHandleSet];
      const toOwnerIds = toHandles
        .map((handle) => ctx.findOwnerByRef(handle, primaryTeamId)?.id)
        .filter((id): id is string => Boolean(id));

      ctx.rawBoard.push({
        id: `board-post:${post.id}:${action}:${obs.order}`,
        kind: boardActionToEntryKind(action, post.work),
        channel: post.channel || undefined,
        fromOwnerId: fromOwner?.id ?? null,
        fromHandle,
        toOwnerIds,
        toHandles,
        text: formatBoardActionText(action, post, workOwnerHandle),
        timestamp: obs.observedAt || post.createdAt,
        replyToId: post.replyTo,
        workStatus: post.work?.status ?? null,
        workOwnerHandle,
        workEvidence: post.work?.evidence ?? null,
        postId: post.id,
        source: "board_post",
        order: ctx.nextOrder(),
      });
    }
  }

  for (const [postId, state] of boardPostStates.entries()) {
    const { post, latestWork, updatedAt } = state;
    const workOwner = latestWork?.owner ? ctx.findOwnerByRef(latestWork.owner, primaryTeamId) : undefined;
    const workOwnerHandle =
      workOwner?.handle ?? (latestWork?.owner ? normalizeMemberRefToHandle(latestWork.owner) : null);

    if (!state.hadExplicitMutatingEntry && !boardPostIdsOnFeed.has(postId)) {
      const fromOwner = ctx.findOwnerByRef(post.author, primaryTeamId);
      const fromHandle = fromOwner?.handle ?? normalizeMemberRefToHandle(post.author);
      const mentions = extractMentionHandles(post.text);
      const toOwnerIds = mentions
        .map((handle) => ctx.findOwnerByRef(handle, primaryTeamId)?.id)
        .filter((id): id is string => Boolean(id));
      ctx.rawBoard.push({
        id: `board-post:${post.id}:snapshot`,
        kind: latestWork ? "task" : "message",
        channel: post.channel || undefined,
        fromOwnerId: fromOwner?.id ?? null,
        fromHandle,
        toOwnerIds,
        toHandles: mentions,
        text: post.text,
        timestamp: post.createdAt || updatedAt,
        replyToId: post.replyTo,
        workStatus: latestWork?.status ?? null,
        workOwnerHandle,
        workEvidence: latestWork?.evidence ?? null,
        postId: post.id,
        source: "board_post",
        order: ctx.nextOrder(),
      });
    }

    if (latestWork) {
      const title = firstLineTitle(post.text, `Board item ${post.id}`);
      ctx.rawIssues.push({
        id: `board-work:${post.id}`,
        title,
        ...(post.text && post.text !== title ? { description: post.text } : {}),
        ...(latestWork.evidence ? { evidence: latestWork.evidence } : {}),
        status: mapBoardWorkStatusToIssueStatus(latestWork.status),
        source: "board_work",
        ownerId: workOwner?.id ?? null,
        ownerHandle: workOwnerHandle,
        ownerName: workOwner?.name ?? (workOwnerHandle ? humanizeDisplayName(workOwnerHandle) : null),
        ...(post.channel ? { channel: post.channel } : {}),
        ...(workOwner?.childThreadId ? { childThreadId: workOwner.childThreadId } : {}),
        ...(workOwner?.traceId ? { traceId: workOwner.traceId } : {}),
        updatedAt: updatedAt || post.createdAt,
        postId: post.id,
        order: ctx.nextOrder(),
      });
    }
  }

  return boardPostStates;
}

function ingestTeamMailboxes(
  ctx: SwarmContext,
  matchedTeams: readonly TeamDescriptor[],
  mailboxByTeamId: Record<string, TeamMailboxMessage[]> | undefined,
  boardPostStates: Map<string, ReconciledBoardPostState>,
  threadUpdatedAt: number,
): Set<string> {
  const boardPostTexts = new Set([...boardPostStates.values()].map((state) => normalizeTextForDedupe(state.post.text)));
  const mailboxFingerprints = new Set<string>();

  for (const team of matchedTeams) {
    const mailbox = mailboxByTeamId?.[team.id] ?? [];
    for (const msg of mailbox) {
      const fromOwner = ctx.findOwnerByRef(msg.fromMemberId ?? "lead", team.id);
      const toOwner = ctx.findOwnerByRef(msg.toMemberId, team.id);
      const fromHandle = fromOwner?.handle ?? normalizeMemberRefToHandle(msg.fromMemberId ?? "lead");
      const toHandle = toOwner?.handle ?? normalizeMemberRefToHandle(msg.toMemberId);
      const parsedBody = msg.kind === "FINAL_ANSWER" ? stripFinalAnswerHeader(msg.text) : msg.text;

      if (msg.kind === "NEW_TASK" && toOwner && !ctx.mailboxTaskTextByMemberId.has(toOwner.id)) {
        ctx.mailboxTaskTextByMemberId.set(toOwner.id, msg.text);
      }

      if (msg.kind === "MESSAGE" && isBoardNotificationEcho(msg.text, boardPostStates, boardPostTexts)) {
        continue;
      }

      const kind = mapMailboxKindToBoardKind(msg.kind, parsedBody);
      const ts = parseDateMs(msg.timestamp) ?? team.updatedAt ?? threadUpdatedAt;
      mailboxFingerprints.add(`${fromHandle}|${toHandle}|${kind}|${normalizeTextForDedupe(parsedBody)}`);

      ctx.rawBoard.push({
        id: `mailbox:${team.id}:${msg.id}`,
        kind,
        fromOwnerId: fromOwner?.id ?? null,
        fromHandle,
        toOwnerIds: toOwner ? [toOwner.id] : [],
        toHandles: [toHandle],
        text: parsedBody.trim() || msg.text.trim(),
        timestamp: ts,
        delivered: msg.delivered,
        source: "team_mailbox",
        order: ctx.nextOrder(),
      });
    }
  }

  return mailboxFingerprints;
}

function mergeSubagentTraces(
  ctx: SwarmContext,
  mergedTraces: readonly SubagentTraceView[],
  childThreadsById: Record<string, RoderThread | undefined> | undefined,
  threadUpdatedAt: number,
): void {
  for (const trace of mergedTraces) {
    if (trace.source === "orchestrator") {
      ctx.hasOrchestratorSignal = true;
    } else if (!trace.traceId.startsWith("team:")) {
      ctx.hasFanoutSignal = true;
    }

    const usage = parseTokenUsageSummary(trace.usage);
    if (ctx.shardedOrchestratorTraceIds.has(trace.traceId)) {
      for (const owner of ctx.owners) {
        if (owner.traceId === trace.traceId) {
          enrichOwnerFromTrace(owner, trace, usage, false);
        }
      }
      continue;
    }

    const matchedOwner =
      ctx.ownerByTraceId.get(trace.traceId) ??
      ctx.ownerById.get(trace.traceId) ??
      (trace.childThreadId ? ctx.ownerByThreadId.get(trace.childThreadId) : undefined);

    if (matchedOwner) {
      enrichOwnerFromTrace(matchedOwner, trace, usage, matchedOwner.source !== "team");
      ctx.ownerByTraceId.set(trace.traceId, matchedOwner);
      continue;
    }

    const handle = ctx.allocateHandle(trace.title || trace.role || "subagent");
    const childThread = trace.childThreadId ? childThreadsById?.[trace.childThreadId] : undefined;
    const parentOwner = childThread?.parentThreadId ? ctx.ownerByThreadId.get(childThread.parentThreadId) : undefined;
    const owner = ctx.registerOwner({
      id: trace.traceId,
      handle,
      name: trace.title || humanizeDisplayName(trace.role || "Subagent"),
      role: "worker",
      roleLabel: humanizeDisplayName(trace.role || "Subagent"),
      status: trace.status,
      source: trace.source === "orchestrator" ? "orchestrator" : "native_trace",
      traceId: trace.traceId,
      ...(trace.childThreadId && trace.childThreadId !== ctx.threadId ? { childThreadId: trace.childThreadId } : {}),
      ...(parentOwner ? { parentOwnerId: parentOwner.id } : {}),
      ...(trace.model ? { model: trace.model } : {}),
      ...(trace.lane ? { lane: trace.lane } : {}),
      ...(trace.destination ? { destination: trace.destination } : {}),
      ...(trace.elapsedMs > 0 ? { elapsedMs: trace.elapsedMs } : {}),
      ...(usage ? { usage } : {}),
      ...(trace.latestActivity ? { latestActivity: trace.latestActivity } : {}),
      ...(trace.errorSummary ? { errorSummary: trace.errorSummary } : {}),
      updatedAt: trace.updatedAt || trace.createdAt || threadUpdatedAt,
      issueCount: 0,
      activeIssueCount: 0,
      trace,
    });

    if (trace.childThreadId && trace.childThreadId !== ctx.threadId) {
      ctx.ownerByThreadId.set(trace.childThreadId, owner);
    }
  }

  for (const owner of ctx.owners) {
    if (owner.role === "coordinator" || owner.parentOwnerId) {
      continue;
    }
    if (owner.childThreadId) {
      const childThread = childThreadsById?.[owner.childThreadId];
      if (childThread?.parentThreadId && childThread.parentThreadId !== ctx.threadId) {
        const parentOwner = ctx.ownerByThreadId.get(childThread.parentThreadId);
        if (parentOwner && parentOwner.id !== owner.id) {
          owner.parentOwnerId = parentOwner.id;
        }
      }
    }
    if (!owner.parentOwnerId && owner.agentPath) {
      const parentPath = parentAgentPath(owner.agentPath);
      if (parentPath) {
        const parentOwner = ctx.ownerByAgentPath.get(parentPath);
        if (parentOwner && parentOwner.id !== owner.id) {
          owner.parentOwnerId = parentOwner.id;
        }
      }
    }
  }
}

function ingestFanoutIssues(ctx: SwarmContext): void {
  for (const call of ctx.fanoutCalls) {
    if (call.parsedXml && call.parsedXml.subagents.length > 0) {
      let completed = 0;
      let failed = 0;
      let aborted = 0;

      for (const [index, sub] of call.parsedXml.subagents.entries()) {
        if (sub.outcome === "completed") completed += 1;
        else if (sub.outcome === "aborted") aborted += 1;
        else if (sub.outcome === "failed") failed += 1;

        const matchedOwner =
          (sub.agentId ? ctx.ownerByThreadId.get(sub.agentId) : undefined) ??
          findFanoutTraceOwner(ctx.owners, call.description, index, sub.item);
        const title = sub.item || (call.description ? `${call.description} #${index + 1}` : `Swarm item #${index + 1}`);
        const status = mapFanoutOutcomeToIssueStatus(sub.outcome, sub.state);
        const body = sub.body.trim();

        ctx.rawIssues.push({
          id: `agent-swarm:${call.toolCallId}:${sub.agentId || index + 1}`,
          title,
          ...(status !== "completed" && body
            ? { description: body }
            : call.description && call.description !== title
              ? { description: call.description }
              : {}),
          ...(status === "completed" && body ? { evidence: body } : {}),
          status,
          source: "agent_swarm",
          ownerId: matchedOwner?.id ?? null,
          ownerHandle: matchedOwner?.handle ?? null,
          ownerName: matchedOwner?.name ?? null,
          ...(sub.agentId || matchedOwner?.childThreadId
            ? { childThreadId: sub.agentId || matchedOwner?.childThreadId }
            : {}),
          ...(matchedOwner?.traceId ? { traceId: matchedOwner.traceId } : {}),
          updatedAt: matchedOwner?.updatedAt || call.timestamp,
          order: ctx.nextOrder(),
        });
      }

      ctx.synthesizedProgress = {
        toolId: call.toolCallId,
        threadId: ctx.threadId,
        turnId: call.turnId,
        total: call.parsedXml.subagents.length,
        completed,
        failed,
        aborted,
        active: call.status === "inProgress",
        updatedAt: call.timestamp,
      };
    } else if (call.items.length > 0) {
      let completed = 0;
      let failed = 0;
      for (const [index, itemLabel] of call.items.entries()) {
        const matchedOwner = findFanoutTraceOwner(ctx.owners, call.description, index, itemLabel);
        const status: SwarmIssueStatus = matchedOwner
          ? mapOwnerStatusToIssueStatus(matchedOwner.status)
          : call.status === "failed"
            ? "failed"
            : call.status === "inProgress"
              ? "open"
              : "completed";
        if (status === "completed") completed += 1;
        if (status === "failed") failed += 1;
        ctx.rawIssues.push({
          id: `agent-swarm:${call.toolCallId}:item:${index + 1}`,
          title: itemLabel,
          ...(call.description && call.description !== itemLabel ? { description: call.description } : {}),
          status,
          source: "agent_swarm",
          ownerId: matchedOwner?.id ?? null,
          ownerHandle: matchedOwner?.handle ?? null,
          ownerName: matchedOwner?.name ?? null,
          ...(matchedOwner?.childThreadId ? { childThreadId: matchedOwner.childThreadId } : {}),
          ...(matchedOwner?.traceId ? { traceId: matchedOwner.traceId } : {}),
          updatedAt: matchedOwner?.updatedAt || call.timestamp,
          order: ctx.nextOrder(),
        });
      }
      ctx.synthesizedProgress = {
        toolId: call.toolCallId,
        threadId: ctx.threadId,
        turnId: call.turnId,
        total: call.items.length,
        completed,
        failed,
        aborted: 0,
        active: call.status === "inProgress",
        updatedAt: call.timestamp,
      };
    }
  }
}

function ensureSyntheticCoordinator(ctx: SwarmContext, thread: RoderThread | null, threadUpdatedAt: number): void {
  const hasWorkers = ctx.owners.some((owner) => owner.role === "worker");
  if (!ctx.coordinatorOwner && (hasWorkers || hasAnySwarmSignal(ctx))) {
    const dominantSource: SwarmOwnerSource = ctx.hasTeamSignal
      ? "team"
      : ctx.hasOrchestratorSignal
        ? "orchestrator"
        : "native_trace";
    const anyActiveWorker = ctx.owners.some((owner) => LIVE_OWNER_STATUSES.has(owner.status));
    const threadRunning = thread?.status.type === "running" || Boolean(thread?.status.activeTurnId);
    const coordStatus: SwarmOwnerStatus = anyActiveWorker || threadRunning ? "running" : "idle";
    ctx.registerOwner({
      id: `coordinator:${ctx.threadId}`,
      handle: "coordinator",
      name: "Coordinator",
      role: "coordinator",
      roleLabel: "Coordinator",
      status: coordStatus,
      source: dominantSource,
      parentOwnerId: null,
      ...(thread?.model ? { model: thread.model } : {}),
      updatedAt: threadUpdatedAt,
      issueCount: 0,
      activeIssueCount: 0,
    });
  }

  if (ctx.coordinatorOwner) {
    for (const owner of ctx.owners) {
      if (owner.role === "worker" && !owner.parentOwnerId) {
        owner.parentOwnerId = ctx.coordinatorOwner.id;
      }
    }
  }
}

function ingestTaskLedgers(ctx: SwarmContext): void {
  for (const [ledgerThreadId, ledger] of ctx.latestLedgerByThread.entries()) {
    const ledgerOwner =
      ledger.owner ??
      (ledgerThreadId === ctx.threadId ? ctx.coordinatorOwner : ctx.ownerByThreadId.get(ledgerThreadId));
    for (const task of ledger.tasks) {
      ctx.rawIssues.push({
        id: `task-ledger:${ledgerThreadId}:${task.id}`,
        title: task.content,
        ...(task.evidence ? { evidence: task.evidence } : {}),
        status: task.status,
        source: "task_ledger",
        ownerId: ledgerOwner?.id ?? null,
        ownerHandle: ledgerOwner?.handle ?? null,
        ownerName: ledgerOwner?.name ?? null,
        ...(ledgerOwner?.childThreadId ? { childThreadId: ledgerOwner.childThreadId } : {}),
        updatedAt: ledger.updatedAt,
        order: ctx.nextOrder(),
      });
    }
  }
}

function ingestLifecycleEvents(ctx: SwarmContext, lifecycleEvents: readonly SubagentLifecycleEvent[]): void {
  for (const event of lifecycleEvents) {
    if (event.verb === "updated") {
      continue;
    }
    const owner = ctx.ownerByTraceId.get(event.traceId) ?? ctx.ownerById.get(event.traceId);
    const fromHandle = owner?.handle ?? normalizeHandle(event.title || event.role || "subagent");
    ctx.rawBoard.push({
      id: `lifecycle:${event.id}`,
      kind: "lifecycle",
      fromOwnerId: owner?.id ?? null,
      fromHandle,
      toOwnerIds: [],
      toHandles: [],
      text: `${owner?.name ?? event.title} ${event.verb}`,
      timestamp: event.at,
      source: "lifecycle",
      order: ctx.nextOrder(),
    });
  }
}

function ensureWorkerDelegationIssues(ctx: SwarmContext): void {
  const issueOwnerIds = new Set(ctx.rawIssues.map((issue) => issue.ownerId).filter((id): id is string => Boolean(id)));
  for (const owner of ctx.owners) {
    if (owner.role !== "worker" || issueOwnerIds.has(owner.id)) {
      continue;
    }
    const delegationHint = ctx.orchestratorDelegationsByOwnerId.get(owner.id);
    const mailboxTask = ctx.mailboxTaskTextByMemberId.get(owner.id);
    const promptText = delegationHint?.description ?? owner.trace?.prompt ?? mailboxTask ?? undefined;
    const title =
      delegationHint?.title ??
      (promptText
        ? firstLineTitle(promptText, owner.name)
        : owner.taskName
          ? humanizeDisplayName(owner.taskName)
          : owner.name);
    const evidence =
      owner.status === "completed" ? owner.trace?.output?.trim() || owner.latestActivity || undefined : undefined;
    const description =
      promptText && promptText !== title
        ? promptText
        : owner.status === "failed" && owner.errorSummary
          ? owner.errorSummary
          : undefined;

    ctx.rawIssues.push({
      id: `delegation:${owner.id}`,
      title,
      ...(description ? { description } : {}),
      ...(evidence ? { evidence } : {}),
      status: mapOwnerStatusToIssueStatus(owner.status),
      source: "delegation",
      ownerId: owner.id,
      ownerHandle: owner.handle,
      ownerName: owner.name,
      ...(owner.childThreadId ? { childThreadId: owner.childThreadId } : {}),
      ...(owner.traceId ? { traceId: owner.traceId } : {}),
      updatedAt: owner.updatedAt,
      order: ctx.nextOrder(),
    });
  }
}

function finalizeBoardEntries(
  ctx: SwarmContext,
  primaryTeamId: string | undefined,
  mailboxFingerprints: Set<string>,
): SwarmBoardEntry[] {
  const dedupedBoard: typeof ctx.rawBoard = [];
  const seenBoardDedupKeys = new Set<string>();

  for (const entry of ctx.rawBoard) {
    const resolvedFrom =
      (entry.fromOwnerId ? ctx.ownerById.get(entry.fromOwnerId) : undefined) ??
      ctx.findOwnerByRef(entry.fromHandle, primaryTeamId);
    const fromHandle = resolvedFrom?.handle ?? entry.fromHandle;
    const fromOwnerId = resolvedFrom?.id ?? entry.fromOwnerId ?? null;

    const toHandleSet = new Set<string>();
    const toOwnerIdSet = new Set<string>();
    for (const rawTo of entry.toHandles) {
      const resolvedTo = ctx.findOwnerByRef(rawTo, primaryTeamId);
      toHandleSet.add(resolvedTo?.handle ?? rawTo);
      if (resolvedTo) {
        toOwnerIdSet.add(resolvedTo.id);
      }
    }
    const toHandles = [...toHandleSet];
    const toOwnerIds = [...toOwnerIdSet];

    const singleRecipient = toHandles[0] ?? "";
    const fp = `${fromHandle}|${singleRecipient}|${entry.kind}|${normalizeTextForDedupe(entry.text)}`;

    if ((entry.source === "subagent_message" || entry.source === "tool_dispatch") && mailboxFingerprints.has(fp)) {
      continue;
    }
    if (entry.source !== "lifecycle") {
      const exactKey = `${entry.source}|${fp}|${entry.postId ?? ""}|${entry.workStatus ?? ""}`;
      if (seenBoardDedupKeys.has(exactKey)) {
        continue;
      }
      seenBoardDedupKeys.add(exactKey);
    }

    dedupedBoard.push({
      ...entry,
      fromOwnerId,
      fromHandle,
      toOwnerIds,
      toHandles,
    });
  }

  dedupedBoard.sort((left, right) =>
    left.timestamp !== right.timestamp ? left.timestamp - right.timestamp : left.order - right.order,
  );

  return dedupedBoard.map((entry, index) => {
    const { order: _order, ...rest } = entry;
    return { ...rest, seq: index + 1 };
  });
}

function finalizeIssuesAndCounts(
  ctx: SwarmContext,
  primaryTeamId: string | undefined,
  boardTotal: number,
): { issues: SwarmIssue[]; sortedOwners: SwarmOwner[]; counts: SwarmOverviewCounts } {
  const issues: SwarmIssue[] = ctx.rawIssues.map((issue, index) => {
    const { order: _order, ...rest } = issue;
    const resolvedOwner =
      (rest.ownerId ? ctx.ownerById.get(rest.ownerId) : undefined) ??
      (rest.ownerHandle ? ctx.findOwnerByRef(rest.ownerHandle, primaryTeamId) : undefined);
    return {
      ...rest,
      key: `#${index + 1}`,
      ownerId: resolvedOwner?.id ?? rest.ownerId ?? null,
      ownerHandle: resolvedOwner?.handle ?? rest.ownerHandle ?? null,
      ownerName: resolvedOwner?.name ?? rest.ownerName ?? null,
      ...(resolvedOwner?.childThreadId && !rest.childThreadId ? { childThreadId: resolvedOwner.childThreadId } : {}),
      ...(resolvedOwner?.traceId && !rest.traceId ? { traceId: resolvedOwner.traceId } : {}),
    };
  });

  const issueCountByOwner = new Map<string, number>();
  const activeIssueCountByOwner = new Map<string, number>();
  for (const issue of issues) {
    if (!issue.ownerId) {
      continue;
    }
    issueCountByOwner.set(issue.ownerId, (issueCountByOwner.get(issue.ownerId) ?? 0) + 1);
    if (ACTIVE_ISSUE_STATUSES.has(issue.status)) {
      activeIssueCountByOwner.set(issue.ownerId, (activeIssueCountByOwner.get(issue.ownerId) ?? 0) + 1);
    }
  }

  const sortedOwners = ctx.owners
    .map((owner) => ({
      ...owner,
      issueCount: issueCountByOwner.get(owner.id) ?? 0,
      activeIssueCount: activeIssueCountByOwner.get(owner.id) ?? 0,
    }))
    .toSorted((left, right) => {
      if (left.role !== right.role) {
        return left.role === "coordinator" ? -1 : 1;
      }
      const leftActive = ACTIVE_OWNER_STATUSES.has(left.status) ? 0 : 1;
      const rightActive = ACTIVE_OWNER_STATUSES.has(right.status) ? 0 : 1;
      if (leftActive !== rightActive) {
        return leftActive - rightActive;
      }
      if (left.updatedAt !== right.updatedAt) {
        return right.updatedAt - left.updatedAt;
      }
      return left.handle.localeCompare(right.handle);
    });

  const issuesOpen = issues.filter((issue) => issue.status === "open").length;
  const issuesInProgress = issues.filter((issue) => issue.status === "in_progress").length;
  const issuesBlocked = issues.filter((issue) => issue.status === "blocked").length;
  const issuesCompleted = issues.filter((issue) => issue.status === "completed").length;
  const issuesFailed = issues.filter((issue) => issue.status === "failed").length;
  const ownersActive = sortedOwners.filter((owner) => ACTIVE_OWNER_STATUSES.has(owner.status)).length;
  const ownersNeedingAttention = sortedOwners.filter((owner) => ATTENTION_OWNER_STATUSES.has(owner.status)).length;

  return {
    issues,
    sortedOwners,
    counts: {
      ownersTotal: sortedOwners.length,
      ownersActive,
      issuesTotal: issues.length,
      issuesOpen,
      issuesInProgress,
      issuesBlocked,
      issuesCompleted,
      issuesFailed,
      boardTotal,
      attentionCount: ownersNeedingAttention + issuesBlocked + issuesFailed,
    },
  };
}

function hasAnySwarmSignal(ctx: SwarmContext): boolean {
  return (
    ctx.hasTeamSignal ||
    ctx.hasFanoutSignal ||
    ctx.hasOrchestratorSignal ||
    ctx.hasTaskLedgerSignal ||
    ctx.owners.length > 0 ||
    ctx.rawIssues.length > 0 ||
    ctx.rawBoard.length > 0
  );
}

function resolveMatchedTeams(
  threadId: string,
  teamsById: Record<string, TeamDescriptor> | undefined,
  teamIdsByThread: Record<string, string[]> | undefined,
): TeamDescriptor[] {
  if (!teamsById || !threadId) {
    return [];
  }
  const seen = new Set<string>();
  const matched: TeamDescriptor[] = [];

  for (const id of teamIdsByThread?.[threadId] ?? []) {
    const team = teamsById[id];
    if (team && !seen.has(team.id)) {
      seen.add(team.id);
      matched.push(team);
    }
  }

  for (const team of Object.values(teamsById)) {
    if (seen.has(team.id)) {
      continue;
    }
    if (
      team.leadThreadId === threadId ||
      team.members.some((member) => member.threadId === threadId || member.parentThreadId === threadId)
    ) {
      seen.add(team.id);
      matched.push(team);
    }
  }

  return matched.toSorted((left, right) => {
    const leftLead = left.leadThreadId === threadId ? 0 : 1;
    const rightLead = right.leadThreadId === threadId ? 0 : 1;
    if (leftLead !== rightLead) {
      return leftLead - rightLead;
    }
    return (right.updatedAt ?? 0) - (left.updatedAt ?? 0);
  });
}

function enrichOwnerFromTrace(
  owner: SwarmOwner,
  trace: SubagentTraceView,
  usage: TokenUsageSummary | undefined,
  allowStatusOverride: boolean,
): void {
  owner.traceId = owner.traceId ?? trace.traceId;
  owner.trace = trace;
  if (!owner.model && trace.model) owner.model = trace.model;
  if (!owner.lane && trace.lane) owner.lane = trace.lane;
  if (!owner.destination && trace.destination) owner.destination = trace.destination;
  if ((owner.elapsedMs === undefined || owner.elapsedMs === 0) && trace.elapsedMs > 0)
    owner.elapsedMs = trace.elapsedMs;
  if (!owner.usage && usage) owner.usage = usage;
  if (!owner.latestActivity && trace.latestActivity) owner.latestActivity = trace.latestActivity;
  if (!owner.errorSummary && trace.errorSummary) owner.errorSummary = trace.errorSummary;
  if (allowStatusOverride) owner.status = trace.status;
  if (trace.updatedAt > owner.updatedAt) owner.updatedAt = trace.updatedAt;
}

function findFanoutTraceOwner(
  owners: readonly SwarmOwner[],
  description: string | undefined,
  index: number,
  itemLabel: string | undefined,
): SwarmOwner | undefined {
  const numTag = `#${index + 1}`;
  if (description) {
    const prefix = `${description} ${numTag}`.toLowerCase();
    const byPrefix = owners.find((owner) => owner.name.toLowerCase().startsWith(prefix));
    if (byPrefix) {
      return byPrefix;
    }
  }
  if (itemLabel) {
    const lowered = itemLabel.toLowerCase();
    const byItem = owners.find(
      (owner) => owner.name.toLowerCase().includes(lowered) || owner.trace?.title.toLowerCase().includes(lowered),
    );
    if (byItem) {
      return byItem;
    }
  }
  return undefined;
}

function pickPrimaryProgress(
  liveProgress: readonly SwarmProgressState[] | undefined,
  synthesized: SwarmProgressState | null,
): SwarmProgressState | null {
  const entries = liveProgress ?? [];
  if (entries.length === 0) {
    return synthesized;
  }
  const active = entries.filter((entry) => entry.active).toSorted((a, b) => b.updatedAt - a.updatedAt);
  if (active.length > 0) {
    return active[0];
  }
  return [...entries].toSorted((a, b) => b.updatedAt - a.updatedAt)[0] ?? synthesized;
}

function computeSwarmMode(
  hasTeam: boolean,
  hasFanout: boolean,
  hasOrchestrator: boolean,
  hasSwarmData: boolean,
): SwarmMode {
  const activeKinds = [hasTeam, hasFanout, hasOrchestrator].filter(Boolean).length;
  if (activeKinds === 0) {
    return hasSwarmData ? "team" : "none";
  }
  if (activeKinds > 1) {
    return "mixed";
  }
  if (hasTeam) return "team";
  if (hasFanout) return "fanout";
  return "orchestrator";
}

function resolveSwarmTitle(
  explicitTitle: string | undefined,
  fanoutDescription: string | undefined,
  thread: RoderThread | null,
): string {
  if (explicitTitle) {
    return explicitTitle;
  }
  if (fanoutDescription) {
    return firstLineTitle(fanoutDescription, "Agent Swarm");
  }
  const threadTitle = firstString(thread?.name, thread?.preview);
  if (threadTitle) {
    return firstLineTitle(threadTitle, "Agent Swarm");
  }
  return "Agent Swarm";
}

function resolveSwarmSubtitle(
  fanoutSummary: string | undefined,
  team: TeamDescriptor | null,
  mode: SwarmMode,
  ownersCount: number,
  issuesCount: number,
): string | undefined {
  if (fanoutSummary) {
    return fanoutSummary;
  }
  if (mode === "none") {
    return undefined;
  }
  const parts: string[] = [];
  if (team?.displayMode) {
    parts.push(team.displayMode.replaceAll("_", " "));
  }
  if (ownersCount > 0) {
    parts.push(`${ownersCount} ${ownersCount === 1 ? "owner" : "owners"}`);
  }
  if (issuesCount > 0) {
    parts.push(`${issuesCount} ${issuesCount === 1 ? "issue" : "issues"}`);
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

export type { SwarmBoardEntrySource, SwarmIssueSource, SwarmOwnerRole, SubagentTraceStatus };
