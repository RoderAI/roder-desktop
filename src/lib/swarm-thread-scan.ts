import type { RoderItem, RoderThread, RoderTurn, SubagentDestination, SubagentTraceView } from "@/types/roder";
import type {
  SwarmBoardEntry,
  SwarmIssue,
  SwarmOwner,
  SwarmOwnerSource,
  SwarmOwnerStatus,
  TeamDescriptor,
} from "@/types/swarm";
import { normalizedTimestamp } from "@/lib/relative-age";
import { parseSubagentMessages, subagentMessageResult } from "@/lib/subagent-messages";
import {
  compactSnippet,
  extractConversationIdLoose,
  extractMentionHandles,
  extractStringArray,
  firstLineTitle,
  firstString,
  humanizeDisplayName,
  inferMessageBoardKind,
  lastPathSegment,
  mapFinalAnswerStatus,
  mapMailboxKindToBoardKind,
  mapOwnerStatusToIssueStatus,
  normalizeHandle,
  normalizeTextForDedupe,
  normalizeToolIdentifier,
  ownerStatusFromToolItem,
  parseAgentSwarmResultXml,
  parseOrchestratorBoardOutput,
  parseSpawnAgentOutput,
  parseTaskLedgerInput,
  parseToolInputRecord,
  processAgentMessageBoardTool,
  rawNonEmptyString,
  type BoardPostObservation,
  type ParsedAgentSwarmXml,
  type ParsedLedgerTask,
} from "@/lib/swarm-parsers";

export type RawBoardEntry = Omit<SwarmBoardEntry, "seq"> & {
  order: number;
};

export type RawIssue = Omit<SwarmIssue, "key"> & {
  order: number;
};

export type FanoutCallRecord = {
  toolCallId: string;
  description?: string;
  subagentType?: string;
  items: string[];
  status: RoderItem["status"];
  turnId: string;
  timestamp: number;
  parsedXml: ParsedAgentSwarmXml | null;
};

export type ThreadLedgerRecord = {
  owner: SwarmOwner | undefined;
  updatedAt: number;
  tasks: ParsedLedgerTask[];
};

export type SyntheticOwnerOptions = {
  source: SwarmOwnerSource;
  agentPath?: string;
  status?: SwarmOwnerStatus;
  roleLabel?: string;
  updatedAt: number;
  childThreadId?: string;
  parentOwnerId?: string | null;
  model?: string;
  taskName?: string;
};

export type SwarmScanContext = {
  threadId: string;
  coordinatorOwner: SwarmOwner | undefined;
  owners: SwarmOwner[];
  ownerByThreadId: Map<string, SwarmOwner>;
  teamMemberThreadToOwner: Map<string, SwarmOwner>;
  rawIssues: RawIssue[];
  rawBoard: RawBoardEntry[];
  channelSet: Set<string>;
  boardObservations: BoardPostObservation[];
  shardedOrchestratorTraceIds: Set<string>;
  latestLedgerByThread: Map<string, ThreadLedgerRecord>;
  fanoutCalls: FanoutCallRecord[];
  orchestratorDelegationsByOwnerId: Map<string, { title: string; description?: string }>;
  explicitSwarmTitle: string | undefined;
  fanoutDescription: string | undefined;
  fanoutSummary: string | undefined;
  hasTeamSignal: boolean;
  hasFanoutSignal: boolean;
  hasOrchestratorSignal: boolean;
  hasTaskLedgerSignal: boolean;
  nextOrder: () => number;
  registerOwner: (owner: SwarmOwner, aliases?: { memberKey?: string; conversationId?: string }) => SwarmOwner;
  allocateHandle: (candidate: string, isCoordinator?: boolean) => string;
  findOwnerByRef: (ref: string | null | undefined, teamId?: string) => SwarmOwner | undefined;
  ensureSyntheticOwnerFromHandle: (rawHandle: string, opts: SyntheticOwnerOptions) => SwarmOwner;
};

export function collectThreadsToScan(
  parentThreadId: string,
  parentThread: RoderThread | null,
  teams: readonly TeamDescriptor[],
  nativeTraces: readonly SubagentTraceView[],
  childThreadsById: Record<string, RoderThread | undefined> | undefined,
): Array<{ thread: RoderThread; isParent: boolean }> {
  const result: Array<{ thread: RoderThread; isParent: boolean }> = [];
  const seen = new Set<string>();

  if (parentThread) {
    seen.add(parentThread.id);
    result.push({ thread: parentThread, isParent: true });
  }
  if (!childThreadsById) {
    return result;
  }

  const candidateIds = new Set<string>();
  for (const team of teams) {
    if (team.leadThreadId && team.leadThreadId !== parentThreadId) {
      candidateIds.add(team.leadThreadId);
    }
    for (const member of team.members) {
      if (member.threadId && member.threadId !== parentThreadId) {
        candidateIds.add(member.threadId);
      }
    }
  }
  for (const trace of nativeTraces) {
    if (trace.childThreadId && trace.childThreadId !== parentThreadId) {
      candidateIds.add(trace.childThreadId);
    }
  }

  const knownThreadIds = new Set<string>([parentThreadId, ...candidateIds]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const candidate of Object.values(childThreadsById)) {
      if (!candidate || knownThreadIds.has(candidate.id)) {
        continue;
      }
      if (candidate.parentThreadId && knownThreadIds.has(candidate.parentThreadId)) {
        knownThreadIds.add(candidate.id);
        candidateIds.add(candidate.id);
        expanded = true;
      }
    }
  }

  for (const id of candidateIds) {
    if (seen.has(id)) {
      continue;
    }
    const child = childThreadsById[id];
    if (child) {
      seen.add(id);
      result.push({ thread: child, isParent: false });
    }
  }

  return result;
}

export function scanSwarmThreads(
  ctx: SwarmScanContext,
  threadsToScan: readonly { thread: RoderThread; isParent: boolean }[],
): void {
  const seenReadBoardKeys = new Set<string>();

  for (const scanned of threadsToScan) {
    const sourceThread = scanned.thread;
    const isParentThread = scanned.isParent;
    const sourceOwner = isParentThread
      ? ctx.coordinatorOwner
      : (ctx.teamMemberThreadToOwner.get(sourceThread.id) ?? ctx.ownerByThreadId.get(sourceThread.id));
    const sourceActorRef = sourceOwner?.memberId ?? sourceOwner?.handle ?? (isParentThread ? "lead" : sourceThread.id);

    for (const turn of sourceThread.turns ?? []) {
      const turnTs = normalizedTimestamp(
        turn.completedAt ?? turn.startedAt ?? sourceThread.updatedAt ?? sourceThread.createdAt ?? 0,
      );
      const turnStartTs = normalizedTimestamp(turn.startedAt ?? turn.completedAt ?? sourceThread.createdAt ?? 0);

      for (const item of turn.items) {
        if (item.type === "userMessage") {
          handleSubagentMessageItem(ctx, sourceThread.id, item.id, item.text, turnStartTs || turnTs);
          continue;
        }
        if (item.type !== "toolExecution") {
          continue;
        }
        handleToolExecutionItem(
          ctx,
          {
            sourceThread,
            isParentThread,
            sourceOwner,
            sourceActorRef,
            turn,
            item,
            turnStartTs,
            itemTs: turnTs || turnStartTs,
          },
          seenReadBoardKeys,
        );
      }
    }
  }
}

function handleSubagentMessageItem(
  ctx: SwarmScanContext,
  sourceThreadId: string,
  itemId: string,
  text: string,
  timestamp: number,
): void {
  const deliveries = parseSubagentMessages(text);
  if (!deliveries || deliveries.length === 0) {
    return;
  }
  ctx.hasTeamSignal = true;
  for (const delivery of deliveries) {
    const senderOwner =
      ctx.findOwnerByRef(delivery.sender) ??
      ctx.ensureSyntheticOwnerFromHandle(lastPathSegment(delivery.sender) ?? delivery.sender, {
        source: "team",
        agentPath: delivery.sender,
        updatedAt: timestamp,
      });
    const recipientOwner =
      ctx.findOwnerByRef(delivery.recipient) ??
      ctx.ensureSyntheticOwnerFromHandle(lastPathSegment(delivery.recipient) ?? delivery.recipient, {
        source: "team",
        agentPath: delivery.recipient,
        updatedAt: timestamp,
      });

    const parsedResult = subagentMessageResult(delivery);
    if (delivery.kind === "FINAL_ANSWER" && parsedResult.status && senderOwner.role === "worker") {
      const deliveredStatus = mapFinalAnswerStatus(parsedResult.status);
      if (deliveredStatus && senderOwner.source === "team" && !senderOwner.teamId) {
        senderOwner.status = deliveredStatus;
      }
    }

    ctx.rawBoard.push({
      id: `subagent-msg:${sourceThreadId}:${itemId}:${delivery.id}`,
      kind: mapMailboxKindToBoardKind(delivery.kind, parsedResult.body),
      fromOwnerId: senderOwner.id,
      fromHandle: senderOwner.handle,
      toOwnerIds: [recipientOwner.id],
      toHandles: [recipientOwner.handle],
      text: parsedResult.body.trim() || delivery.body.trim(),
      timestamp,
      delivered: true,
      source: "subagent_message",
      order: ctx.nextOrder(),
    });
  }
}

type ToolItemContext = {
  sourceThread: RoderThread;
  isParentThread: boolean;
  sourceOwner: SwarmOwner | undefined;
  sourceActorRef: string;
  turn: RoderTurn;
  item: Extract<RoderItem, { type: "toolExecution" }>;
  turnStartTs: number;
  itemTs: number;
};

function handleToolExecutionItem(ctx: SwarmScanContext, tc: ToolItemContext, seenReadBoardKeys: Set<string>): void {
  const rawToolName = tc.item.toolName.trim();
  const toolKind = normalizeToolIdentifier(rawToolName);
  const toolInput = parseToolInputRecord(tc.item.input);
  const outputText = rawNonEmptyString(tc.item.output, tc.item.error);

  if (toolKind === "agent_message_board") {
    ctx.hasTeamSignal = true;
    processAgentMessageBoardTool(
      toolInput,
      outputText,
      tc.itemTs,
      tc.sourceActorRef,
      ctx.channelSet,
      ctx.boardObservations,
      ctx.nextOrder,
    );
    return;
  }

  if (toolKind === "agent_swarm" && tc.isParentThread) {
    handleAgentSwarmTool(ctx, tc, toolInput, outputText);
    return;
  }

  if (rawToolName.toLowerCase() === "task_ledger.update" || toolKind === "task_ledger.update") {
    const parsedTasks = parseTaskLedgerInput(toolInput);
    if (parsedTasks.length > 0) {
      ctx.hasTaskLedgerSignal = true;
      ctx.latestLedgerByThread.set(tc.sourceThread.id, {
        owner: tc.sourceOwner,
        updatedAt: tc.itemTs,
        tasks: parsedTasks,
      });
    }
    return;
  }

  if (toolKind === "spawn_agent") {
    handleSpawnAgentTool(ctx, tc, toolInput, outputText);
    return;
  }

  if (toolKind === "followup_task") {
    handleFollowupTaskTool(ctx, tc, toolInput);
    return;
  }

  if (toolKind === "send_message") {
    handleSendMessageTool(ctx, tc, toolInput);
    return;
  }

  if (toolKind === "swarm" && tc.isParentThread) {
    handleOrchestratorSwarmTool(ctx, tc, toolInput, outputText);
    return;
  }

  if (toolKind === "post_message") {
    handlePostMessageTool(ctx, tc, toolInput);
    return;
  }

  if (toolKind === "read_board" || toolKind === "swarm_wait") {
    handleReadBoardTool(ctx, tc, outputText, seenReadBoardKeys);
    return;
  }

  if ((toolKind === "invoke_subagent" || toolKind === "run_workflow") && tc.isParentThread) {
    handleInvokeSubagentTool(ctx, tc, toolKind, toolInput, outputText);
  }
}

function handleAgentSwarmTool(
  ctx: SwarmScanContext,
  tc: ToolItemContext,
  toolInput: Record<string, unknown>,
  outputText: string | undefined,
): void {
  ctx.hasFanoutSignal = true;
  const description = firstString(toolInput.description, toolInput.Description);
  const subagentType = firstString(toolInput.subagent_type, toolInput.subagentType);
  const items = extractStringArray(toolInput.items);
  const parsedXml = outputText ? parseAgentSwarmResultXml(outputText) : null;
  if (description) {
    ctx.fanoutDescription = description;
  }
  if (parsedXml?.summary) {
    ctx.fanoutSummary = parsedXml.summary;
  }
  ctx.fanoutCalls.push({
    toolCallId: tc.item.toolCallId || tc.item.id,
    ...(description ? { description } : {}),
    ...(subagentType ? { subagentType } : {}),
    items,
    status: tc.item.status,
    turnId: tc.turn.id,
    timestamp: tc.itemTs,
    parsedXml,
  });

  const dispatchText = description
    ? `${description}${items.length > 0 ? ` (${items.length} items)` : ""}`
    : items.length > 0
      ? `Dispatched ${items.length} swarm items`
      : "Dispatched agent swarm";
  ctx.rawBoard.push({
    id: `tool-dispatch:agent-swarm:${tc.item.toolCallId || tc.item.id}`,
    kind: "task",
    fromOwnerId: tc.sourceOwner?.id ?? null,
    fromHandle: tc.sourceOwner?.handle ?? "coordinator",
    toOwnerIds: [],
    toHandles: ["all"],
    text: dispatchText,
    timestamp: tc.turnStartTs || tc.itemTs,
    source: "tool_dispatch",
    order: ctx.nextOrder(),
  });
}

function handleSpawnAgentTool(
  ctx: SwarmScanContext,
  tc: ToolItemContext,
  toolInput: Record<string, unknown>,
  outputText: string | undefined,
): void {
  ctx.hasTeamSignal = true;
  const taskName = firstString(toolInput.task_name, toolInput.taskName);
  const message = firstString(toolInput.message, toolInput.prompt);
  const agentType = firstString(toolInput.agent_type, toolInput.agentType);
  const model = firstString(toolInput.model);
  const spawnedMeta = parseSpawnAgentOutput(outputText);
  const targetRef = spawnedMeta.agentPath ?? taskName;
  const targetOwner = targetRef
    ? ctx.ensureSyntheticOwnerFromHandle(lastPathSegment(targetRef) ?? targetRef, {
        source: "team",
        agentPath: spawnedMeta.agentPath ?? (taskName ? `/root/${normalizeHandle(taskName)}` : undefined),
        childThreadId: spawnedMeta.childThreadId,
        parentOwnerId: tc.sourceOwner?.id ?? undefined,
        roleLabel: agentType ? humanizeDisplayName(agentType) : "Teammate",
        model,
        taskName,
        status: tc.item.status === "failed" ? "failed" : "running",
        updatedAt: tc.itemTs,
      })
    : undefined;
  if (targetOwner && message) {
    ctx.orchestratorDelegationsByOwnerId.set(targetOwner.id, {
      title: firstLineTitle(message, targetOwner.name),
      description: message,
    });
    ctx.rawBoard.push({
      id: `tool-dispatch:spawn:${tc.sourceThread.id}:${tc.item.toolCallId || tc.item.id}`,
      kind: "task",
      fromOwnerId: tc.sourceOwner?.id ?? null,
      fromHandle: tc.sourceOwner?.handle ?? "coordinator",
      toOwnerIds: [targetOwner.id],
      toHandles: [targetOwner.handle],
      text: message,
      timestamp: tc.turnStartTs || tc.itemTs,
      source: "tool_dispatch",
      order: ctx.nextOrder(),
    });
  }
}

function handleFollowupTaskTool(ctx: SwarmScanContext, tc: ToolItemContext, toolInput: Record<string, unknown>): void {
  ctx.hasTeamSignal = true;
  const target = firstString(toolInput.target, toolInput.recipient, toolInput.name);
  const message = firstString(toolInput.message, toolInput.prompt);
  if (!target || !message) {
    return;
  }
  const targetOwner = ctx.findOwnerByRef(target);
  ctx.rawBoard.push({
    id: `tool-dispatch:followup:${tc.sourceThread.id}:${tc.item.toolCallId || tc.item.id}`,
    kind: "task",
    fromOwnerId: tc.sourceOwner?.id ?? null,
    fromHandle: tc.sourceOwner?.handle ?? "coordinator",
    toOwnerIds: targetOwner ? [targetOwner.id] : [],
    toHandles: [targetOwner?.handle ?? normalizeHandle(lastPathSegment(target) ?? target)],
    text: message,
    timestamp: tc.itemTs,
    source: "tool_dispatch",
    order: ctx.nextOrder(),
  });
}

function handleSendMessageTool(ctx: SwarmScanContext, tc: ToolItemContext, toolInput: Record<string, unknown>): void {
  const target = firstString(
    toolInput.target,
    toolInput.Recipient,
    toolInput.recipient,
    toolInput.Name,
    toolInput.name,
    toolInput.ConversationId,
    toolInput.conversationId,
  );
  const message = firstString(toolInput.message, toolInput.Message, toolInput.prompt, toolInput.Prompt, toolInput.text);
  if (toolInput.Recipient !== undefined || toolInput.ConversationId !== undefined) {
    ctx.hasOrchestratorSignal = true;
  } else if (toolInput.target !== undefined) {
    ctx.hasTeamSignal = true;
  }
  if (!target || !message) {
    return;
  }
  const targetOwner = ctx.findOwnerByRef(target);
  const targetHandle = targetOwner?.handle ?? normalizeHandle(lastPathSegment(target) ?? target);
  ctx.rawBoard.push({
    id: `tool-dispatch:send:${tc.sourceThread.id}:${tc.item.toolCallId || tc.item.id}`,
    kind: inferMessageBoardKind(message, "message"),
    fromOwnerId: tc.sourceOwner?.id ?? null,
    fromHandle: tc.sourceOwner?.handle ?? "coordinator",
    toOwnerIds: targetOwner ? [targetOwner.id] : [],
    toHandles: [targetHandle],
    text: message,
    timestamp: tc.itemTs,
    source: "tool_dispatch",
    order: ctx.nextOrder(),
  });
}

function handleOrchestratorSwarmTool(
  ctx: SwarmScanContext,
  tc: ToolItemContext,
  toolInput: Record<string, unknown>,
  outputText: string | undefined,
): void {
  ctx.hasOrchestratorSignal = true;
  const action = (firstString(toolInput.action, toolInput.Action) ?? "").toLowerCase();
  if (action === "title") {
    const title = firstString(toolInput.title, toolInput.Title);
    if (title) {
      ctx.explicitSwarmTitle = title;
    }
    return;
  }

  if (action === "add") {
    handleOrchestratorSwarmAdd(ctx, tc, toolInput, outputText);
    return;
  }

  if (action === "model") {
    const targetName = firstString(toolInput.name, toolInput.Name);
    const model = firstString(toolInput.model, toolInput.Model);
    if (model) {
      const targetOwner = targetName ? ctx.findOwnerByRef(targetName) : ctx.coordinatorOwner;
      if (targetOwner) {
        targetOwner.model = model;
        targetOwner.updatedAt = Math.max(targetOwner.updatedAt, tc.itemTs);
      }
    }
    return;
  }

  if (action === "kill") {
    const targetName = firstString(toolInput.name, toolInput.Name);
    if (!targetName) {
      return;
    }
    const targetOwner = ctx.findOwnerByRef(targetName);
    if (!targetOwner) {
      return;
    }
    if (targetOwner.status !== "failed") {
      targetOwner.status = "cancelled";
    }
    targetOwner.updatedAt = Math.max(targetOwner.updatedAt, tc.itemTs);
    for (const issue of ctx.rawIssues) {
      if (issue.source === "delegation" && issue.ownerId === targetOwner.id) {
        issue.status = "failed";
        issue.updatedAt = Math.max(issue.updatedAt, tc.itemTs);
      }
    }
    ctx.rawBoard.push({
      id: `tool-dispatch:swarm-kill:${tc.item.toolCallId || tc.item.id}`,
      kind: "lifecycle",
      fromOwnerId: tc.sourceOwner?.id ?? null,
      fromHandle: tc.sourceOwner?.handle ?? "coordinator",
      toOwnerIds: [targetOwner.id],
      toHandles: [targetOwner.handle],
      text: `Stopped @${targetOwner.handle}`,
      timestamp: tc.itemTs,
      source: "lifecycle",
      order: ctx.nextOrder(),
    });
  }
}

function handleOrchestratorSwarmAdd(
  ctx: SwarmScanContext,
  tc: ToolItemContext,
  toolInput: Record<string, unknown>,
  outputText: string | undefined,
): void {
  const baseName = firstString(toolInput.name, toolInput.Name, toolInput.title, toolInput.Title) ?? "worker";
  const brief = firstString(
    toolInput.brief,
    toolInput.Brief,
    toolInput.prompt,
    toolInput.Prompt,
    toolInput.description,
  );
  const rawModel = firstString(toolInput.model, toolInput.Model);
  const model = rawModel && rawModel.toLowerCase() !== "inherit" ? rawModel : undefined;
  const workspace = firstString(toolInput.workspace, toolInput.Workspace);
  const tasks = extractStringArray(toolInput.tasks);
  const replicaCount =
    typeof toolInput.n === "number" && Number.isInteger(toolInput.n) && toolInput.n > 1 ? toolInput.n : 0;
  const traceId = `orchestrator:${tc.item.toolCallId || tc.item.id}`;
  const status = ownerStatusFromToolItem(tc.item, tc.turn);
  const destination: SubagentDestination | undefined =
    workspace === "share" || workspace === "branch" ? { kind: "local_worktree", label: workspace } : undefined;

  const shardSpecs: Array<{ handleSeed: string; taskText?: string }> =
    tasks.length > 0
      ? tasks.map((taskText, idx) => ({ handleSeed: `${baseName}-${idx + 1}`, taskText }))
      : replicaCount > 1
        ? Array.from({ length: replicaCount }, (_, idx) => ({ handleSeed: `${baseName}-${idx + 1}` }))
        : [{ handleSeed: baseName }];

  if (shardSpecs.length > 1) {
    ctx.shardedOrchestratorTraceIds.add(traceId);
  }

  for (const [shardIndex, spec] of shardSpecs.entries()) {
    const handle = ctx.allocateHandle(spec.handleSeed);
    const ownerId = shardSpecs.length > 1 ? `${traceId}:shard:${shardIndex + 1}` : traceId;
    const owner = ctx.registerOwner({
      id: ownerId,
      handle,
      name: humanizeDisplayName(spec.handleSeed),
      role: "worker",
      roleLabel: "Worker",
      status,
      source: "orchestrator",
      traceId,
      ...(model ? { model } : {}),
      ...(destination ? { destination } : {}),
      ...(spec.taskText || brief ? { latestActivity: compactSnippet(spec.taskText ?? brief) || undefined } : {}),
      ...(status === "failed" ? { errorSummary: tc.item.error || outputText || "Failed" } : {}),
      updatedAt: tc.itemTs,
      issueCount: 0,
      activeIssueCount: 0,
    });

    const issueTitle = spec.taskText
      ? firstLineTitle(spec.taskText, owner.name)
      : brief
        ? firstLineTitle(brief, owner.name)
        : owner.name;
    const issueDesc = spec.taskText && brief ? `${spec.taskText}\n\n${brief}` : (spec.taskText ?? brief ?? undefined);
    ctx.rawIssues.push({
      id: `delegation:swarm:${tc.item.toolCallId || tc.item.id}:${shardIndex + 1}`,
      title: issueTitle,
      ...(issueDesc && issueDesc !== issueTitle ? { description: issueDesc } : {}),
      status: mapOwnerStatusToIssueStatus(status),
      source: "delegation",
      ownerId: owner.id,
      ownerHandle: owner.handle,
      ownerName: owner.name,
      traceId,
      updatedAt: tc.itemTs,
      order: ctx.nextOrder(),
    });

    const dispatchBody =
      spec.taskText && brief ? `${spec.taskText}\n\n${brief}` : (spec.taskText ?? brief ?? `Assigned @${owner.handle}`);
    ctx.rawBoard.push({
      id: `tool-dispatch:swarm-add:${tc.item.toolCallId || tc.item.id}:${shardIndex + 1}`,
      kind: "task",
      fromOwnerId: tc.sourceOwner?.id ?? null,
      fromHandle: tc.sourceOwner?.handle ?? "coordinator",
      toOwnerIds: [owner.id],
      toHandles: [owner.handle],
      text: dispatchBody,
      timestamp: tc.turnStartTs || tc.itemTs,
      source: "tool_dispatch",
      order: ctx.nextOrder(),
    });
  }
}

function handlePostMessageTool(ctx: SwarmScanContext, tc: ToolItemContext, toolInput: Record<string, unknown>): void {
  ctx.hasOrchestratorSignal = true;
  const text = firstString(toolInput.text, toolInput.Text, toolInput.message, toolInput.Message);
  const channel = firstString(toolInput.channel, toolInput.Channel);
  if (channel) {
    ctx.channelSet.add(channel);
  }
  if (!text) {
    return;
  }
  const mentions = extractMentionHandles(text);
  const toOwnerIds = mentions.map((handle) => ctx.findOwnerByRef(handle)?.id).filter((id): id is string => Boolean(id));
  ctx.rawBoard.push({
    id: `tool-dispatch:post-message:${tc.sourceThread.id}:${tc.item.toolCallId || tc.item.id}`,
    kind: inferMessageBoardKind(text, "message"),
    ...(channel ? { channel } : {}),
    fromOwnerId: tc.sourceOwner?.id ?? null,
    fromHandle: tc.sourceOwner?.handle ?? "coordinator",
    toOwnerIds,
    toHandles: mentions,
    text,
    timestamp: tc.itemTs,
    source: "tool_dispatch",
    order: ctx.nextOrder(),
  });
}

function handleReadBoardTool(
  ctx: SwarmScanContext,
  tc: ToolItemContext,
  outputText: string | undefined,
  seenReadBoardKeys: Set<string>,
): void {
  const parsedMessages = outputText ? parseOrchestratorBoardOutput(outputText) : [];
  if (parsedMessages.length === 0) {
    return;
  }
  ctx.hasOrchestratorSignal = true;
  for (const msg of parsedMessages) {
    const dedupeKey = `${msg.seq ?? ""}|${normalizeHandle(msg.agent)}|${normalizeTextForDedupe(msg.text)}`;
    if (seenReadBoardKeys.has(dedupeKey)) {
      continue;
    }
    seenReadBoardKeys.add(dedupeKey);
    const fromOwner = ctx.ensureSyntheticOwnerFromHandle(msg.agent, {
      source: "orchestrator",
      status: msg.isDone ? "completed" : "idle",
      updatedAt: msg.timestamp || tc.itemTs,
    });
    const mentions = extractMentionHandles(msg.text);
    const toOwnerIds = mentions
      .map((handle) => ctx.findOwnerByRef(handle)?.id)
      .filter((id): id is string => Boolean(id));
    ctx.rawBoard.push({
      id: `read-board:${msg.seq ?? tc.item.id}:${fromOwner.handle}:${ctx.nextOrder()}`,
      kind: msg.kind,
      fromOwnerId: fromOwner.id,
      fromHandle: fromOwner.handle,
      toOwnerIds,
      toHandles: mentions,
      text: msg.text,
      timestamp: msg.timestamp || tc.itemTs,
      source: "board_post",
      order: ctx.nextOrder(),
    });
  }
}

function handleInvokeSubagentTool(
  ctx: SwarmScanContext,
  tc: ToolItemContext,
  toolKind: "invoke_subagent" | "run_workflow",
  toolInput: Record<string, unknown>,
  outputText: string | undefined,
): void {
  ctx.hasOrchestratorSignal = true;
  const traceId = `orchestrator:${tc.item.toolCallId || tc.item.id}`;
  const prompt = firstString(toolInput.Prompt, toolInput.prompt, toolInput.Description, toolInput.description);
  const title =
    firstString(
      toolInput.Name,
      toolInput.name,
      toolInput.Role,
      toolInput.role,
      toolInput.Title,
      toolInput.title,
      toolInput.Description,
      toolInput.description,
    ) ?? (toolKind === "run_workflow" ? "Workflow" : "Subagent");
  const conversationId = extractConversationIdLoose(outputText);
  const status = ownerStatusFromToolItem(tc.item, tc.turn);
  const rawModel = firstString(toolInput.Model, toolInput.model);
  const model = rawModel && rawModel.toLowerCase() !== "inherit" ? rawModel : undefined;
  const handle = ctx.allocateHandle(title);
  const owner = ctx.registerOwner(
    {
      id: traceId,
      handle,
      name: humanizeDisplayName(title),
      role: "worker",
      roleLabel: toolKind === "run_workflow" ? "Workflow" : "Subagent",
      status,
      source: "orchestrator",
      traceId,
      ...(model ? { model } : {}),
      ...(prompt ? { latestActivity: compactSnippet(prompt) || undefined } : {}),
      ...(status === "failed" ? { errorSummary: tc.item.error || outputText || "Failed" } : {}),
      updatedAt: tc.itemTs,
      issueCount: 0,
      activeIssueCount: 0,
    },
    { conversationId },
  );

  if (prompt) {
    ctx.orchestratorDelegationsByOwnerId.set(owner.id, {
      title: firstLineTitle(prompt, owner.name),
      description: prompt,
    });
    ctx.rawBoard.push({
      id: `tool-dispatch:${toolKind}:${tc.item.toolCallId || tc.item.id}`,
      kind: "task",
      fromOwnerId: tc.sourceOwner?.id ?? null,
      fromHandle: tc.sourceOwner?.handle ?? "coordinator",
      toOwnerIds: [owner.id],
      toHandles: [owner.handle],
      text: prompt,
      timestamp: tc.turnStartTs || tc.itemTs,
      source: "tool_dispatch",
      order: ctx.nextOrder(),
    });
  }
}
