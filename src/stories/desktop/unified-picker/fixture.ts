import type { AgentBackendId, ReasoningEffort } from "@/types/roder";

type Effort = Extract<ReasoningEffort, "none" | "low" | "medium" | "high" | "xhigh">;

export const efforts = {
  none: { label: "Off", short: "Off", description: "No extra thinking." },
  low: { label: "Low", short: "Low", description: "Quick passes and simple changes." },
  medium: { label: "Medium", short: "Med", description: "A balance of speed and depth." },
  high: { label: "High", short: "High", description: "More room to work through ambiguity." },
  xhigh: { label: "Extra high", short: "X-high", description: "The deepest pass for complex work." },
} satisfies Record<Effort, { label: string; short: string; description: string }>;

export const harnesses = {
  "claude-code": { label: "Claude Code", short: "Claude", description: "Anthropic's agent harness" },
  codex: { label: "Codex", short: "Codex", description: "OpenAI's coding harness" },
  roder: { label: "Roder", short: "Roder", description: "Roder's native harness" },
  antigravity: { label: "Antigravity", short: "Antigrav.", description: "Google's agent harness" },
} satisfies Partial<Record<AgentBackendId, { label: string; short: string; description: string }>>;

export type Harness = keyof typeof harnesses;
export const harnessIds: Harness[] = ["claude-code", "codex", "roder", "antigravity"];

export type PickerModel = {
  id: string;
  name: string;
  harness: Harness;
  modelProvider: string;
  efforts: readonly Effort[];
  defaultEffort: Effort;
  supportsFastMode?: boolean;
};

export type PickerSelection = { model: PickerModel; effort: Effort; fastMode: boolean };

// Illustrative catalog only; these names and capabilities are not provider metadata.
const standard = ["low", "medium", "high"] as const;
const extended = [...standard, "xhigh"] as const;

const opus: PickerModel = {
  id: "claude-opus",
  name: "Opus 5.5",
  harness: "claude-code",
  modelProvider: "claude-code",
  efforts: extended,
  defaultEffort: "high",
  supportsFastMode: true,
};
const sol: PickerModel = {
  id: "codex-sol",
  name: "GPT-6.2 Sol",
  harness: "codex",
  modelProvider: "codex",
  efforts: extended,
  defaultEffort: "medium",
  supportsFastMode: true,
};
const flash: PickerModel = {
  id: "agy-flash",
  name: "Gemini 3 Flash",
  harness: "antigravity",
  modelProvider: "antigravity",
  efforts: ["none", "low", "medium"],
  defaultEffort: "low",
};

export const pickerModels: PickerModel[] = [
  opus,
  {
    ...opus,
    id: "claude-sonnet",
    name: "Sonnet 5",
    efforts: standard,
    defaultEffort: "medium",
    supportsFastMode: false,
  },
  { ...opus, id: "claude-haiku", name: "Haiku 4.5", efforts: ["low"], defaultEffort: "low", supportsFastMode: false },
  sol,
  { ...sol, id: "codex-astra", name: "GPT-6.2 Astra", defaultEffort: "high" },
  { ...sol, id: "codex-luna", name: "GPT-6 Luna", efforts: standard, supportsFastMode: false },
  { ...sol, id: "roder-sol", harness: "roder", modelProvider: "openai", efforts: standard, supportsFastMode: false },
  {
    id: "roder-kimi",
    name: "Kimi K2.5",
    harness: "roder",
    modelProvider: "moonshot",
    efforts: ["none", "high"],
    defaultEffort: "none",
  },
  { ...flash, id: "agy-pro", name: "Gemini 3 Pro", efforts: standard, defaultEffort: "medium" },
  flash,
];

export const defaultSelection: PickerSelection = { model: opus, effort: "high", fastMode: false };

export const presets = [
  { title: "Deep work", model: opus, effort: "high" },
  { title: "Balanced", model: sol, effort: "medium" },
  { title: "Quick pass", model: flash, effort: "low" },
] satisfies Array<{ title: string } & Pick<PickerSelection, "model" | "effort">>;

export function matchesPickerQuery(query: string, text: string): boolean {
  const haystack = text.toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

export function findPickerModels(query: string, harness?: Harness): PickerModel[] {
  return pickerModels.filter(
    (model) => (!harness || model.harness === harness) && matchesPickerQuery(query, modelSearchText(model)),
  );
}

export function modelSearchText(model: PickerModel): string {
  return `${model.name} ${harnesses[model.harness].label}`;
}

export function selectPickerModel(
  current: PickerSelection,
  model: PickerModel,
  effort = current.effort,
): PickerSelection {
  return {
    model,
    effort: model.efforts.includes(effort) ? effort : model.defaultEffort,
    fastMode: current.fastMode && model.supportsFastMode === true,
  };
}

export function setPickerFastMode(selection: PickerSelection, enabled: boolean): PickerSelection {
  return { ...selection, fastMode: enabled && selection.model.supportsFastMode === true };
}
