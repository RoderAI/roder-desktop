import type {
  ConversationMessage,
  OrchestratorSubagentMeta,
  OrchestratorSubagentToolKind,
  RoderItem,
  RoderThread,
  RoderTurn,
  SubagentTraceStatus,
  SubagentTraceView,
} from "@/types/roder";
import { normalizedTimestamp } from "@/lib/relative-age";
import { canonicalToolName } from "@/lib/tool-display";

const SNIPPET_MAX_CHARS = 200;

export function parseOrchestratorSubagentTool(
  toolName: string | undefined,
  input: Record<string, unknown>,
  output?: string,
): OrchestratorSubagentMeta | null {
  const toolKind = normalizeOrchestratorToolKind(toolName);
  if (!toolKind) {
    return null;
  }

  const action = firstString(input.Action, input.action);
  const rawModel = firstString(input.Model, input.model);
  const model = rawModel && rawModel.toLowerCase() !== "inherit" ? rawModel : undefined;
  const workspace = firstString(input.Workspace, input.workspace, input.workspace_isolation, input.workspaceIsolation);
  const recipient = firstString(input.Recipient, input.recipient, input.Target, input.target);
  const channel = firstString(input.Channel, input.channel);
  const swarmTitle = toolKind === "swarm" ? firstString(input.Title, input.title) : undefined;
  const tasks =
    toolKind === "swarm"
      ? extractStringList(input.tasks, input.Tasks)
      : toolKind === "agent_swarm"
        ? extractStringList(input.items, input.Items)
        : undefined;
  const n = toolKind === "swarm" ? extractPositiveInt(input.n, input.N) : undefined;
  const fork = toolKind === "swarm" ? firstString(input.Fork, input.fork) : undefined;
  const prompt = firstString(
    input.Prompt,
    input.prompt,
    input.prompt_template,
    input.promptTemplate,
    input.Message,
    input.message,
    input.Text,
    input.text,
    input.brief,
    input.Brief,
    input.Description,
    input.description,
    input.evidence,
    input.query,
  );
  const conversationId = extractConversationId(output);
  const title = resolveTitle(toolKind, input, recipient, channel, prompt);
  const role = resolveRole(toolKind, input);

  return {
    toolKind,
    title,
    role,
    ...(prompt ? { prompt } : {}),
    ...(model ? { model } : {}),
    ...(workspace ? { workspace } : {}),
    ...(recipient ? { recipient } : {}),
    ...(action ? { action } : {}),
    ...(conversationId ? { conversationId } : {}),
    ...(swarmTitle ? { swarmTitle } : {}),
    ...(tasks && tasks.length > 0 ? { tasks } : {}),
    ...(n !== undefined ? { n } : {}),
    ...(fork ? { fork } : {}),
    ...(channel ? { channel } : {}),
  };
}

export function isOrchestratorSubagentTool(toolName: string | undefined): boolean {
  return normalizeOrchestratorToolKind(toolName) !== null;
}

export function summarizeOrchestratorSubagent(
  meta: OrchestratorSubagentMeta,
  status: "running" | "complete" | "failed",
): string {
  const parts = [meta.title];
  if (meta.role && meta.role.toLowerCase() !== meta.title.toLowerCase()) {
    parts.push(meta.role);
  }
  const base = parts.join(" · ");
  return status === "failed" ? `${base} · failed` : base;
}

export function isOrchestratorSubagentMessage(message: ConversationMessage): boolean {
  return Boolean(message.role === "tool" && message.orchestratorSubagent);
}

export function deriveOrchestratorSubagentTraces(thread: RoderThread | undefined): SubagentTraceView[] {
  if (!thread?.turns || thread.turns.length === 0) {
    return [];
  }

  const traces: SubagentTraceView[] = [];
  const traceIndexByConversationId = new Map<string, number>();
  const traceIndexBySwarmName = new Map<string, number>();

  for (const turn of thread.turns) {
    const turnStartMs = normalizedTimestamp(turn.startedAt ?? thread.createdAt ?? 0);
    const turnEndMs = normalizedTimestamp(turn.completedAt ?? turn.startedAt ?? thread.updatedAt ?? 0);

    for (const item of turn.items) {
      if (item.type !== "toolExecution") {
        continue;
      }

      const input = parseToolInputRecord(item.input);
      const outputText = rawNonEmptyString(item.output, item.error);
      const meta = parseOrchestratorSubagentTool(item.toolName, input, outputText);
      if (!meta) {
        continue;
      }

      if (isLaunchedSubagentTool(meta)) {
        const status = traceStatusFromItem(item, turn);
        const prompt = meta.prompt ?? null;
        const output = outputText ?? null;
        const errorSummary = status === "failed" ? item.error || outputText || "Failed" : null;
        const latestActivity = deriveInitialLatestActivity(status, meta, outputText, errorSummary);
        const elapsedMs = computeTurnElapsedMs(turn, turnStartMs, turnEndMs);
        const traceId = `orchestrator:${item.toolCallId || item.id}`;
        const trace: SubagentTraceView = {
          traceId,
          parent: { threadId: thread.id, turnId: turn.id },
          childThreadId: "",
          childTurnId: "",
          title: meta.title,
          role: meta.role,
          ...(meta.model ? { model: meta.model } : {}),
          status,
          elapsedMs,
          latestActivity,
          ...(errorSummary ? { errorSummary } : {}),
          createdAt: turnStartMs,
          updatedAt: turnEndMs || turnStartMs,
          source: "orchestrator",
          prompt,
          output,
        };
        const index = traces.length;
        traces.push(trace);
        if (meta.conversationId) {
          traceIndexByConversationId.set(meta.conversationId, index);
        }
        if (meta.toolKind === "swarm" && meta.title) {
          traceIndexBySwarmName.set(meta.title, index);
        }
        continue;
      }

      if (meta.toolKind === "send_message" && meta.recipient) {
        const targetIndex = traceIndexByConversationId.get(meta.recipient);
        if (targetIndex !== undefined) {
          const existing = traces[targetIndex];
          const snippet = meta.prompt ? compactSnippet(meta.prompt) : undefined;
          traces[targetIndex] = {
            ...existing,
            latestActivity: snippet ? `Message: ${snippet}` : existing.latestActivity,
            updatedAt: Math.max(existing.updatedAt, turnEndMs || turnStartMs),
          };
        }
        continue;
      }

      if (meta.toolKind === "manage_subagents") {
        const action = meta.action?.toLowerCase();
        if (action === "kill_all") {
          for (let index = 0; index < traces.length; index += 1) {
            const existing = traces[index];
            if (
              existing.status === "running" ||
              existing.status === "queued" ||
              existing.status === "waiting_for_approval"
            ) {
              traces[index] = cancelTrace(existing, turnEndMs || turnStartMs);
            }
          }
        } else if (action === "kill") {
          for (const targetId of extractConversationIds(input)) {
            const targetIndex = traceIndexByConversationId.get(targetId);
            if (targetIndex !== undefined) {
              traces[targetIndex] = cancelTrace(traces[targetIndex], turnEndMs || turnStartMs);
            }
          }
        }
        continue;
      }

      if (meta.toolKind === "swarm" && meta.action?.toLowerCase() === "kill") {
        const swarmName = firstString(input.name, input.Name, input.title, input.Title);
        if (swarmName) {
          const targetIndex = traceIndexBySwarmName.get(swarmName);
          if (targetIndex !== undefined) {
            traces[targetIndex] = cancelTrace(traces[targetIndex], turnEndMs || turnStartMs);
          }
        }
      } else if (meta.toolKind === "swarm" && meta.action?.toLowerCase() === "model" && meta.model) {
        const swarmName = firstString(input.name, input.Name);
        if (swarmName) {
          const targetIndex = traceIndexBySwarmName.get(swarmName);
          if (targetIndex !== undefined) {
            const existing = traces[targetIndex];
            traces[targetIndex] = {
              ...existing,
              model: meta.model,
              updatedAt: Math.max(existing.updatedAt, turnEndMs || turnStartMs),
            };
          }
        }
      }
    }
  }

  return traces;
}

export function mergeThreadSubagentTraces(
  nativeTraces: readonly SubagentTraceView[],
  thread: RoderThread | undefined,
): SubagentTraceView[] {
  const derived = deriveOrchestratorSubagentTraces(thread);
  if (derived.length === 0) {
    return [...nativeTraces];
  }
  const seenIds = new Set(nativeTraces.map((trace) => trace.traceId));
  const additional = derived.filter((trace) => !seenIds.has(trace.traceId));
  if (additional.length === 0) {
    return [...nativeTraces];
  }
  return [...nativeTraces, ...additional];
}

function normalizeOrchestratorToolKind(toolName: string | undefined): OrchestratorSubagentToolKind | null {
  if (!toolName) {
    return null;
  }
  const strippedRun = toolName
    .trim()
    .replace(/^run\s+/iu, "")
    .trim();
  if (!strippedRun) {
    return null;
  }
  const canonical = canonicalToolName(strippedRun) ?? strippedRun;
  const lowered = canonical.toLowerCase();
  const tail = lowered.includes(":") ? (lowered.split(":").at(-1) ?? lowered) : lowered;
  switch (tail) {
    case "invoke_subagent":
    case "send_message":
    case "manage_subagents":
    case "define_subagent":
    case "swarm":
    case "run_workflow":
    case "post_message":
    case "read_board":
    case "swarm_wait":
    case "agent_swarm":
    case "agent_message_board":
    case "spawn_agent":
    case "followup_task":
      return tail;
    default:
      return null;
  }
}

function resolveTitle(
  toolKind: OrchestratorSubagentToolKind,
  input: Record<string, unknown>,
  recipient: string | undefined,
  channel: string | undefined,
  prompt: string | undefined,
): string {
  if (toolKind === "run_workflow") {
    return (
      firstString(
        input.Title,
        input.title,
        input.Name,
        input.name,
        input.Description,
        input.description,
        input.Role,
        input.role,
      ) ?? "Subagent"
    );
  }
  if (toolKind === "swarm" || toolKind === "define_subagent" || toolKind === "manage_subagents") {
    return (
      firstString(
        input.Name,
        input.name,
        input.Title,
        input.title,
        input.Role,
        input.role,
        input.Description,
        input.description,
      ) ?? "Subagent"
    );
  }
  if (toolKind === "send_message" || toolKind === "followup_task") {
    return (
      firstString(input.Name, input.name, input.Role, input.role, input.Title, input.title, recipient) ?? "Subagent"
    );
  }
  if (toolKind === "spawn_agent") {
    return (
      firstString(
        input.task_name,
        input.taskName,
        input.Name,
        input.name,
        input.Role,
        input.role,
        input.Title,
        input.title,
      ) ?? "Subagent"
    );
  }
  if (toolKind === "agent_swarm") {
    return (
      firstString(input.Description, input.description, input.Title, input.title, input.Name, input.name) ??
      "Agent swarm"
    );
  }
  if (toolKind === "agent_message_board") {
    return firstString(channel, recipient, input.post_id, input.postId, input.Action, input.action) ?? "Message board";
  }
  if (toolKind === "post_message") {
    return firstString(input.Title, input.title, channel, extractLeadingMention(prompt)) ?? "Message board";
  }
  if (toolKind === "read_board") {
    return input.status === true ? "Board status" : "Read board";
  }
  if (toolKind === "swarm_wait") {
    return "Wait for swarm";
  }
  return (
    firstString(
      input.Role,
      input.role,
      input.Name,
      input.name,
      input.Title,
      input.title,
      input.Description,
      input.description,
    ) ?? "Subagent"
  );
}

function resolveRole(toolKind: OrchestratorSubagentToolKind, input: Record<string, unknown>): string {
  const explicit = firstString(
    input.TypeName,
    input.typeName,
    input.type_name,
    input.agent_type,
    input.agentType,
    input.subagent_type,
    input.subagentType,
  );
  if (explicit) {
    return explicit;
  }
  switch (toolKind) {
    case "swarm":
      return "swarm";
    case "run_workflow":
      return "workflow";
    case "send_message":
      return "send_message";
    case "manage_subagents":
      return "manage_subagents";
    case "post_message":
      return "post_message";
    case "read_board":
      return "read_board";
    case "swarm_wait":
      return "swarm_wait";
    case "agent_swarm":
      return "agent_swarm";
    case "agent_message_board":
      return "agent_message_board";
    case "spawn_agent":
      return "spawn_agent";
    case "followup_task":
      return "followup_task";
    case "define_subagent":
    case "invoke_subagent":
    default:
      return "subagent";
  }
}

function isLaunchedSubagentTool(meta: OrchestratorSubagentMeta): boolean {
  if (meta.toolKind === "swarm") {
    return meta.action?.toLowerCase() === "add";
  }
  return meta.toolKind === "invoke_subagent" || meta.toolKind === "run_workflow" || meta.toolKind === "define_subagent";
}

function traceStatusFromItem(
  item: Extract<RoderItem, { type: "toolExecution" }>,
  turn: RoderTurn,
): SubagentTraceStatus {
  if (item.status === "failed") {
    return "failed";
  }
  if (item.status === "completed") {
    return "completed";
  }
  if (turn.status === "interrupted") {
    return "cancelled";
  }
  if (turn.status === "failed") {
    return "failed";
  }
  return "running";
}

function deriveInitialLatestActivity(
  status: SubagentTraceStatus,
  meta: OrchestratorSubagentMeta,
  outputText: string | undefined,
  errorSummary: string | null,
): string | null {
  if (status === "failed") {
    return errorSummary ? compactSnippet(errorSummary) : null;
  }
  if (status === "completed" && outputText) {
    return compactSnippet(outputText) || null;
  }
  if (meta.prompt) {
    return compactSnippet(meta.prompt) || null;
  }
  return null;
}

function computeTurnElapsedMs(turn: RoderTurn, turnStartMs: number, turnEndMs: number): number {
  if (typeof turn.durationMs === "number" && Number.isFinite(turn.durationMs) && turn.durationMs >= 0) {
    return turn.durationMs;
  }
  if (turnStartMs > 0 && turnEndMs >= turnStartMs) {
    return turnEndMs - turnStartMs;
  }
  return 0;
}

function cancelTrace(trace: SubagentTraceView, at: number): SubagentTraceView {
  return {
    ...trace,
    status: "cancelled",
    exitReason: "Cancelled",
    latestActivity: "Cancelled",
    updatedAt: Math.max(trace.updatedAt, at),
  };
}

function extractConversationId(output: string | undefined): string | undefined {
  if (!output) {
    return undefined;
  }
  const trimmed = output.trim();
  if (!trimmed) {
    return undefined;
  }

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const fromJson = findConversationIdInValue(parsed, 0);
      if (fromJson) {
        return fromJson;
      }
    } catch {
      // Fall through to text pattern matching for wrapped or partial output.
    }
  }

  const pattern =
    /(?:["']?(?:conversationId|conversation_id|conversation\s+id)["']?\s*[:=]\s*["'`]?)([A-Za-z0-9._-]+)["'`]?/iu;
  const match = pattern.exec(trimmed);
  const candidate = match?.[1]?.trim();
  if (!candidate || candidate === "null" || candidate === "undefined") {
    return undefined;
  }
  return candidate;
}

function findConversationIdInValue(value: unknown, depth: number): string | undefined {
  if (depth > 4 || !value || typeof value !== "object") {
    return undefined;
  }
  if (Array.isArray(value)) {
    for (const element of value) {
      const found = findConversationIdInValue(element, depth + 1);
      if (found) {
        return found;
      }
    }
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const direct = firstString(record.conversationId, record.conversation_id, record.ConversationId);
  if (direct) {
    return direct;
  }
  for (const nested of Object.values(record)) {
    const found = findConversationIdInValue(nested, depth + 1);
    if (found) {
      return found;
    }
  }
  return undefined;
}

function extractConversationIds(input: Record<string, unknown>): string[] {
  const candidates = [
    input.ConversationIds,
    input.conversationIds,
    input.conversation_ids,
    input.ConversationId,
    input.conversationId,
    input.conversation_id,
  ];
  const ids: string[] = [];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      ids.push(candidate.trim());
    } else if (Array.isArray(candidate)) {
      for (const entry of candidate) {
        if (typeof entry === "string" && entry.trim()) {
          ids.push(entry.trim());
        }
      }
    }
  }
  return ids;
}

function parseToolInputRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== "string" || !value.trim()) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function rawNonEmptyString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }
  return undefined;
}

function compactSnippet(value: string): string {
  const collapsed = value.replace(/\s+/gu, " ").trim();
  if (!collapsed) {
    return "";
  }
  return collapsed.length <= SNIPPET_MAX_CHARS ? collapsed : `${collapsed.slice(0, SNIPPET_MAX_CHARS - 1)}…`;
}

function extractStringList(...values: unknown[]): string[] | undefined {
  for (const value of values) {
    if (!Array.isArray(value)) {
      continue;
    }
    const items = value
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (items.length > 0) {
      return items;
    }
  }
  return undefined;
}

function extractPositiveInt(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (typeof value === "number" && Number.isInteger(value) && value > 0) {
      return value;
    }
  }
  return undefined;
}

function extractLeadingMention(text: string | undefined): string | undefined {
  if (!text) {
    return undefined;
  }
  const match = /^\s*(@[A-Za-z0-9._-]+)/u.exec(text);
  return match?.[1];
}
