import { expect, test } from "vitest";
import {
  mergedCommandDescriptors,
  nativeCommandInvocation,
  nativeCommandDescriptors,
  planNativeCommand,
} from "../src/lib/native-commands";
import type { CommandDescriptor, RoderModel } from "../src/types/roder";

test("projects native commands to command descriptors", () => {
  expect(nativeCommandDescriptors().map((command) => command.name)).toEqual([
    "model",
    "backend",
    "compact",
    "fork",
    "workflows",
    "clear",
    "retry",
    "agents",
    "tasks",
    "goal",
    "ps",
  ]);
  expect(nativeCommandDescriptors()[0]).toMatchObject({
    source: "desktop",
    has_shell_includes: false,
    has_url_includes: false,
  });
});

test("merges native commands with app-server commands and lets native names win", () => {
  const commands = mergedCommandDescriptors([
    command({ name: "review", source: "builtin" }),
    command({ name: "model", source: "builtin", description: "Prompt model help" }),
  ]);

  expect(commands.map((item) => item.name)).toEqual([
    "agents",
    "backend",
    "clear",
    "compact",
    "fork",
    "goal",
    "model",
    "ps",
    "retry",
    "review",
    "tasks",
    "workflows",
  ]);
  expect(commands.find((item) => item.name === "model")).toMatchObject({
    source: "desktop",
    description: "Show or change the active model.",
  });
  expect(commands.find((item) => item.name === "tasks")).toMatchObject({
    description: "List background tasks.",
  });
  expect(commands.find((item) => item.name === "goal")).toMatchObject({
    source: "desktop",
    description: "Set or clear the goal for the active thread.",
  });
});

test("finds native command invocations by name", () => {
  expect(nativeCommandInvocation("review", "api")).toBeNull();
  expect(nativeCommandInvocation("model", "gpt-5.5")).toMatchObject({
    name: "model",
    arguments: "gpt-5.5",
    definition: { kind: "model" },
  });
});

test("plans model command behavior", () => {
  const models: RoderModel[] = [{ id: "gpt-5.5", name: "GPT-5.5", modelProvider: "openai" }];

  expect(planNativeCommand(nativeCommandInvocation("model", "", undefined)!, models)).toEqual({
    type: "openModelPicker",
  });
  expect(planNativeCommand(nativeCommandInvocation("model", "gpt-5.5")!, models)).toMatchObject({
    type: "selectModel",
    modelId: "gpt-5.5",
    modelProvider: "openai",
  });
  expect(planNativeCommand(nativeCommandInvocation("model", "missing")!, models)).toMatchObject({
    type: "output",
    output: { tone: "error", title: "Model not found" },
  });
});

test("plans model command against visible configured models from any provider", () => {
  const models: RoderModel[] = [
    { id: "gpt-5.5", name: "GPT-5.5", modelProvider: "openai" },
    { id: "claude-code/sonnet", name: "Claude Code Sonnet", modelProvider: "claude-code" },
  ];

  expect(planNativeCommand(nativeCommandInvocation("model", "claude-code/sonnet")!, models)).toMatchObject({
    type: "selectModel",
    modelId: "claude-code/sonnet",
    modelProvider: "claude-code",
  });
});

test("plans process command behavior with explicit destructive confirmation", () => {
  expect(planNativeCommand(nativeCommandInvocation("ps", "")!)).toEqual({ type: "processes", includeCompleted: false });
  expect(planNativeCommand(nativeCommandInvocation("ps", "all")!)).toEqual({
    type: "processes",
    includeCompleted: true,
  });
  expect(planNativeCommand(nativeCommandInvocation("ps", "stop proc-1")!)).toEqual({
    type: "stopProcess",
    processId: "proc-1",
  });
  expect(planNativeCommand(nativeCommandInvocation("ps", "stop-all")!)).toMatchObject({
    type: "output",
    output: { tone: "warning" },
  });
  expect(planNativeCommand(nativeCommandInvocation("ps", "stop-all --confirm")!)).toEqual({
    type: "stopAllProcesses",
  });
});

test("plans goal command behavior including /goal clear", () => {
  expect(planNativeCommand(nativeCommandInvocation("goal", "ship desktop goal setting")!)).toEqual({
    type: "goal",
    objective: "ship desktop goal setting",
  });
  expect(planNativeCommand(nativeCommandInvocation("goal", "clear")!)).toEqual({
    type: "clearGoal",
  });
  expect(planNativeCommand(nativeCommandInvocation("goal", "")!)).toMatchObject({
    type: "output",
    output: { title: "Goal required" },
  });
});

test("plans 3-part /model <backend>/<provider>/<model_id>, /backend, /compact, /fork, and /workflows", () => {
  const roderModels: RoderModel[] = [{ id: "gpt-5.5", name: "GPT-5.5", modelProvider: "openai" }];
  const otherModels: RoderModel[] = [
    {
      id: "gemini-2.5-pro",
      rawId: "gemini-2.5-pro",
      name: "Gemini 2.5 Pro",
      backend: "antigravity",
      modelProvider: "antigravity",
      upstreamProvider: "google",
      modelRef: "antigravity/google/gemini-2.5-pro",
    },
    {
      id: "anthropic/claude-sonnet-4-5",
      rawId: "claude-sonnet-4-5",
      name: "Claude Sonnet 4.5",
      backend: "pi",
      modelProvider: "pi",
      upstreamProvider: "anthropic",
      modelRef: "pi/anthropic/claude-sonnet-4-5",
    },
  ];

  expect(
    planNativeCommand(nativeCommandInvocation("model", "antigravity/google/gemini-2.5-pro")!, roderModels, {
      allBackendModels: otherModels,
    }),
  ).toEqual({
    type: "selectModel",
    modelId: "gemini-2.5-pro",
    modelProvider: "antigravity",
    backend: "antigravity",
  });

  expect(
    planNativeCommand(nativeCommandInvocation("model", "pi/anthropic/claude-sonnet-4-5")!, roderModels, {
      allBackendModels: otherModels,
    }),
  ).toEqual({
    type: "selectModel",
    modelId: "anthropic/claude-sonnet-4-5",
    modelProvider: "pi",
    backend: "pi",
  });

  expect(planNativeCommand(nativeCommandInvocation("backend", "")!)).toEqual({ type: "backend" });
  expect(planNativeCommand(nativeCommandInvocation("backend", "codex")!)).toEqual({
    type: "backend",
    backend: "codex",
  });
  expect(planNativeCommand(nativeCommandInvocation("backend", "invalid")!)).toMatchObject({
    type: "output",
    output: { tone: "error", title: "Unknown backend" },
  });

  expect(planNativeCommand(nativeCommandInvocation("compact", "")!)).toEqual({
    type: "compact",
    preserveHint: undefined,
  });
  expect(planNativeCommand(nativeCommandInvocation("compact", "keep auth plan")!)).toEqual({
    type: "compact",
    preserveHint: "keep auth plan",
  });

  expect(planNativeCommand(nativeCommandInvocation("fork", "experiment-a")!)).toEqual({
    type: "fork",
    name: "experiment-a",
  });
  expect(planNativeCommand(nativeCommandInvocation("workflows", "")!)).toEqual({ type: "workflows" });
});

function command(patch: Partial<CommandDescriptor>): CommandDescriptor {
  return {
    name: patch.name ?? "review",
    description: patch.description ?? "Review changes",
    argument_hint: patch.argument_hint ?? "[scope]",
    source: patch.source ?? "builtin",
    model: patch.model ?? null,
    agent: patch.agent ?? null,
    has_shell_includes: patch.has_shell_includes ?? false,
    has_url_includes: patch.has_url_includes ?? false,
  };
}
