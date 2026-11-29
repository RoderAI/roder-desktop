import { count, recordId, text, timestamp, totalTokens, type UsageRecord } from "./records";

/** Only these events matter; the rest of a rollout is prompts and tool output. */
export const CODEX_LINE_MARKERS = ['"token_count"', '"turn_context"', '"session_meta"'];

/** Carried from line to line, and saved so a grown file resumes where the last scan stopped. */
export type CodexLogState = {
  model: string;
  cwd: string | null;
  sessionId: string | null;
  /** The last cumulative `total_tokens`, to drop a repeated event and to derive a delta. */
  previous: CodexCount | null;
};

type CodexCount = { input: number; cached: number; output: number; reasoning: number; total: number };

export function initialCodexState(fallbackSessionId: string): CodexLogState {
  return { model: "gpt-5", cwd: null, sessionId: fallbackSessionId, previous: null };
}

function codexCount(value: unknown): CodexCount | null {
  if (!value || typeof value !== "object") return null;
  const usage = value as Record<string, unknown>;
  return {
    input: count(usage.input_tokens),
    cached: count(usage.cached_input_tokens ?? usage.cache_read_input_tokens),
    output: count(usage.output_tokens),
    reasoning: count(usage.reasoning_output_tokens),
    total: count(usage.total_tokens),
  };
}

function subtract(left: CodexCount, right: CodexCount): CodexCount {
  return {
    input: Math.max(0, left.input - right.input),
    cached: Math.max(0, left.cached - right.cached),
    output: Math.max(0, left.output - right.output),
    reasoning: Math.max(0, left.reasoning - right.reasoning),
    total: Math.max(0, left.total - right.total),
  };
}

export type CodexLineResult = { record: UsageRecord } | { skipped: true } | null;

/**
 * Reads one line of a Codex rollout (`<codex home>/sessions/YYYY/MM/DD/rollout-*.jsonl`) and
 * updates `state`. A `token_count` event carries the last request's usage and the session's
 * running total. Codex repeats the event when only the rate limits changed, so an event whose
 * total did not move is not counted again.
 */
export function readCodexLine(value: unknown, state: CodexLogState): CodexLineResult {
  const line = value as { type?: unknown; timestamp?: unknown; payload?: Record<string, unknown> } | null;
  const payload = line?.payload;
  if (!line || !payload || typeof payload !== "object") return null;
  if (line.type === "session_meta" || line.type === "turn_context") {
    state.cwd = text(payload.cwd) ?? state.cwd;
    if (line.type === "session_meta") state.sessionId = text(payload.id) ?? state.sessionId;
  }
  const info = (payload.info ?? null) as Record<string, unknown> | null;
  const metadata = (value: unknown) => text((value as { model?: unknown } | null | undefined)?.model);
  state.model =
    text(info?.model) ??
    text(info?.model_name) ??
    metadata(info?.metadata) ??
    text(payload.model) ??
    metadata(payload.metadata) ??
    state.model;
  if (line.type !== "event_msg" || payload.type !== "token_count" || !info) return null;

  const totals = codexCount(info.total_token_usage);
  const previous = state.previous;
  if (totals) state.previous = totals;
  if (totals && previous && totals.total === previous.total) return null;
  const last = codexCount(info.last_token_usage) ?? (totals ? (previous ? subtract(totals, previous) : totals) : null);
  if (!last) return null;

  // `input_tokens` includes cached input and `output_tokens` includes reasoning.
  const cached = Math.min(last.cached, last.input);
  const reasoning = Math.min(last.reasoning, last.output);
  const counts = {
    inputTokens: last.input - cached,
    outputTokens: last.output - reasoning,
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
    reasoningTokens: reasoning,
  };
  if (totalTokens(counts) === 0) return null;
  const at = timestamp(line.timestamp);
  if (at === null) return { skipped: true };
  return {
    record: {
      ...counts,
      // No session in the identity: a forked session replays its parent's events in a new file.
      id: recordId("codex", `${at}:${state.model}:${JSON.stringify(counts)}:${last.total}`),
      sourceId: "codex",
      model: state.model,
      sessionId: state.sessionId,
      projectPath: state.cwd,
      at,
      loggedCostUsd: null,
    },
  };
}
