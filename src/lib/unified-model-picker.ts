import type { ModelPickerGroup, ModelPickerItem } from "@/lib/model-picker";
import { formatModelRef } from "@/lib/model-ref";
import type { AgentBackendId, ReasoningEffort } from "@/types/roder";

/** Display order for harnesses in the composer picker and settings. */
export const HARNESS_ORDER: readonly AgentBackendId[] = ["roder", "claude-code", "codex", "antigravity", "pi"];

/** Roder's service tier for Fast mode. The engine forwards it to OpenAI-compatible Responses providers. */
export const FAST_MODE_SERVICE_TIER = "priority";

// Providers whose Roder engine forwards a thread's service tier (see roder-ext-openai-responses).
const fastModeProviders = new Set(["openai", "codex", "openrouter"]);

export type HarnessEntry = { key: string; harness: AgentBackendId; item: ModelPickerItem };
export type HarnessGroup = { harness: AgentBackendId; label: string; entries: HarnessEntry[] };

export function harnessLabel(harness: AgentBackendId): string {
  if (harness === "claude-code") return "Claude Code";
  if (harness === "codex") return "Codex";
  if (harness === "antigravity") return "Antigravity";
  if (harness === "pi") return "Pi";
  return "Roder";
}

export function harnessEntryKey(harness: AgentBackendId, item: ModelPickerItem): string {
  return item.type === "auto"
    ? `${harness}:auto:${item.option.id}`
    : `${harness}:${item.model.modelProvider}:${item.model.id}`;
}

/**
 * Regroups the model picker's provider groups by the harness that runs each model. Models from the
 * active backend have no target backend; models from other connected backends carry theirs.
 */
export function buildHarnessCatalog(groups: ModelPickerGroup[], activeBackend: AgentBackendId): HarnessGroup[] {
  const byHarness = new Map<AgentBackendId, HarnessEntry[]>();
  const seen = new Set<string>();
  for (const group of groups) {
    for (const item of group.items) {
      if (item.type === "setup") continue;
      const harness = item.type === "model" && item.targetBackend ? item.targetBackend : activeBackend;
      const key = harnessEntryKey(harness, item);
      if (seen.has(key)) continue;
      seen.add(key);
      byHarness.set(harness, [...(byHarness.get(harness) ?? []), { key, harness, item }]);
    }
  }
  const ordered = [...HARNESS_ORDER, ...[...byHarness.keys()].filter((harness) => !HARNESS_ORDER.includes(harness))];
  return ordered.flatMap((harness) => {
    const entries = byHarness.get(harness);
    return entries?.length ? [{ harness, label: harnessLabel(harness), entries }] : [];
  });
}

export function harnessEntrySearchText(entry: Pick<HarnessEntry, "harness" | "item">): string {
  const { item } = entry;
  const harness = harnessLabel(entry.harness);
  if (item.type === "auto") {
    return `${item.option.label} ${item.option.id} ${item.option.routerId} auto ${harness}`;
  }
  const { model } = item;
  const ref = model.modelRef || formatModelRef(model);
  return `${model.displayName ?? ""} ${model.name} ${model.id} ${model.modelProvider} ${model.upstreamProvider ?? ""} ${ref} ${harness}`;
}

/** Keeps entries whose search text contains every word of the query, optionally on one harness. */
export function filterHarnessCatalog(catalog: HarnessGroup[], query: string, harness?: AgentBackendId): HarnessGroup[] {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return catalog.flatMap((group) => {
    if (harness && group.harness !== harness) return [];
    const entries = group.entries.filter((entry) => {
      const haystack = harnessEntrySearchText(entry).toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
    return entries.length ? [{ ...group, entries }] : [];
  });
}

/** Fast mode is a Roder service tier, so it applies only to Roder-run models on providers that honor it. */
export function supportsFastMode(entry: Pick<HarnessEntry, "harness" | "item"> | undefined): boolean {
  if (!entry || entry.harness !== "roder" || entry.item.type !== "model") return false;
  return fastModeProviders.has(entry.item.model.modelProvider.toLowerCase());
}

export function isFastModeTier(serviceTier: string | null | undefined): boolean {
  return serviceTier === FAST_MODE_SERVICE_TIER;
}

export function effortName(effort: ReasoningEffort): string {
  if (effort === "none") return "Off";
  if (effort === "xhigh") return "Extra high";
  return effort.slice(0, 1).toUpperCase() + effort.slice(1);
}

export function effortShortName(effort: ReasoningEffort): string {
  if (effort === "none") return "Off";
  if (effort === "medium") return "Med";
  if (effort === "xhigh") return "xHigh";
  return effort.slice(0, 1).toUpperCase() + effort.slice(1);
}
