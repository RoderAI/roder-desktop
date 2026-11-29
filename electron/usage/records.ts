import { createHash } from "node:crypto";
import type { UsageSourceId, UsageTokenCounts } from "../../src/types/usage";

/** One model response (Claude Code, Codex) or one day of a thread's model use (Roder). */
export type UsageRecord = UsageTokenCounts & {
  /** Stable across rescans: derived from the source's own identity, never file order. */
  id: number;
  sourceId: UsageSourceId;
  model: string;
  sessionId: string | null;
  projectPath: string | null;
  at: number;
  /** A cost the source logged itself. It wins over an estimate. */
  loggedCostUsd: number | null;
};

export const SOURCE_LABELS: Record<UsageSourceId, string> = {
  roder: "Roder",
  "claude-code": "Claude Code",
  codex: "Codex",
};

/** A 52-bit number from the identity's SHA-256, so a large history stays cheap to hold. */
export function recordId(sourceId: UsageSourceId, identity: string): number {
  const digest = createHash("sha256").update(sourceId).update("\0").update(identity).digest();
  return digest.readUIntBE(0, 6) * 16 + (digest[6]! >> 4);
}

export function totalTokens(counts: UsageTokenCounts): number {
  return (
    counts.inputTokens + counts.outputTokens + counts.cacheReadTokens + counts.cacheWriteTokens + counts.reasoningTokens
  );
}

/** Token counts arrive as numbers or numeric strings; anything else is zero. */
export function count(value: unknown): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

export function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** ISO strings, epoch seconds or epoch milliseconds. */
export function timestamp(value: unknown): number | null {
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.abs(value) < 10_000_000_000 ? value * 1000 : value;
}

export function validCost(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
