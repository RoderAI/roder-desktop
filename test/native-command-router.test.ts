import { expect, test, vi } from "vitest";
import { runNativeCommandInvocation, type NativeCommandRouterActions } from "../src/lib/native-command-router";
import type { NativeCommandOutput } from "../src/lib/native-command-formatters";
import type {
  AgentsListResult,
  ProcessesListResult,
  ProcessesStopAllResult,
  ProcessesStopResult,
  TasksListResult,
} from "../src/types/roder";

test("opens the native model picker without command output", async () => {
  const calls: string[] = [];
  const { actions, outputs } = commandActions(calls);

  const handled = await runNativeCommandInvocation({
    actions,
    invocation: { name: "model", arguments: "" },
    ipc: commandIpc(),
    state: commandState(),
  });

  expect(handled).toBe(true);
  expect(calls).toEqual(["close-model-picker", "clear-output", "open-model-picker"]);
  expect(outputs).toEqual([null]);
});

test("goal command creates a durable thread goal without sending a prompt", async () => {
  const calls: string[] = [];
  const { actions, outputs } = commandActions(calls);

  await runNativeCommandInvocation({
    actions,
    invocation: { name: "goal", arguments: "ship the desktop slash goal flow" },
    ipc: commandIpc({
      createGoal: async (threadId, objective) => {
        calls.push(`create-goal:${threadId}:${objective}`);
        return { text: "", data: {}, is_error: false };
      },
    }),
    state: commandState({ activeThreadId: "thread-1" }),
  });

  expect(calls).toEqual([
    "close-model-picker",
    "create-goal:thread-1:ship the desktop slash goal flow",
    "output:Goal set",
  ]);
  expect(outputs[0]).toMatchObject({ tone: "success", title: "Goal set" });
  expect(actions.sendPrompt).not.toHaveBeenCalled();
});

test("selects a model without success output", async () => {
  const calls: string[] = [];
  const { actions, outputs } = commandActions(calls);

  await runNativeCommandInvocation({
    actions,
    invocation: { name: "model", arguments: "gpt-5.5" },
    ipc: commandIpc(),
    state: commandState(),
  });

  expect(calls).toEqual(["close-model-picker", "select-model:openai:gpt-5.5", "clear-output"]);
  expect(outputs).toEqual([null]);
});

test("clear stores a local transcript offset without mutating messages", async () => {
  const calls: string[] = [];
  const { actions, offsets } = commandActions(calls);

  await runNativeCommandInvocation({
    actions,
    invocation: { name: "clear", arguments: "" },
    ipc: commandIpc(),
    state: commandState({ activeThreadId: "thread-1" }),
  });

  expect(calls).toEqual(["close-model-picker", "clear-output", "offset:thread-1:2"]);
  expect(offsets).toEqual([{ threadId: "thread-1", hiddenMessageCount: 2 }]);
});

test("retry resubmits the latest user message without status output", async () => {
  const calls: string[] = [];
  const { actions, outputs } = commandActions(calls);

  await runNativeCommandInvocation({
    actions,
    invocation: { name: "retry", arguments: "" },
    ipc: commandIpc(),
    state: commandState(),
  });

  expect(calls).toEqual(["close-model-picker", "clear-output", "send:second"]);
  expect(outputs).toEqual([null]);
});

test("agents command formats app-server output rows", async () => {
  const calls: string[] = [];
  const { actions, outputs } = commandActions(calls);

  await runNativeCommandInvocation({
    actions,
    invocation: { name: "agents", arguments: "" },
    ipc: commandIpc({
      listAgents: async () => ({
        agents: [
          {
            agent_type: "reviewer",
            description: "Review code",
            tools: [],
            model: "gpt-5.5",
            permission_mode: "default",
            max_turns: null,
            max_result_chars: null,
          },
        ],
      }),
    }),
    state: commandState(),
  });

  expect(calls).toEqual(["close-model-picker", "output:Configured subagents"]);
  expect(outputs[0]).toMatchObject({ title: "Configured subagents", rows: [{ title: "reviewer" }] });
});

test("stop-all reports when no processes were stopped", async () => {
  const calls: string[] = [];
  const { actions, outputs } = commandActions(calls);

  await runNativeCommandInvocation({
    actions,
    invocation: { name: "ps", arguments: "stop-all --confirm" },
    ipc: commandIpc({
      stopAllProcesses: async () => ({ results: [] }),
    }),
    state: commandState(),
  });

  expect(calls).toEqual(["close-model-picker", "output:No processes stopped"]);
  expect(outputs[0]).toMatchObject({
    tone: "error",
    title: "No processes stopped",
    body: "No running processes matched.",
  });
});

test("3-part /model switches backend and selects target model in one step", async () => {
  const calls: string[] = [];
  const { actions, outputs } = commandActions(calls);
  actions.selectAgentBackend = async (backend) => {
    calls.push(`select-backend:${backend}`);
  };

  await runNativeCommandInvocation({
    actions,
    invocation: { name: "model", arguments: "antigravity/google/gemini-2.5-pro" },
    ipc: commandIpc(),
    state: commandState({
      activeBackend: "roder",
      allBackendModels: [
        {
          id: "gemini-2.5-pro",
          rawId: "gemini-2.5-pro",
          name: "Gemini 2.5 Pro",
          backend: "antigravity",
          modelProvider: "antigravity",
          upstreamProvider: "google",
          modelRef: "antigravity/google/gemini-2.5-pro",
        },
      ],
    }),
  });

  expect(calls).toEqual([
    "close-model-picker",
    "select-backend:antigravity",
    "select-model:antigravity:gemini-2.5-pro",
    "clear-output",
  ]);
  expect(outputs).toEqual([null]);
});

test("/backend, /compact, /goal set+clear, /fork, and /workflows route to native RPCs", async () => {
  const calls: string[] = [];
  const { actions, outputs } = commandActions(calls);
  actions.selectAgentBackend = async (backend) => {
    calls.push(`select-backend:${backend}`);
  };
  actions.selectThread = async (threadId) => {
    calls.push(`select-thread:${threadId}`);
  };
  const ipc = {
    ...commandIpc(),
    setThreadGoal: async (threadId: string, params: { objective?: string }) => {
      calls.push(`goal-set:${threadId}:${params.objective}`);
      return {
        goal: {
          threadId,
          objective: params.objective ?? "",
          status: "active" as const,
          tokensUsed: 0,
          timeUsedSeconds: 0,
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      };
    },
    clearThreadGoal: async (threadId: string) => {
      calls.push(`goal-clear:${threadId}`);
      return { cleared: true };
    },
    compactThread: async (threadId: string, turnId = "", preserveHint?: string) => {
      calls.push(`compact:${threadId}:${turnId}:${preserveHint ?? ""}`);
      return { compacted: true, estimatedTokensBefore: 5000, estimatedTokensAfter: 1200 };
    },
    forkThread: async (threadId: string, options?: { name?: string; fromTurnId?: string }) => {
      calls.push(`fork:${threadId}:${options?.name ?? ""}`);
      return {
        thread: {
          id: "thread-fork-2",
          preview: "",
          modelProvider: "openai",
          model: "gpt-5.5",
          createdAt: 1,
          updatedAt: 1,
          status: { type: "idle", activeTurnId: null, activeFlags: [] },
          cwd: "/repo",
          name: options?.name ?? "fork-1",
        },
        fork: {},
      };
    },
    listWorkflows: async (options?: { threadId?: string }) => {
      calls.push(`workflows:${options?.threadId ?? ""}`);
      return {
        runs: [
          {
            runId: "wf-1",
            title: "Nightly audit",
            status: "completed",
            phaseCount: 2,
            completedPhaseCount: 2,
            agentCount: 4,
            completedAgentCount: 4,
          },
        ],
      };
    },
  };

  await runNativeCommandInvocation({
    actions,
    invocation: { name: "backend", arguments: "codex" },
    ipc,
    state: commandState({ activeBackend: "roder" }),
  });
  await runNativeCommandInvocation({
    actions,
    invocation: { name: "compact", arguments: "keep plan" },
    ipc,
    state: commandState({ latestTurnId: "turn-9" }),
  });
  await runNativeCommandInvocation({
    actions,
    invocation: { name: "goal", arguments: "finish Track C" },
    ipc,
    state: commandState(),
  });
  await runNativeCommandInvocation({
    actions,
    invocation: { name: "goal", arguments: "clear" },
    ipc,
    state: commandState(),
  });
  await runNativeCommandInvocation({
    actions,
    invocation: { name: "fork", arguments: "alt-design" },
    ipc,
    state: commandState(),
  });
  await runNativeCommandInvocation({
    actions,
    invocation: { name: "workflows", arguments: "" },
    ipc,
    state: commandState(),
  });

  expect(calls).toContain("select-backend:codex");
  expect(calls).toContain("compact:thread-1:turn-9:keep plan");
  expect(calls).toContain("goal-set:thread-1:finish Track C");
  expect(calls).toContain("goal-clear:thread-1");
  expect(calls).toContain("fork:thread-1:alt-design");
  expect(calls).toContain("select-thread:thread-fork-2");
  expect(calls).toContain("workflows:thread-1");
  expect(outputs.some((item) => item?.title === "Workflow runs" && item.rows?.[0]?.title === "Nightly audit")).toBe(
    true,
  );
});

function commandState(patch: Partial<Parameters<typeof runNativeCommandInvocation>[0]["state"]> = {}) {
  return {
    activeThreadBusy: false,
    activeThreadId: "thread-1",
    messages: [
      { id: "message-1", role: "user", text: "first", status: "complete" },
      { id: "message-2", role: "user", text: "second", status: "complete" },
    ],
    models: [{ id: "gpt-5.5", name: "GPT-5.5", modelProvider: "openai" }],
    ...patch,
  };
}

function commandActions(calls: string[]) {
  const outputs: Array<NativeCommandOutput | null> = [];
  const offsets: Array<{ threadId: string; hiddenMessageCount: number }> = [];
  const actions: NativeCommandRouterActions = {
    closeModelPicker: () => calls.push("close-model-picker"),
    openModelPicker: () => calls.push("open-model-picker"),
    sendPrompt: vi.fn<NativeCommandRouterActions["sendPrompt"]>(async (prompt) => {
      calls.push(`send:${prompt}`);
    }),
    setCommandOutput: (output) => {
      outputs.push(output);
      calls.push(output ? `output:${output.title}` : "clear-output");
    },
    setLocalTranscriptOffset: (offset) => {
      offsets.push(offset);
      calls.push(`offset:${offset.threadId}:${offset.hiddenMessageCount}`);
    },
    setSelectedModel: (modelId, modelProvider) => calls.push(`select-model:${modelProvider}:${modelId}`),
  };
  return { actions, offsets, outputs };
}

function commandIpc(
  patch: Partial<{
    createGoal: (threadId: string, objective: string) => Promise<{ text: string; data: unknown; is_error: boolean }>;
    listAgents: () => Promise<AgentsListResult>;
    listTasks: () => Promise<TasksListResult>;
    listProcesses: (includeCompleted?: boolean) => Promise<ProcessesListResult>;
    stopProcess: (processId: string, reason?: string) => Promise<ProcessesStopResult>;
    stopAllProcesses: (reason?: string) => Promise<ProcessesStopAllResult>;
  }> = {},
) {
  return {
    createGoal: async () => ({ text: "", data: {}, is_error: false }),
    listAgents: async () => ({ agents: [] }),
    listTasks: async () => ({ tasks: [] }),
    listProcesses: async () => ({ processes: [] }),
    stopProcess: async (processId: string) => ({ result: { processId, stopped: true } }),
    stopAllProcesses: async () => ({ results: [] }),
    ...patch,
  };
}
