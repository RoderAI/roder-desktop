import type { AgentBackendId, CommandDescriptor, RoderModel } from "@/types/roder";
import { BACKEND_IDS, formatModelRef, normalizeAgentBackendId, parseModelRef } from "@/lib/model-ref";
import type { NativeCommandOutput } from "@/lib/native-command-formatters";
import { errorOutput, infoOutput, warningOutput } from "@/lib/native-command-formatters";

export type NativeCommandKind =
  | "model"
  | "backend"
  | "compact"
  | "fork"
  | "workflows"
  | "clear"
  | "retry"
  | "agents"
  | "tasks"
  | "processes"
  | "goal";

export type NativeCommandDefinition = {
  name: string;
  description: string;
  argumentHint: string | null;
  kind: NativeCommandKind;
};

export type NativeCommandInvocation = {
  name: string;
  arguments: string;
  definition: NativeCommandDefinition;
};

export type NativeCommandResult =
  | { type: "output"; output: NativeCommandOutput }
  | { type: "openModelPicker" }
  | { type: "selectModel"; modelId: string; modelProvider: string; backend?: AgentBackendId }
  | { type: "backend"; backend?: AgentBackendId }
  | { type: "compact"; preserveHint?: string }
  | { type: "fork"; name?: string }
  | { type: "workflows" }
  | { type: "clear" }
  | { type: "retry" }
  | { type: "agents" }
  | { type: "tasks" }
  | { type: "processes"; includeCompleted: boolean }
  | { type: "stopProcess"; processId: string }
  | { type: "stopAllProcesses" }
  | { type: "goal"; objective: string }
  | { type: "clearGoal" };

export const nativeCommandDefinitions: NativeCommandDefinition[] = [
  {
    name: "model",
    description: "Show or change the active model.",
    argumentHint: "[backend/provider/model-id]",
    kind: "model",
  },
  {
    name: "backend",
    description: "Show or switch the active agent backend.",
    argumentHint: "[roder|codex|claude-code|pi|antigravity]",
    kind: "backend",
  },
  {
    name: "compact",
    description: "Compact the active thread context.",
    argumentHint: "[preserve-hint]",
    kind: "compact",
  },
  {
    name: "fork",
    description: "Fork the active thread into a new branch.",
    argumentHint: "[name]",
    kind: "fork",
  },
  {
    name: "workflows",
    description: "List dynamic workflow runs.",
    argumentHint: null,
    kind: "workflows",
  },
  {
    name: "clear",
    description: "Clear the visible conversation state.",
    argumentHint: null,
    kind: "clear",
  },
  {
    name: "retry",
    description: "Resubmit the last user message.",
    argumentHint: null,
    kind: "retry",
  },
  {
    name: "agents",
    description: "List configured subagents.",
    argumentHint: null,
    kind: "agents",
  },
  {
    name: "tasks",
    description: "List background tasks.",
    argumentHint: null,
    kind: "tasks",
  },
  {
    name: "goal",
    description: "Set or clear the goal for the active thread.",
    argumentHint: "<objective>|clear",
    kind: "goal",
  },
  {
    name: "ps",
    description: "List or stop Roder-owned processes.",
    argumentHint: "all|stop <id>|stop-all --confirm",
    kind: "processes",
  },
];

export function nativeCommandDescriptors(definitions = nativeCommandDefinitions): CommandDescriptor[] {
  return definitions.map((definition) => ({
    name: definition.name,
    description: definition.description,
    argument_hint: definition.argumentHint,
    source: "desktop",
    model: null,
    agent: null,
    has_shell_includes: false,
    has_url_includes: false,
  }));
}

export function mergedCommandDescriptors(
  appServerCommands: CommandDescriptor[],
  definitions = nativeCommandDefinitions,
): CommandDescriptor[] {
  const byName = new Map<string, CommandDescriptor>();
  for (const command of appServerCommands) {
    byName.set(command.name, command);
  }
  for (const command of nativeCommandDescriptors(definitions)) {
    byName.set(command.name, command);
  }
  return [...byName.values()].toSorted((left, right) =>
    left.name.localeCompare(right.name, undefined, { sensitivity: "base", numeric: true }),
  );
}

export function nativeCommandInvocation(
  name: string,
  argumentsText: string,
  definitions = nativeCommandDefinitions,
): NativeCommandInvocation | null {
  const definition = definitions.find((command) => command.name === name);
  return definition ? { name, arguments: argumentsText, definition } : null;
}

export function planNativeCommand(
  invocation: NativeCommandInvocation,
  models: RoderModel[] = [],
  options: { allBackendModels?: RoderModel[] } = {},
): NativeCommandResult {
  switch (invocation.definition.kind) {
    case "model":
      return planModelCommand(invocation.arguments, models, options.allBackendModels ?? []);
    case "backend":
      return planBackendCommand(invocation.arguments);
    case "compact":
      return { type: "compact", preserveHint: invocation.arguments.trim() || undefined };
    case "fork":
      return { type: "fork", name: invocation.arguments.trim() || undefined };
    case "workflows":
      return { type: "workflows" };
    case "clear":
      return { type: "clear" };
    case "retry":
      return { type: "retry" };
    case "agents":
      return { type: "agents" };
    case "tasks":
      return { type: "tasks" };
    case "processes":
      return planProcessesCommand(invocation.arguments);
    case "goal":
      return planGoalCommand(invocation.arguments);
  }
}

function planModelCommand(
  argumentsText: string,
  models: RoderModel[],
  allBackendModels: RoderModel[],
): NativeCommandResult {
  const query = argumentsText.trim();
  if (!query) {
    return { type: "openModelPicker" };
  }

  const normalizedQuery = query.toLowerCase();
  const matchInCatalog = (catalog: RoderModel[]) =>
    catalog.find(
      (candidate) =>
        candidate.id === query ||
        candidate.name === query ||
        candidate.displayName === query ||
        (candidate.modelRef && candidate.modelRef.toLowerCase() === normalizedQuery) ||
        formatModelRef(candidate).toLowerCase() === normalizedQuery,
    );

  const directMatch = matchInCatalog(models);
  if (directMatch) {
    return {
      type: "selectModel",
      modelId: directMatch.id,
      modelProvider: directMatch.modelProvider,
      ...(directMatch.backend ? { backend: directMatch.backend } : {}),
    };
  }

  const parsedRef = parseModelRef(query);
  if (parsedRef) {
    const combinedCatalog = [...models, ...allBackendModels];
    const catalogMatch = combinedCatalog.find((candidate) => {
      const candidateBackend = candidate.backend ?? "roder";
      if (candidateBackend !== parsedRef.backend) return false;
      const candidateProvider = (candidate.upstreamProvider || candidate.modelProvider).toLowerCase();
      if (candidateProvider !== parsedRef.provider.toLowerCase()) return false;
      return (
        candidate.rawId === parsedRef.modelId ||
        candidate.id === parsedRef.modelId ||
        candidate.id === `${parsedRef.provider}/${parsedRef.modelId}`
      );
    });
    if (catalogMatch) {
      return {
        type: "selectModel",
        modelId: catalogMatch.id,
        modelProvider: catalogMatch.modelProvider,
        backend: parsedRef.backend,
      };
    }
    const modelId = parsedRef.backend === "pi" ? `${parsedRef.provider}/${parsedRef.modelId}` : parsedRef.modelId;
    const modelProvider = parsedRef.backend === "roder" ? parsedRef.provider : parsedRef.backend;
    return {
      type: "selectModel",
      modelId,
      modelProvider,
      backend: parsedRef.backend,
    };
  }

  const crossBackendMatch = matchInCatalog(allBackendModels);
  if (crossBackendMatch) {
    return {
      type: "selectModel",
      modelId: crossBackendMatch.id,
      modelProvider: crossBackendMatch.modelProvider,
      backend: crossBackendMatch.backend ?? "roder",
    };
  }

  return {
    type: "output",
    output: errorOutput("Model not found", `No configured model matches ${query}.`),
  };
}

function planBackendCommand(argumentsText: string): NativeCommandResult {
  const trimmed = argumentsText.trim();
  if (!trimmed) {
    return { type: "backend" };
  }
  const backend = normalizeAgentBackendId(trimmed);
  if (!backend) {
    return {
      type: "output",
      output: errorOutput("Unknown backend", `Use /backend [${BACKEND_IDS.join("|")}].`),
    };
  }
  return { type: "backend", backend };
}

function planProcessesCommand(argumentsText: string): NativeCommandResult {
  const parts = argumentsText.trim().split(/\s+/).filter(Boolean);
  const [action, subject, ...rest] = parts;
  if (!action) {
    return { type: "processes", includeCompleted: false };
  }
  if (action === "all") {
    return { type: "processes", includeCompleted: true };
  }
  if (action === "stop" && subject) {
    return { type: "stopProcess", processId: subject };
  }
  if (action === "stop-all") {
    if (subject === "--confirm" || rest.includes("--confirm")) {
      return { type: "stopAllProcesses" };
    }
    return {
      type: "output",
      output: warningOutput("Confirmation required", "Use /ps stop-all --confirm to stop all processes."),
    };
  }
  return {
    type: "output",
    output: infoOutput("Unknown /ps action", "Use /ps, /ps all, /ps stop <id>, or /ps stop-all --confirm."),
  };
}

function planGoalCommand(argumentsText: string): NativeCommandResult {
  const objective = argumentsText.trim();
  if (!objective) {
    return {
      type: "output",
      output: infoOutput("Goal required", "Use /goal <objective> or /goal clear."),
    };
  }
  if (objective.toLowerCase() === "clear") {
    return { type: "clearGoal" };
  }
  return { type: "goal", objective };
}
