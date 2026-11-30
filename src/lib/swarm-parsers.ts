import type { RoderItem, RoderTurn } from "@/types/roder";
import type {
  SwarmBoardEntryKind,
  SwarmIssueStatus,
  SwarmOwnerStatus,
  TeamMailboxMessage,
  TeamMemberDescriptor,
  TeamMemberStatus,
  TokenUsageSummary,
} from "@/types/swarm";
import { normalizedTimestamp } from "@/lib/relative-age";
import { humanizeTeamMemberName } from "@/lib/subagent-traces";
import { readRecordedTokenUsage } from "@/lib/thread-usage";
import { canonicalToolName } from "@/lib/tool-display";

export type BoardWorkState = {
  status: "open" | "claimed" | "completed";
  owner?: string | null;
  evidence?: string | null;
};

export type ParsedBoardPost = {
  id: string;
  channel: string;
  author: string;
  text: string;
  replyTo: string | null;
  work: BoardWorkState | null;
  createdAt: number;
};

export type BoardPostObservation = {
  post: ParsedBoardPost;
  action: string;
  observedAt: number;
  order: number;
  actorMemberRef: string;
  readOnly: boolean;
  isPreviewOnly: boolean;
};

export type ParsedSwarmSubagentXml = {
  agentId?: string;
  item?: string;
  outcome?: string;
  state?: string;
  mode?: string;
  body: string;
};

export type ParsedAgentSwarmXml = {
  summary?: string;
  subagents: ParsedSwarmSubagentXml[];
};

export type ParsedLedgerTask = {
  id: string;
  content: string;
  status: SwarmIssueStatus;
  evidence?: string;
};

export type ParsedOrchestratorBoardMessage = {
  seq?: number;
  agent: string;
  text: string;
  timestamp: number;
  kind: SwarmBoardEntryKind;
  isDone: boolean;
};

const SNIPPET_MAX_CHARS = 200;

export function processAgentMessageBoardTool(
  toolInput: Record<string, unknown>,
  outputText: string | undefined,
  observedAt: number,
  actorMemberRef: string,
  channelSet: Set<string>,
  observations: BoardPostObservation[],
  nextOrder: () => number,
): void {
  const action = (firstString(toolInput.action) ?? "").toLowerCase();
  const inputChannel = firstString(toolInput.channel);
  if (inputChannel) {
    channelSet.add(inputChannel);
  }
  if (!outputText) {
    return;
  }
  const parsed = tryParseJsonRecord(outputText);
  if (!parsed) {
    return;
  }

  if (Array.isArray(parsed.channels)) {
    for (const entry of parsed.channels) {
      if (isRecord(entry)) {
        const name = firstString(entry.channel, entry.name);
        if (name) {
          channelSet.add(name);
        }
      } else if (typeof entry === "string" && entry.trim()) {
        channelSet.add(entry.trim());
      }
    }
    return;
  }

  if (Array.isArray(parsed.posts)) {
    for (const rawPost of parsed.posts) {
      const post = parseBoardPostRecord(rawPost, observedAt);
      if (!post) {
        continue;
      }
      if (post.channel) {
        channelSet.add(post.channel);
      }
      observations.push({
        post,
        action: action || "list_posts",
        observedAt,
        order: nextOrder(),
        actorMemberRef,
        readOnly: true,
        isPreviewOnly: isRecord(rawPost) && typeof rawPost.text !== "string",
      });
    }
    return;
  }

  const post = parseBoardPostRecord(parsed, observedAt);
  if (post) {
    if (post.channel) {
      channelSet.add(post.channel);
    }
    const inferredAction = action || inferBoardPostAction(post);
    observations.push({
      post,
      action: inferredAction,
      observedAt,
      order: nextOrder(),
      actorMemberRef,
      readOnly: inferredAction === "read_post" || inferredAction === "list_posts",
      isPreviewOnly: false,
    });
    return;
  }

  const singleChannel = firstString(parsed.channel);
  if (singleChannel) {
    channelSet.add(singleChannel);
  }
}

export function parseBoardPostRecord(value: unknown, fallbackTs: number): ParsedBoardPost | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = firstString(value.id, value.post_id, value.postId);
  const author = firstString(value.author);
  const text = firstString(value.text, value.text_preview, value.textPreview);
  if (!id || !author || text === undefined) {
    return null;
  }
  const channel = firstString(value.channel) ?? "main";
  const replyTo = firstString(value.reply_to, value.replyTo) ?? null;
  const createdAt = parseDateMs(value.created_at ?? value.createdAt) ?? fallbackTs;
  const work = parseBoardWorkState(value.work);
  return { id, channel, author, text, replyTo, work, createdAt };
}

export function parseBoardWorkState(value: unknown): BoardWorkState | null {
  if (!isRecord(value)) {
    return null;
  }
  const status = firstString(value.status)?.toLowerCase();
  if (status !== "open" && status !== "claimed" && status !== "completed") {
    return null;
  }
  return {
    status,
    owner: firstString(value.owner) ?? null,
    evidence: firstString(value.evidence) ?? null,
  };
}

function inferBoardPostAction(post: ParsedBoardPost): string {
  if (post.work?.status === "completed") {
    return "complete";
  }
  if (post.work?.status === "claimed") {
    return "claim";
  }
  return "post";
}

export function shouldAdvanceBoardWork(
  current: BoardWorkState | null,
  incoming: BoardWorkState | null,
  action: string,
  readOnly: boolean,
): boolean {
  if (!incoming) {
    return false;
  }
  if (!current) {
    return true;
  }
  if (action === "release") {
    return true;
  }
  const rank = (status: BoardWorkState["status"]): number =>
    status === "completed" ? 3 : status === "claimed" ? 2 : 1;
  const currentRank = rank(current.status);
  const incomingRank = rank(incoming.status);
  if (incomingRank > currentRank) {
    return true;
  }
  if (incomingRank === currentRank) {
    if (!readOnly) {
      return true;
    }
    return Boolean((incoming.evidence && !current.evidence) || (incoming.owner && !current.owner));
  }
  return false;
}

export function boardActionToEntryKind(action: string, work: BoardWorkState | null): SwarmBoardEntryKind {
  switch (action) {
    case "claim":
    case "release":
      return "claim";
    case "handoff":
      return "handoff";
    case "complete":
      return "final_answer";
    case "post":
      return work ? "task" : "message";
    default:
      return work?.status === "completed" ? "final_answer" : work ? "task" : "message";
  }
}

export function formatBoardActionText(action: string, post: ParsedBoardPost, workOwnerHandle: string | null): string {
  const title = firstLineTitle(post.text, post.id);
  switch (action) {
    case "claim":
      return `Claimed "${title}"`;
    case "release":
      return `Released "${title}" back to open`;
    case "handoff":
      return workOwnerHandle ? `Handed off "${title}" to @${workOwnerHandle}` : `Handed off "${title}"`;
    case "complete":
      return post.work?.evidence ? `Completed "${title}": ${post.work.evidence}` : `Completed "${title}"`;
    default:
      return post.text;
  }
}

export function parseAgentSwarmResultXml(output: string): ParsedAgentSwarmXml | null {
  if (!output.includes("<agent_swarm_result") && !output.includes("<subagent")) {
    return null;
  }
  const summaryMatch = /<summary>([\s\S]*?)<\/summary>/iu.exec(output);
  const summary = summaryMatch ? unescapeXml(summaryMatch[1]).trim() : undefined;

  const subagents: ParsedSwarmSubagentXml[] = [];
  const tagPattern = /<subagent\b([^>]*?)(?:\/>|>([\s\S]*?)<\/subagent>)/giu;
  for (const match of output.matchAll(tagPattern)) {
    const attrs = parseXmlAttributes(match[1] ?? "");
    const body = unescapeXml(match[2] ?? "").trim();
    subagents.push({
      ...(attrs.agent_id ? { agentId: attrs.agent_id } : {}),
      ...(attrs.item ? { item: attrs.item } : {}),
      ...(attrs.outcome ? { outcome: attrs.outcome.toLowerCase() } : {}),
      ...(attrs.state ? { state: attrs.state.toLowerCase() } : {}),
      ...(attrs.mode ? { mode: attrs.mode.toLowerCase() } : {}),
      body,
    });
  }

  if (!summary && subagents.length === 0) {
    return null;
  }
  return { ...(summary ? { summary } : {}), subagents };
}

function parseXmlAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern = /([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu;
  for (const match of raw.matchAll(attrPattern)) {
    attrs[match[1]] = unescapeXml(match[2] ?? match[3] ?? "");
  }
  return attrs;
}

function unescapeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

export function parseTaskLedgerInput(input: Record<string, unknown>): ParsedLedgerTask[] {
  const rawTasks = Array.isArray(input.tasks) ? input.tasks : [];
  const tasks: ParsedLedgerTask[] = [];
  for (const [index, entry] of rawTasks.entries()) {
    if (!isRecord(entry)) {
      continue;
    }
    const content = firstString(entry.content, entry.title);
    if (!content) {
      continue;
    }
    const id = firstString(entry.id) ?? `task-${index + 1}`;
    const rawStatus = (firstString(entry.status) ?? "pending").toLowerCase();
    const status: SwarmIssueStatus =
      rawStatus === "in_progress"
        ? "in_progress"
        : rawStatus === "completed"
          ? "completed"
          : rawStatus === "blocked"
            ? "blocked"
            : rawStatus === "failed"
              ? "failed"
              : "open";
    const evidence = firstString(entry.evidence);
    tasks.push({ id, content, status, ...(evidence ? { evidence } : {}) });
  }
  return tasks;
}

export function parseSpawnAgentOutput(output: string | undefined): { agentPath?: string; childThreadId?: string } {
  if (!output) {
    return {};
  }
  const pathMatch = /(\/root(?:\/[A-Za-z0-9._-]+)+)/u.exec(output);
  const threadMatch = /\(thread\s+([A-Za-z0-9._-]+)\)/iu.exec(output);
  return {
    ...(pathMatch?.[1] ? { agentPath: pathMatch[1] } : {}),
    ...(threadMatch?.[1] ? { childThreadId: threadMatch[1] } : {}),
  };
}

export function parseOrchestratorBoardOutput(output: string): ParsedOrchestratorBoardMessage[] {
  const parsed = tryParseJsonRecord(output);
  if (!parsed || !Array.isArray(parsed.messages)) {
    return [];
  }
  const entries: ParsedOrchestratorBoardMessage[] = [];
  for (const item of parsed.messages) {
    if (!isRecord(item)) {
      continue;
    }
    const agent = firstString(item.agent);
    const text = firstString(item.text);
    if (!agent || !text) {
      continue;
    }
    const seq = typeof item.seq === "number" && Number.isFinite(item.seq) ? item.seq : undefined;
    const timestamp = parseDateMs(item.time ?? item.timestamp) ?? 0;
    const rawKind = (firstString(item.kind) ?? "").toLowerCase();
    const isDone = /\[done\]/iu.test(text);
    const kind: SwarmBoardEntryKind =
      rawKind === "brief" ? "task" : isDone ? "final_answer" : inferMessageBoardKind(text, "message");
    entries.push({ seq, agent, text, timestamp, kind, isDone });
  }
  return entries;
}

export function parseTokenUsageSummary(value: unknown): TokenUsageSummary | undefined {
  const recorded = readRecordedTokenUsage(value);
  if (recorded) {
    return {
      promptTokens: recorded.promptTokens,
      completionTokens: recorded.completionTokens,
      totalTokens: recorded.totalTokens,
      ...(recorded.cachedPromptTokens > 0 ? { cachedPromptTokens: recorded.cachedPromptTokens } : {}),
      ...(recorded.cacheCreationPromptTokens > 0
        ? { cacheCreationPromptTokens: recorded.cacheCreationPromptTokens }
        : {}),
    };
  }
  if (!isRecord(value)) {
    return undefined;
  }
  const prompt = nonNegInt(value.promptTokens ?? value.prompt_tokens ?? value.inputTokens ?? value.input_tokens);
  const completion = nonNegInt(
    value.completionTokens ?? value.completion_tokens ?? value.outputTokens ?? value.output_tokens,
  );
  const total = nonNegInt(value.totalTokens ?? value.total_tokens);
  if (prompt === null && completion === null && total === null) {
    return undefined;
  }
  const p = prompt ?? 0;
  const c = completion ?? 0;
  const t = total ?? p + c;
  const cached = nonNegInt(value.cachedPromptTokens ?? value.cached_prompt_tokens);
  const cacheCreation = nonNegInt(value.cacheCreationPromptTokens ?? value.cache_creation_prompt_tokens);
  return {
    promptTokens: p,
    completionTokens: c,
    totalTokens: Math.max(t, p + c),
    ...(cached !== null && cached > 0 ? { cachedPromptTokens: cached } : {}),
    ...(cacheCreation !== null && cacheCreation > 0 ? { cacheCreationPromptTokens: cacheCreation } : {}),
  };
}

export function isTeamLeadMember(member: TeamMemberDescriptor): boolean {
  return member.id === "lead" || member.role === "lead" || member.agentPath === "/root";
}

export function splitTeamMemberName(member: TeamMemberDescriptor): {
  baseName: string;
  displayName: string;
  agentType?: string;
} {
  const raw = member.name?.trim() || member.taskName?.trim() || member.id;
  const colonIndex = raw.indexOf(":");
  if (colonIndex > 0 && colonIndex < raw.length - 1) {
    const left = raw.slice(0, colonIndex).trim();
    const right = raw.slice(colonIndex + 1).trim();
    return { baseName: left, displayName: humanizeDisplayName(left), agentType: right };
  }
  return { baseName: raw, displayName: humanizeDisplayName(raw) };
}

export function mapTeamMemberStatusToOwnerStatus(member: TeamMemberDescriptor, isLead: boolean): SwarmOwnerStatus {
  const status: TeamMemberStatus = member.status;
  switch (status) {
    case "running":
      return "running";
    case "blocked":
      return "blocked";
    case "idle":
      return "idle";
    case "completed":
      return "completed";
    case "failed":
      return "failed";
    case "interrupted":
      return "cancelled";
    case "closed":
      if (member.terminalError) {
        return "failed";
      }
      if (member.finalMessage) {
        return "completed";
      }
      return isLead ? "idle" : "cancelled";
  }
}

export function mapTeamTaskStatus(status: string): SwarmIssueStatus {
  switch (status) {
    case "in_progress":
      return "in_progress";
    case "completed":
      return "completed";
    case "failed":
      return "failed";
    case "pending":
    default:
      return "open";
  }
}

export function mapBoardWorkStatusToIssueStatus(status: BoardWorkState["status"]): SwarmIssueStatus {
  switch (status) {
    case "claimed":
      return "in_progress";
    case "completed":
      return "completed";
    case "open":
    default:
      return "open";
  }
}

export function mapFanoutOutcomeToIssueStatus(
  outcome: string | undefined,
  state: string | undefined,
): SwarmIssueStatus {
  if (state === "not_started") {
    return "open";
  }
  switch (outcome) {
    case "completed":
      return "completed";
    case "failed":
    case "aborted":
      return "failed";
    default:
      return "in_progress";
  }
}

export function mapOwnerStatusToIssueStatus(status: SwarmOwnerStatus): SwarmIssueStatus {
  switch (status) {
    case "running":
      return "in_progress";
    case "waiting_for_approval":
    case "blocked":
      return "blocked";
    case "completed":
      return "completed";
    case "failed":
    case "cancelled":
      return "failed";
    case "queued":
    case "idle":
    default:
      return "open";
  }
}

export function ownerStatusFromToolItem(
  item: Extract<RoderItem, { type: "toolExecution" }>,
  turn: RoderTurn,
): SwarmOwnerStatus {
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

export function mapFinalAnswerStatus(status: string): SwarmOwnerStatus | null {
  switch (status.toLowerCase()) {
    case "completed":
      return "completed";
    case "failed":
      return "failed";
    case "cancelled":
    case "interrupted":
      return "cancelled";
    default:
      return null;
  }
}

export function mapMailboxKindToBoardKind(kind: TeamMailboxMessage["kind"], body: string): SwarmBoardEntryKind {
  if (kind === "NEW_TASK") {
    return "task";
  }
  if (kind === "FINAL_ANSWER") {
    return "final_answer";
  }
  return inferMessageBoardKind(body, "message");
}

export function inferMessageBoardKind(text: string, fallback: SwarmBoardEntryKind): SwarmBoardEntryKind {
  if (/\[done\]/iu.test(text)) {
    return "final_answer";
  }
  if (/\bhandoff\b|\bhanded off\b/iu.test(text)) {
    return "handoff";
  }
  return fallback;
}

export function stripFinalAnswerHeader(text: string): string {
  const report = /^Agent \S+ finished with status (?:Completed|Failed|Cancelled|Interrupted)\./u.exec(text);
  if (!report) {
    return text;
  }
  return text
    .slice(report[0].length)
    .replace(/^\n\nFinal result:\n/u, "")
    .replace(/^\n\n/u, "");
}

export function isBoardNotificationEcho(
  text: string,
  boardPostStates: Map<string, { post: ParsedBoardPost }>,
  boardPostTexts: Set<string>,
): boolean {
  if (boardPostStates.size === 0) {
    return false;
  }
  if (boardPostTexts.has(normalizeTextForDedupe(text))) {
    return true;
  }
  for (const postId of boardPostStates.keys()) {
    if (text.includes(postId) && /board|post|handoff/iu.test(text)) {
      return true;
    }
  }
  return false;
}

export function normalizeToolIdentifier(toolName: string): string {
  const strippedRun = toolName
    .trim()
    .replace(/^run\s+/iu, "")
    .trim();
  if (!strippedRun) {
    return "";
  }
  const loweredRaw = strippedRun.toLowerCase();
  if (loweredRaw === "task_ledger.update") {
    return "task_ledger.update";
  }
  const canonical = canonicalToolName(strippedRun) ?? strippedRun;
  const lowered = canonical.toLowerCase();
  return lowered.includes(":") ? (lowered.split(":").at(-1) ?? lowered) : lowered;
}

export function parentAgentPath(agentPath: string): string | null {
  const parts = agentPath.split("/").filter(Boolean);
  if (parts.length <= 1) {
    return null;
  }
  return `/${parts.slice(0, -1).join("/")}`;
}

export function lastPathSegment(path: string | null | undefined): string | null {
  if (!path) {
    return null;
  }
  const segments = path.split("/").filter(Boolean);
  return segments.at(-1) ?? null;
}

export function normalizeMemberRefToHandle(ref: string): string {
  if (ref === "lead" || ref === "/root") {
    return "coordinator";
  }
  return normalizeHandle(lastPathSegment(ref) ?? ref) || "worker";
}

export function normalizeHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^@/u, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
}

export function humanizeDisplayName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return raw;
  }
  if (trimmed.includes(" ") && /[A-Z]/u.test(trimmed)) {
    return trimmed;
  }
  return humanizeTeamMemberName(trimmed);
}

export function extractMentionHandles(text: string): string[] {
  const seen = new Set<string>();
  const handles: string[] = [];
  const pattern = /(?:^|[\s([{"'])@([a-zA-Z0-9][a-zA-Z0-9_-]{0,31})/gu;
  for (const match of text.matchAll(pattern)) {
    const handle = normalizeHandle(match[1]);
    if (handle && !seen.has(handle)) {
      seen.add(handle);
      handles.push(handle);
    }
  }
  return handles;
}

export function extractConversationIdLoose(output: string | undefined): string | undefined {
  if (!output) {
    return undefined;
  }
  const parsed = tryParseJsonRecord(output);
  if (parsed) {
    const direct = firstString(parsed.conversationId, parsed.conversation_id, parsed.ConversationId);
    if (direct) {
      return direct;
    }
  }
  const match =
    /(?:["']?(?:conversationId|conversation_id|conversation\s+id)["']?\s*[:=]\s*["'`]?)([A-Za-z0-9._-]+)["'`]?/iu.exec(
      output,
    );
  const candidate = match?.[1]?.trim();
  return candidate && candidate !== "null" && candidate !== "undefined" ? candidate : undefined;
}

export function firstLineTitle(text: string, fallback: string): string {
  const line =
    text
      .split(/\r?\n/u)
      .map((entry) => entry.replace(/^[#>*\s-]+/u, "").trim())
      .find(Boolean) ?? "";
  if (!line) {
    return fallback;
  }
  const sentenceMatch = /^(.{16,96}?[.!?])(?:\s|$)/u.exec(line);
  if (sentenceMatch?.[1]) {
    return sentenceMatch[1].replace(/\.$/u, "").trim();
  }
  if (line.length <= 88) {
    return line;
  }
  const slice = line.slice(0, 88);
  const boundary = slice.lastIndexOf(" ");
  const cleanCut = boundary >= 24 ? slice.slice(0, boundary) : slice.slice(0, 87);
  return `${cleanCut.replace(/[,:;.\s-]+$/u, "")}…`;
}

export function compactSnippet(value: string | undefined): string {
  if (!value) {
    return "";
  }
  const collapsed = value.replace(/\s+/gu, " ").trim();
  if (!collapsed) {
    return "";
  }
  return collapsed.length <= SNIPPET_MAX_CHARS ? collapsed : `${collapsed.slice(0, SNIPPET_MAX_CHARS - 1)}…`;
}

export function normalizeTextForDedupe(text: string): string {
  return text.replace(/\s+/gu, " ").trim().toLowerCase();
}

export function parseToolInputRecord(value: unknown): Record<string, unknown> {
  if (isRecord(value)) {
    return value;
  }
  if (typeof value !== "string" || !value.trim()) {
    return {};
  }
  return tryParseJsonRecord(value) ?? {};
}

export function tryParseJsonRecord(value: string): Record<string, unknown> | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isRecord(parsed) ? parsed : null;
    } catch {
      // Fall through to substring extraction.
    }
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed: unknown = JSON.parse(trimmed.slice(start, end + 1));
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function extractStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry === "string" && entry.trim()) {
      items.push(entry.trim());
    }
  }
  return items;
}

export function parseDateMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return normalizedTimestamp(value);
  }
  if (typeof value === "string" && value.trim()) {
    const trimmed = value.trim();
    const isoLike = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/u.test(trimmed) ? trimmed.replace(" ", "T") : trimmed;
    const parsed = Date.parse(isoLike);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function nonNegInt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

export function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

export function rawNonEmptyString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }
  return undefined;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
