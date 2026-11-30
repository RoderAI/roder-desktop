import { expect, test } from "vitest";
import {
  deriveOrchestratorSubagentTraces,
  isOrchestratorSubagentMessage,
  isOrchestratorSubagentTool,
  mergeThreadSubagentTraces,
  parseOrchestratorSubagentTool,
  summarizeOrchestratorSubagent,
} from "../src/lib/orchestrator-subagents";
import { messagesFromThread, messagesFromTurn } from "../src/lib/roder-thread";
import { subagentTraceBlurb } from "../src/lib/subagent-traces";
import { groupToolMessagesForTranscript } from "../src/lib/tool-message-groups";
import type { RoderThread, SubagentTraceView } from "../src/types/roder";

test("parseOrchestratorSubagentTool handles Run prefix, PascalCase, camelCase, and omits inherit model", () => {
  expect(
    parseOrchestratorSubagentTool(
      "Run invoke_subagent",
      {
        Role: "Keyboard Shortcuts Researcher",
        TypeName: "research",
        Prompt: "Find all keyboard shortcut bindings across Electron and React.",
        Model: "inherit",
        Workspace: "roder-desktop",
      },
      JSON.stringify({ conversationId: "conv-shortcuts-1", summary: "Found 14 shortcuts" }),
    ),
  ).toEqual({
    toolKind: "invoke_subagent",
    title: "Keyboard Shortcuts Researcher",
    role: "research",
    prompt: "Find all keyboard shortcut bindings across Electron and React.",
    workspace: "roder-desktop",
    conversationId: "conv-shortcuts-1",
  });

  expect(
    parseOrchestratorSubagentTool(
      "  invoke_subagent ",
      {
        role: "Browser Verifier",
        typeName: "browser",
        prompt: "Verify modal focus trap",
        model: "gemini-2.5-pro",
      },
      "Subagent launched with conversation_id: conv-browser-2",
    ),
  ).toEqual({
    toolKind: "invoke_subagent",
    title: "Browser Verifier",
    role: "browser",
    prompt: "Verify modal focus trap",
    model: "gemini-2.5-pro",
    conversationId: "conv-browser-2",
  });
});

test("parseOrchestratorSubagentTool handles swarm, workflow, send_message, manage_subagents, and fallbacks", () => {
  expect(
    parseOrchestratorSubagentTool("swarm", {
      action: "add",
      name: "subagent-ui",
      brief: "Build the OrchestratorSubagentsCard component.",
      workspace: "share",
      tasks: ["card", "panel"],
    }),
  ).toEqual({
    toolKind: "swarm",
    title: "subagent-ui",
    role: "swarm",
    prompt: "Build the OrchestratorSubagentsCard component.",
    workspace: "share",
    action: "add",
    tasks: ["card", "panel"],
  });

  expect(
    parseOrchestratorSubagentTool("Run run_workflow", {
      Description: "Fan out lint checks across crates",
    }),
  ).toEqual({
    toolKind: "run_workflow",
    title: "Fan out lint checks across crates",
    role: "workflow",
    prompt: "Fan out lint checks across crates",
  });

  expect(
    parseOrchestratorSubagentTool("send_message", {
      Recipient: "conv-123",
      Message: "Please also check macOS menus.",
    }),
  ).toEqual({
    toolKind: "send_message",
    title: "conv-123",
    role: "send_message",
    prompt: "Please also check macOS menus.",
    recipient: "conv-123",
  });

  expect(
    parseOrchestratorSubagentTool("manage_subagents", {
      Action: "kill",
      ConversationIds: ["conv-123"],
    }),
  ).toEqual({
    toolKind: "manage_subagents",
    title: "Subagent",
    role: "manage_subagents",
    action: "kill",
  });

  expect(parseOrchestratorSubagentTool("invoke_subagent", {})).toEqual({
    toolKind: "invoke_subagent",
    title: "Subagent",
    role: "subagent",
  });

  expect(parseOrchestratorSubagentTool("read_file", { path: "README.md" })).toBeNull();
  expect(parseOrchestratorSubagentTool("Run pnpm test", {})).toBeNull();
});

test("summarizeOrchestratorSubagent formats concise summaries", () => {
  expect(
    summarizeOrchestratorSubagent(
      {
        toolKind: "invoke_subagent",
        title: "Keyboard Shortcuts Researcher",
        role: "research",
      },
      "running",
    ),
  ).toBe("Keyboard Shortcuts Researcher · research");

  expect(
    summarizeOrchestratorSubagent(
      {
        toolKind: "invoke_subagent",
        title: "Keyboard Shortcuts Researcher",
        role: "research",
      },
      "failed",
    ),
  ).toBe("Keyboard Shortcuts Researcher · research · failed");

  expect(
    summarizeOrchestratorSubagent(
      {
        toolKind: "invoke_subagent",
        title: "Subagent",
        role: "subagent",
      },
      "complete",
    ),
  ).toBe("Subagent");
});

test("realistic Antigravity ACP fixture keeps invoke_subagent out of 56-tool activityGroup and preserves output", () => {
  const explorationItems = Array.from({ length: 56 }, (_, index) =>
    index % 2 === 0
      ? {
          id: `read-${index}`,
          type: "toolExecution" as const,
          toolCallId: `read-${index}`,
          toolName: "read_file",
          status: "completed" as const,
          input: { path: `src/file-${index}.ts` },
          output: `contents of file ${index}`,
        }
      : {
          id: `cmd-${index}`,
          type: "toolExecution" as const,
          toolCallId: `cmd-${index}`,
          toolName: "run_command",
          status: "completed" as const,
          input: { command: `rg shortcut src/file-${index}.ts` },
          output: `match ${index}`,
        },
  );

  const thread: RoderThread = {
    id: "thread-acp-1",
    preview: "Audit keyboard shortcuts",
    modelProvider: "antigravity",
    model: "claude-sonnet-4-5",
    createdAt: 1700000000,
    updatedAt: 1700000120,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/Users/pz/w/roder-desktop",
    turns: [
      {
        id: "turn-1",
        itemsView: "default",
        status: "completed",
        startedAt: 1700000010,
        completedAt: 1700000120,
        items: [
          { id: "user-1", type: "userMessage", text: "Find all keyboard shortcuts", status: "completed" },
          {
            id: "subagent-1",
            type: "toolExecution",
            toolCallId: "call-subagent-1",
            toolName: "Run invoke_subagent",
            status: "completed",
            input: {
              Role: "Keyboard Shortcuts Researcher",
              TypeName: "research",
              Prompt: "Search src/ and electron/ for keyboard shortcut handlers.",
              Model: "inherit",
            },
            output: JSON.stringify({
              conversationId: "conv-shortcuts-99",
              findings: ["Cmd+K opens command palette", "Cmd+B toggles sidebar"],
            }),
          },
          ...explorationItems,
          {
            id: "assistant-1",
            type: "agentMessage",
            text: "Here is the shortcut inventory.",
            phase: "final_answer",
            status: "completed",
          },
        ],
      },
    ],
  };

  const messages = messagesFromThread(thread);
  const subagentMsg = messages.find((message) => isOrchestratorSubagentMessage(message));
  expect(subagentMsg).toBeDefined();
  expect(subagentMsg).toMatchObject({
    role: "tool",
    text: "Keyboard Shortcuts Researcher · research",
    toolSummary: "Keyboard Shortcuts Researcher · research",
    toolInput: undefined,
    orchestratorSubagent: {
      toolKind: "invoke_subagent",
      title: "Keyboard Shortcuts Researcher",
      role: "research",
      prompt: "Search src/ and electron/ for keyboard shortcut handlers.",
      conversationId: "conv-shortcuts-99",
    },
  });
  expect(subagentMsg?.toolOutput).toContain("conv-shortcuts-99");
  expect(subagentMsg?.toolOutput).toContain("Cmd+K opens command palette");

  const entries = groupToolMessagesForTranscript(messages);
  const subagentGroups = entries.filter((entry) => entry.kind === "subagentGroup");
  const activityGroups = entries.filter((entry) => entry.kind === "activityGroup");

  expect(subagentGroups).toHaveLength(1);
  expect(subagentGroups[0]).toMatchObject({
    kind: "subagentGroup",
    messages: [{ toolCallId: "call-subagent-1" }],
  });

  expect(activityGroups).toHaveLength(1);
  if (activityGroups[0].kind !== "activityGroup") {
    throw new Error("Expected activityGroup");
  }
  expect(activityGroups[0].summary).toEqual({
    commands: 28,
    files: 28,
    label: "Explored 28 files, ran 28 commands",
    searches: 0,
  });
  // Subagent call must never appear inside the ordinary tool activity group.
  const activityMessageIds = activityGroups[0].entries.flatMap((entry) =>
    entry.kind === "message" ? [entry.message.toolCallId] : entry.messages.map((message) => message.toolCallId),
  );
  expect(activityMessageIds).not.toContain("call-subagent-1");
});

test("started Run invoke_subagent without input merges cleanly with completed metadata", () => {
  const messages = messagesFromTurn("thread-1", {
    id: "turn-1",
    itemsView: "default",
    status: "completed",
    items: [
      {
        id: "subagent-item",
        type: "toolExecution",
        toolCallId: "call-1",
        toolName: "Run invoke_subagent",
        status: "inProgress",
      },
      {
        id: "subagent-item",
        type: "toolExecution",
        toolCallId: "call-1",
        toolName: "Run invoke_subagent",
        status: "completed",
        input: {
          Role: "API Auditor",
          TypeName: "research",
          Prompt: "Check IPC methods",
        },
        output: "conversation_id: conv-audit-1\nDone checking IPC.",
      },
    ],
  });

  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    text: "API Auditor · research",
    toolStatus: "complete",
    toolInput: undefined,
    orchestratorSubagent: {
      title: "API Auditor",
      role: "research",
      prompt: "Check IPC methods",
      conversationId: "conv-audit-1",
    },
  });
});

test("deriveOrchestratorSubagentTraces correlates send_message and manage_subagents kill/kill_all", () => {
  const thread: RoderThread = {
    id: "thread-orch-1",
    preview: "Coordinate subagents",
    modelProvider: "antigravity",
    model: "claude-sonnet-4-5",
    createdAt: 1700000000,
    updatedAt: 1700000300,
    status: { type: "running", activeTurnId: "turn-2", activeFlags: [] },
    cwd: "/Users/pz/w/roder-desktop",
    turns: [
      {
        id: "turn-1",
        itemsView: "default",
        status: "completed",
        startedAt: 1700000010,
        completedAt: 1700000050,
        items: [
          {
            id: "i1",
            type: "toolExecution",
            toolCallId: "call-research",
            toolName: "Run invoke_subagent",
            status: "completed",
            input: {
              Role: "Shortcuts Researcher",
              TypeName: "research",
              Prompt: "Inspect shortcut handlers",
            },
            output: JSON.stringify({ conversationId: "conv-r1", result: "All shortcuts mapped" }),
          },
          {
            id: "i2",
            type: "toolExecution",
            toolCallId: "call-swarm-status",
            toolName: "swarm",
            status: "completed",
            input: { action: "status" },
            output: "2 waiting",
          },
          {
            id: "i3",
            type: "toolExecution",
            toolCallId: "call-swarm-add",
            toolName: "swarm",
            status: "inProgress",
            input: {
              action: "add",
              name: "subagent-ui",
              brief: "Implement subagent card",
              workspace: "share",
            },
          },
        ],
      },
      {
        id: "turn-2",
        itemsView: "default",
        status: "inProgress",
        startedAt: 1700000100,
        items: [
          {
            id: "i4",
            type: "toolExecution",
            toolCallId: "call-browser",
            toolName: "invoke_subagent",
            status: "inProgress",
            input: {
              Role: "Browser QA",
              TypeName: "browser",
              Prompt: "Click through settings",
              Model: "gemini-2.5-pro",
            },
            output: "conversationId: conv-b1",
          },
          {
            id: "i5",
            type: "toolExecution",
            toolCallId: "call-msg",
            toolName: "send_message",
            status: "completed",
            input: {
              Recipient: "conv-b1",
              Message: "Check dark theme contrast too",
            },
            output: "Delivered",
          },
          {
            id: "i6",
            type: "toolExecution",
            toolCallId: "call-kill",
            toolName: "manage_subagents",
            status: "completed",
            input: {
              Action: "kill",
              ConversationIds: ["conv-b1"],
            },
            output: "Killed conv-b1",
          },
          {
            id: "i7",
            type: "toolExecution",
            toolCallId: "call-wf",
            toolName: "run_workflow",
            status: "failed",
            input: {
              Description: "Parallel crate audit",
            },
            error: "Workflow exited with error",
          },
        ],
      },
    ],
  };

  const traces = deriveOrchestratorSubagentTraces(thread);
  // swarm status, send_message, manage_subagents do not create standalone trace entries.
  expect(traces.map((trace) => trace.traceId)).toEqual([
    "orchestrator:call-research",
    "orchestrator:call-swarm-add",
    "orchestrator:call-browser",
    "orchestrator:call-wf",
  ]);

  expect(traces[0]).toMatchObject({
    traceId: "orchestrator:call-research",
    parent: { threadId: "thread-orch-1", turnId: "turn-1" },
    childThreadId: "",
    childTurnId: "",
    title: "Shortcuts Researcher",
    role: "research",
    status: "completed",
    source: "orchestrator",
    prompt: "Inspect shortcut handlers",
    createdAt: 1700000010000,
    updatedAt: 1700000050000,
  });

  expect(traces[1]).toMatchObject({
    traceId: "orchestrator:call-swarm-add",
    title: "subagent-ui",
    role: "swarm",
    status: "running",
    prompt: "Implement subagent card",
  });

  expect(traces[2]).toMatchObject({
    traceId: "orchestrator:call-browser",
    title: "Browser QA",
    role: "browser",
    model: "gemini-2.5-pro",
    status: "cancelled",
    latestActivity: "Cancelled",
  });

  expect(traces[3]).toMatchObject({
    traceId: "orchestrator:call-wf",
    title: "Parallel crate audit",
    role: "workflow",
    status: "failed",
    errorSummary: "Workflow exited with error",
  });

  // send_message updates latestActivity when not subsequently killed.
  const threadWithMessageOnly: RoderThread = {
    ...thread,
    turns: [
      thread.turns![0],
      {
        ...thread.turns![1],
        items: thread.turns![1].items.slice(0, 2),
      },
    ],
  };
  const activeTraces = deriveOrchestratorSubagentTraces(threadWithMessageOnly);
  expect(activeTraces[2]).toMatchObject({
    traceId: "orchestrator:call-browser",
    status: "running",
    latestActivity: "Message: Check dark theme contrast too",
  });

  // mergeThreadSubagentTraces keeps native traces and avoids duplicating matching traceIds.
  const nativeTraces: SubagentTraceView[] = [
    {
      traceId: "native-1",
      parent: { threadId: "thread-orch-1", turnId: "turn-1" },
      childThreadId: "child-1",
      childTurnId: "cturn-1",
      title: "Native Worker",
      role: "explore",
      status: "completed",
      elapsedMs: 500,
      createdAt: 1000,
      updatedAt: 1500,
      source: "native",
    },
    {
      ...traces[0],
      title: "Native Override",
    },
  ];
  const merged = mergeThreadSubagentTraces(nativeTraces, thread);
  expect(merged.map((trace) => trace.traceId)).toEqual([
    "native-1",
    "orchestrator:call-research",
    "orchestrator:call-swarm-add",
    "orchestrator:call-browser",
    "orchestrator:call-wf",
  ]);
  expect(merged[1].title).toBe("Native Override");
});

test("subagentTraceBlurb falls back to prompt, output, and status labels", () => {
  const base: SubagentTraceView = {
    traceId: "orchestrator:1",
    parent: { threadId: "t1", turnId: "turn1" },
    childThreadId: "",
    childTurnId: "",
    title: "Researcher",
    role: "research",
    status: "running",
    elapsedMs: 0,
    createdAt: 1,
    updatedAt: 1,
    source: "orchestrator",
  };

  expect(subagentTraceBlurb({ ...base, prompt: "Investigate\n  shortcut\n  handlers" })).toBe(
    "Investigate shortcut handlers",
  );
  expect(subagentTraceBlurb({ ...base, output: "Found 3 bindings" })).toBe("Found 3 bindings");
  expect(subagentTraceBlurb({ ...base, status: "completed" })).toBe("Completed");
  expect(subagentTraceBlurb({ ...base, status: "cancelled" })).toBe("Cancelled");
});

test("parseOrchestratorSubagentTool captures swarm metadata and board/native swarm tools without creating duplicate traces", () => {
  expect(
    parseOrchestratorSubagentTool("swarm", {
      action: "title",
      title: "Swarm Panel Overhaul",
    }),
  ).toEqual({
    toolKind: "swarm",
    title: "Swarm Panel Overhaul",
    swarmTitle: "Swarm Panel Overhaul",
    role: "swarm",
    action: "title",
  });

  expect(
    parseOrchestratorSubagentTool("swarm", {
      action: "add",
      name: "worker",
      brief: "Implement shards",
      tasks: ["overview", "board"],
      n: 2,
      model: "gemini-2.5-pro",
      fork: "coordinator",
      workspace: "branch",
    }),
  ).toEqual({
    toolKind: "swarm",
    title: "worker",
    role: "swarm",
    prompt: "Implement shards",
    model: "gemini-2.5-pro",
    workspace: "branch",
    action: "add",
    tasks: ["overview", "board"],
    n: 2,
    fork: "coordinator",
  });

  expect(
    parseOrchestratorSubagentTool("post_message", {
      text: "@swarm-ui-board src/types/swarm.ts is ready",
    }),
  ).toEqual({
    toolKind: "post_message",
    title: "@swarm-ui-board",
    role: "post_message",
    prompt: "@swarm-ui-board src/types/swarm.ts is ready",
  });

  expect(parseOrchestratorSubagentTool("read_board", { status: true })).toEqual({
    toolKind: "read_board",
    title: "Board status",
    role: "read_board",
  });

  expect(parseOrchestratorSubagentTool("swarm_wait", { since: 10 })).toEqual({
    toolKind: "swarm_wait",
    title: "Wait for swarm",
    role: "swarm_wait",
  });

  expect(
    parseOrchestratorSubagentTool("agent_swarm", {
      description: "Audit crates",
      subagent_type: "explore",
      items: ["crate-a", "crate-b"],
    }),
  ).toEqual({
    toolKind: "agent_swarm",
    title: "Audit crates",
    role: "explore",
    prompt: "Audit crates",
    tasks: ["crate-a", "crate-b"],
  });

  expect(
    parseOrchestratorSubagentTool("agent_message_board", {
      action: "post",
      channel: "parser",
      text: "Claimed parser slice",
    }),
  ).toEqual({
    toolKind: "agent_message_board",
    title: "parser",
    role: "agent_message_board",
    action: "post",
    channel: "parser",
    prompt: "Claimed parser slice",
  });

  expect(
    parseOrchestratorSubagentTool("spawn_agent", {
      task_name: "auth-audit",
      agent_type: "reviewer",
      message: "Check token refresh paths",
      model: "claude-sonnet-4-5",
    }),
  ).toEqual({
    toolKind: "spawn_agent",
    title: "auth-audit",
    role: "reviewer",
    prompt: "Check token refresh paths",
    model: "claude-sonnet-4-5",
  });

  expect(
    parseOrchestratorSubagentTool("followup_task", {
      target: "/root/auth-audit",
      message: "Also check refresh token revocation",
    }),
  ).toEqual({
    toolKind: "followup_task",
    title: "/root/auth-audit",
    role: "followup_task",
    recipient: "/root/auth-audit",
    prompt: "Also check refresh token revocation",
  });

  expect(isOrchestratorSubagentTool("post_message")).toBe(true);
  expect(isOrchestratorSubagentTool("agent_swarm")).toBe(true);
  expect(isOrchestratorSubagentTool("read_file")).toBe(false);

  const thread: RoderThread = {
    id: "thread-swarm-meta",
    preview: "Swarm run",
    modelProvider: "antigravity",
    model: "claude-sonnet-4-5",
    createdAt: 1700000000,
    updatedAt: 1700000100,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/workspace",
    turns: [
      {
        id: "turn-1",
        itemsView: "default",
        status: "completed",
        startedAt: 1700000010,
        completedAt: 1700000100,
        items: [
          {
            id: "s1",
            type: "toolExecution",
            toolCallId: "call-title",
            toolName: "swarm",
            status: "completed",
            input: { action: "title", title: "Swarm Panel" },
          },
          {
            id: "s2",
            type: "toolExecution",
            toolCallId: "call-add",
            toolName: "swarm",
            status: "completed",
            input: { action: "add", name: "worker-a", brief: "Do work", model: "model-1" },
          },
          {
            id: "s3",
            type: "toolExecution",
            toolCallId: "call-model",
            toolName: "swarm",
            status: "completed",
            input: { action: "model", name: "worker-a", model: "model-2" },
          },
          {
            id: "s4",
            type: "toolExecution",
            toolCallId: "call-post",
            toolName: "post_message",
            status: "completed",
            input: { text: "@worker-a update" },
          },
          {
            id: "s5",
            type: "toolExecution",
            toolCallId: "call-read",
            toolName: "read_board",
            status: "completed",
            input: { since: 1 },
          },
          {
            id: "s6",
            type: "toolExecution",
            toolCallId: "call-wait",
            toolName: "swarm_wait",
            status: "completed",
            input: { since: 2 },
          },
          {
            id: "s7",
            type: "toolExecution",
            toolCallId: "call-native-spawn",
            toolName: "spawn_agent",
            status: "completed",
            input: { task_name: "native-mate", message: "Inspect" },
          },
          {
            id: "s8",
            type: "toolExecution",
            toolCallId: "call-native-swarm",
            toolName: "agent_swarm",
            status: "completed",
            input: { description: "Fanout", items: ["a", "b"] },
          },
        ],
      },
    ],
  };

  const traces = deriveOrchestratorSubagentTraces(thread);
  expect(traces).toHaveLength(1);
  expect(traces[0]).toMatchObject({
    traceId: "orchestrator:call-add",
    title: "worker-a",
    model: "model-2",
  });
});
