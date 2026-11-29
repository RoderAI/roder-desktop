import { basename } from "node:path";
import { count, recordId, text, timestamp, totalTokens, validCost, type UsageRecord } from "./records";

/** Only lines carrying this key are parsed; transcripts are mostly large tool output. */
export const CLAUDE_LINE_MARKERS = ['"usage":'];

export type ClaudeLineResult = { record: UsageRecord } | { skipped: true } | null;

/**
 * Reads one line of a Claude Code session log (`<config>/projects/<project>/<session>.jsonl`).
 * An assistant message is written once per content block with a growing output count, and a
 * resumed session copies earlier messages into a new file, so the id is the message and request.
 */
export function readClaudeLine(value: unknown, path: string): ClaudeLineResult {
  const line = value as {
    message?: { id?: unknown; model?: unknown; usage?: Record<string, unknown> };
    isApiErrorMessage?: unknown;
    timestamp?: unknown;
    sessionId?: unknown;
    cwd?: unknown;
    costUSD?: unknown;
    requestId?: unknown;
  } | null;
  const usage = line?.message?.usage;
  if (!line || !usage || typeof usage !== "object" || line.isApiErrorMessage === true) return null;
  const at = timestamp(line.timestamp);
  if (at === null) return { skipped: true };
  const counts = {
    inputTokens: count(usage.input_tokens),
    outputTokens: count(usage.output_tokens),
    cacheReadTokens: count(usage.cache_read_input_tokens),
    cacheWriteTokens: count(usage.cache_creation_input_tokens),
    reasoningTokens: 0,
  };
  if (totalTokens(counts) === 0) return null;
  const messageId = text(line.message?.id);
  const identity = messageId
    ? `${messageId}:${typeof line.requestId === "string" ? line.requestId : ""}`
    : `${path}:${at}:${JSON.stringify(counts)}`;
  return {
    record: {
      ...counts,
      id: recordId("claude-code", identity),
      sourceId: "claude-code",
      model: text(line.message?.model) ?? "unknown",
      sessionId: text(line.sessionId) ?? basename(path, ".jsonl"),
      projectPath: text(line.cwd),
      at,
      loggedCostUsd: validCost(line.costUSD),
    },
  };
}
