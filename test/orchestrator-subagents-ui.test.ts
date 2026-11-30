import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { OrchestratorSubagentsCard } from "../src/components/orchestrator-subagents-card";
import { TraceEvents } from "../src/components/subagent-trace-events";
import { TopBar } from "../src/components/top-bar";
import { roderIpc } from "../src/lib/roder-ipc";
import type { ConversationMessage, SubagentTraceView } from "../src/types/roder";

function makeSubagentMessage(
  id: string,
  overrides: Partial<ConversationMessage> & {
    meta?: Partial<NonNullable<ConversationMessage["orchestratorSubagent"]>>;
  } = {},
): ConversationMessage {
  const { meta, ...rest } = overrides;
  return {
    id,
    role: "tool",
    text: meta?.title ?? "Subagent",
    toolName: "Run invoke_subagent",
    toolCallId: id,
    toolStatus: "complete",
    orchestratorSubagent: {
      toolKind: "invoke_subagent",
      title: "Keyboard Shortcuts Researcher",
      role: "research",
      prompt: "Inspect keyboard shortcut handlers across the workspace.",
      model: "gemini-2.5-pro",
      ...meta,
    },
    ...rest,
  };
}

test("OrchestratorSubagentsCard renders counts, titles, roles, models, statuses, and prompt/output", () => {
  const messages: ConversationMessage[] = [
    makeSubagentMessage("m1", {
      toolStatus: "running",
      meta: { title: "Shortcuts Researcher", role: "research", model: "gemini-2.5-pro", prompt: "Find shortcuts" },
    }),
    makeSubagentMessage("m2", {
      toolStatus: "running",
      meta: { title: "Browser Verifier", role: "browser" },
    }),
    makeSubagentMessage("m3", {
      toolStatus: "complete",
      toolOutput: "**Verified**\n\n- All bindings intact",
      meta: { title: "Test Runner", role: "shell", prompt: "Run vitest suite" },
    }),
    makeSubagentMessage("m4", {
      toolStatus: "complete",
      meta: { title: "Lint Checker", role: "general" },
    }),
    makeSubagentMessage("m5", {
      toolStatus: "complete",
      meta: { title: "Type Checker", role: "general" },
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(OrchestratorSubagentsCard, {
      messages,
      live: true,
      onOpenSubagentsPanel: () => {},
    }),
  );

  expect(html).toContain("Subagents");
  expect(html).toContain(">5<");
  expect(html).toContain("2 running · 3 done");
  expect(html).toContain("Open Swarm");
  expect(html).toContain('aria-expanded="true"');
  expect(html).toContain("Shortcuts Researcher");
  expect(html).toContain("research");
  expect(html).toContain("gemini-2.5-pro");
  expect(html).toContain("Running");
  expect(html).toContain("Done");
  expect(html).toContain("Find shortcuts");
  expect(html).toContain("Run vitest suite");
  expect(html).toContain("<ul");
  expect(html).toContain("All bindings intact");
});

test("OrchestratorSubagentsCard humanizes snake_case titles and integrates details into the row summary", () => {
  const html = renderToStaticMarkup(
    React.createElement(OrchestratorSubagentsCard, {
      messages: [
        makeSubagentMessage("m-snake", {
          toolStatus: "complete",
          meta: {
            title: "model_picker",
            role: "send_message",
            model: undefined,
            prompt: "Verify composer model picker.",
          },
        }),
      ],
    }),
  );

  expect(html).toContain(">MP<");
  expect(html).toContain('title="model_picker"');
  expect(html).toContain(">Model picker<");
  expect(html).toContain(">send_message<");
  expect(html).not.toContain(">Details<");
  expect(html).toContain("Verify composer model picker.");
});

test("OrchestratorSubagentsCard summarizes completed and failed states and respects open=false", () => {
  const allCompleted = [
    makeSubagentMessage("c1", { toolStatus: "complete" }),
    makeSubagentMessage("c2", { toolStatus: "complete" }),
    makeSubagentMessage("c3", { toolStatus: "complete" }),
    makeSubagentMessage("c4", { toolStatus: "complete" }),
    makeSubagentMessage("c5", { toolStatus: "complete" }),
  ];
  const completedHtml = renderToStaticMarkup(
    React.createElement(OrchestratorSubagentsCard, { messages: allCompleted }),
  );
  expect(completedHtml).toContain("5 done");
  expect(completedHtml).not.toContain("Open Swarm");

  const oneFailed = [
    makeSubagentMessage("f1", {
      toolStatus: "failed",
      toolOutput: "Permission denied",
      meta: { title: "Patch Applier", role: "general" },
    }),
  ];
  const failedOpenHtml = renderToStaticMarkup(React.createElement(OrchestratorSubagentsCard, { messages: oneFailed }));
  expect(failedOpenHtml).toContain("1 failed");
  expect(failedOpenHtml).toContain("text-destructive");
  expect(failedOpenHtml).toContain("Failed");
  expect(failedOpenHtml).toContain("Patch Applier");
  expect(failedOpenHtml).toContain('aria-expanded="true"');

  const failedClosedHtml = renderToStaticMarkup(
    React.createElement(OrchestratorSubagentsCard, { messages: oneFailed, open: false }),
  );
  expect(failedClosedHtml).toContain("1 failed");
  expect(failedClosedHtml).toContain('aria-expanded="false"');
  expect(failedClosedHtml).not.toContain("Patch Applier");
});

test("TraceEvents renders orchestrator prompt and output directly without calling IPC", () => {
  const spy = vi.spyOn(roderIpc, "readSubagentTrace").mockRejectedValue(new Error("Should not call IPC"));
  const trace: SubagentTraceView = {
    traceId: "orchestrator:call-1",
    parent: { threadId: "thread-1", turnId: "turn-1" },
    childThreadId: "",
    childTurnId: "",
    title: "API Auditor",
    role: "research",
    status: "completed",
    elapsedMs: 1200,
    createdAt: 1000,
    updatedAt: 2200,
    source: "orchestrator",
    prompt: "Check all IPC routes for timeout handling.",
    output: "### Audit\n\n- Found 2 routes needing extended timeouts",
  };

  const html = renderToStaticMarkup(React.createElement(TraceEvents, { trace }));
  expect(spy).not.toHaveBeenCalled();
  expect(html).toContain("Prompt");
  expect(html).toContain("Check all IPC routes for timeout handling.");
  expect(html).toContain("Output");
  expect(html).toContain("<h3");
  expect(html).toContain("Found 2 routes needing extended timeouts");
  expect(html).not.toContain("Loading trace");
  spy.mockRestore();

  const emptyTrace: SubagentTraceView = {
    ...trace,
    prompt: null,
    output: null,
  };
  const emptyHtml = renderToStaticMarkup(React.createElement(TraceEvents, { trace: emptyTrace }));
  expect(emptyHtml).toContain("No trace details recorded.");
});

test.each(["content", "window"] as const)(
  "the %s top bar shows Subagents pill only when subagentsSummary has total > 0",
  (placement) => {
    const baseProps: React.ComponentProps<typeof TopBar> = {
      threads: [],
      folders: [],
      activeFolderPath: "/Users/pz/project",
      status: { state: "ready", binary: "roder" },
      workspacePanelOpen: false,
      workspacePanelToggleVisible: true,
      extensionSidebarVisible: false,
      sidebarOpen: false,
      placement,
      onNewProject: () => {},
      onNewThread: () => {},
      onOpenSettings: () => {},
      onRestart: () => {},
      onToggleSidebar: () => {},
      onSelectFolder: () => {},
      onSelectThread: () => {},
      onToggleWorkspacePanelShell: () => {},
    };

    const withoutSummary = renderToStaticMarkup(React.createElement(TopBar, baseProps));
    expect(withoutSummary).not.toContain("Subagents");

    const zeroSummary = renderToStaticMarkup(
      React.createElement(TopBar, {
        ...baseProps,
        subagentsSummary: { total: 0, active: 0, onOpen: () => {} },
      }),
    );
    expect(zeroSummary).not.toContain("Subagents");

    const activeSummary = renderToStaticMarkup(
      React.createElement(TopBar, {
        ...baseProps,
        subagentsSummary: { total: 4, active: 2, onOpen: () => {} },
      }),
    );
    expect(activeSummary).toContain('aria-label="Subagents: 4 total, 2 active"');
    expect(activeSummary).toContain("Subagents");
    expect(activeSummary).toContain(">4<");
    expect(activeSummary).toContain("2 active");

    const doneSummary = renderToStaticMarkup(
      React.createElement(TopBar, {
        ...baseProps,
        subagentsSummary: { total: 3, active: 0, onOpen: () => {} },
      }),
    );
    expect(doneSummary).toContain('aria-label="Subagents: 3 total"');
    expect(doneSummary).toContain(">3<");
    expect(doneSummary).not.toContain(" active<");

    const swarmSummary = renderToStaticMarkup(
      React.createElement(TopBar, {
        ...baseProps,
        subagentsSummary: { total: 4, active: 2, isSwarm: true, onOpen: () => {} },
      }),
    );
    expect(swarmSummary).toContain('aria-label="Swarm: 4 total, 2 active"');
    expect(swarmSummary).toContain("Swarm");
    expect(swarmSummary).toContain(">4<");
    expect(swarmSummary).toContain("2 active");
  },
);
