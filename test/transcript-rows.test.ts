import { expect, test } from "vitest";
import {
  buildTranscriptRows,
  reconcileTranscriptRows,
  transcriptRowDisclosureKeys,
  transcriptRowsSearchText,
} from "../src/lib/transcript-rows";
import type { ConversationMessage } from "../src/types/roder";

test("builds stable rows for collapsed activity groups", () => {
  const rows = buildTranscriptRows({
    messages: [
      createToolMessage("tool-1", "read_file", "Read README.md"),
      createToolMessage("tool-2", "read_file", "Read package.json"),
    ],
  });

  expect(plain(rows)).toEqual([
    {
      disclosureKey: "disclosure:activity-group:tool-1:tool-2",
      key: "activity-group:tool-1:tool-2",
      kind: "entry",
      entry: {
        id: "activity-group:tool-1:tool-2",
        kind: "activityGroup",
        summary: {
          commands: 0,
          files: 2,
          label: "Explored 2 files",
          searches: 0,
        },
        entries: [
          {
            id: "tool-group:read_file:tool-1:tool-2",
            kind: "readFileGroup",
            messages: [
              createToolMessage("tool-1", "read_file", "Read README.md"),
              createToolMessage("tool-2", "read_file", "Read package.json"),
            ],
          },
        ],
      },
      entryIsTool: true,
      nextIsTool: false,
      previousIsTool: false,
    },
  ]);
  expect(transcriptRowDisclosureKeys(rows[0])).toEqual([
    "disclosure:activity-group:tool-1:tool-2",
    "disclosure:activity-group:tool-1:tool-2:nested:disclosure:tool-group:read_file:tool-1:tool-2",
  ]);
});

test("does not add a thread review-change row", () => {
  const message = createUserMessage("Review this.");
  const rows = buildTranscriptRows({ messages: [message] });

  expect(rows.map((row) => row.key)).toEqual(["message:user-1"]);
});

test("appends and removes the working row without changing existing keys", () => {
  const message = createAssistantMessage("Thinking", "turn-1");
  const idleRows = buildTranscriptRows({ messages: [message] });
  const workingRows = buildTranscriptRows({ messages: [message], showWorkingIndicator: true });

  expect(idleRows.map((row) => row.key)).toEqual(["message:assistant-1"]);
  expect(workingRows.map((row) => row.key)).toEqual(["message:assistant-1", "thread-working-indicator"]);
  expect(workingRows[1]).toMatchObject({ key: "thread-working-indicator", kind: "working" });
});

test("uses a stable working row for an otherwise empty transcript", () => {
  expect(buildTranscriptRows({ messages: [], showWorkingIndicator: true }).map((row) => row.key)).toEqual([
    "thread-working-indicator",
  ]);
});

test("preserves disclosure keys for active-turn compact tool groups", () => {
  const rows = buildTranscriptRows({
    activeTurnId: "turn-1",
    messages: [
      createToolMessage("tool-1", "read_file", "Read README.md", "turn-1"),
      createToolMessage("tool-2", "read_file", "Reading package.json", "turn-1", {
        status: "streaming",
        toolStatus: "running",
      }),
    ],
  });

  expect(rows[0]).toMatchObject({
    disclosureKey: "disclosure:live-activity-group:tool-1",
    key: "live-activity-group:tool-1",
    kind: "entry",
  });
  expect(transcriptRowDisclosureKeys(rows[0])).toEqual([
    "disclosure:live-activity-group:tool-1",
    "disclosure:live-activity-group:tool-1:nested:disclosure:message:tool:tool-1",
    "disclosure:live-activity-group:tool-1:nested:disclosure:message:tool:tool-2",
  ]);
});

test("preserves disclosure keys for active-turn completed shell tools", () => {
  const rows = buildTranscriptRows({
    activeTurnId: "turn-1",
    messages: [
      createToolMessage("tool-1", "shell", "Ran ls", "turn-1", {
        toolInput: "ls",
        toolOutput: "README.md",
      }),
    ],
  });

  expect(rows[0]).toMatchObject({
    disclosureKey: "disclosure:live-activity-group:tool-1",
    key: "live-activity-group:tool-1",
    kind: "entry",
  });
  expect(transcriptRowDisclosureKeys(rows[0])).toEqual([
    "disclosure:live-activity-group:tool-1",
    "disclosure:live-activity-group:tool-1:nested:disclosure:message:tool:tool-1",
  ]);
});

test("builds searchable text for virtualized rows that are not mounted", () => {
  const rows = buildTranscriptRows({
    messages: [
      createUserMessage("Find alpha", "turn-1"),
      createToolMessage("tool-1", "shell", "Ran rg", "turn-1", {
        toolInput: "rg alpha",
        toolOutput: "alpha.ts",
        toolSubject: "search alpha",
      }),
      createAssistantMessage("Found alpha in alpha.ts", "turn-1"),
    ],
  });
  const searchText = transcriptRowsSearchText(rows);

  expect(searchText).toContain("Find alpha");
  expect(searchText).toContain("$ rg alpha");
  expect(searchText).toContain("alpha.ts");
  expect(searchText).toContain("Found alpha in alpha.ts");
});

test("excludes mounted rows from the hidden search mirror text", () => {
  const rows = buildTranscriptRows({
    messages: [createUserMessage("Visible alpha", "turn-1"), createAssistantMessage("Hidden beta", "turn-1")],
  });
  const searchText = transcriptRowsSearchText(rows, {
    excludedRowKeys: new Set(["message:user-1"]),
  });

  expect(searchText).not.toContain("Visible alpha");
  expect(searchText).toContain("Hidden beta");
});

test("interleaves subagent lifecycle chips after their anchor messages", () => {
  const user = createUserMessage("Delegate cleanup", "turn-1");
  const tool = createToolMessage("tool-1", "shell", "ran cleanup", "turn-1");
  const rows = buildTranscriptRows({
    messages: [user, tool],
    subagentLifecycleEvents: [
      {
        id: "lifecycle:trace-1:started working:1",
        traceId: "trace-1",
        threadId: "thread-1",
        turnId: "turn-1",
        title: "Token cleanup",
        role: "explore",
        verb: "started working",
        at: 1,
        afterMessageId: user.id,
      },
      {
        id: "lifecycle:trace-1:finished:2",
        traceId: "trace-1",
        threadId: "thread-1",
        turnId: "turn-1",
        title: "Token cleanup",
        role: "explore",
        verb: "finished",
        at: 2,
        afterMessageId: tool.id,
      },
    ],
  });

  expect(rows.map((row) => row.kind)).toEqual(["entry", "subagentLifecycle", "entry", "subagentLifecycle"]);
  expect(rows[1]).toMatchObject({
    kind: "subagentLifecycle",
    event: { title: "Token cleanup", verb: "started working" },
  });
  expect(rows[3]).toMatchObject({
    kind: "subagentLifecycle",
    event: { title: "Token cleanup", verb: "finished" },
  });
});

test("builds non-tool-spaced disclosure rows for orchestrator subagentGroup entries", () => {
  const subagent = createToolMessage("sub-1", "Run invoke_subagent", "Shortcuts Researcher · research", "turn-1", {
    orchestratorSubagent: {
      toolKind: "invoke_subagent",
      title: "Shortcuts Researcher",
      role: "research",
      prompt: "Find global shortcuts",
    },
    toolOutput: "Found Cmd+K",
  });
  const read = createToolMessage("read-1", "read_file", "Read app.ts", "turn-1");
  const rows = buildTranscriptRows({
    activeTurnId: "turn-1",
    messages: [subagent, read],
  });

  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    kind: "entry",
    key: "live-subagent-group:sub-1",
    disclosureKey: "disclosure:live-subagent-group:sub-1",
    entryIsTool: false,
    previousIsTool: false,
    nextIsTool: true,
    turnId: "turn-1",
    entry: {
      kind: "subagentGroup",
      live: true,
      messages: [subagent],
    },
  });
  expect(rows[1]).toMatchObject({
    kind: "entry",
    entryIsTool: true,
    previousIsTool: false,
  });
  expect(transcriptRowDisclosureKeys(rows[0])).toEqual(["disclosure:live-subagent-group:sub-1"]);

  const searchText = transcriptRowsSearchText(rows);
  expect(searchText).toContain("Shortcuts Researcher · research");
  expect(searchText).toContain("Find global shortcuts");
  expect(searchText).toContain("Found Cmd+K");

  const idleRows = buildTranscriptRows({
    messages: [subagent, read],
  });
  const reconciled = reconcileTranscriptRows(rows, idleRows);
  expect(reconciled[0]).toBe(idleRows[0]);
  expect(reconciled[0].entry).toMatchObject({ kind: "subagentGroup" });
  expect(reconciled[0].entry).not.toHaveProperty("live");
  expect(reconciled[1]).toBe(idleRows[1]);

  const idleRowsAgain = buildTranscriptRows({
    messages: [subagent, read],
  });
  expect(reconcileTranscriptRows(idleRows, idleRowsAgain)).toBe(idleRows);
});

function createToolMessage(
  toolCallId: string,
  toolName: string,
  text: string,
  turnId?: string,
  options: Partial<ConversationMessage> = {},
): ConversationMessage {
  return {
    id: `tool:${toolCallId}`,
    role: "tool",
    status: "complete",
    text,
    ...(turnId ? { turnId } : {}),
    toolCallId,
    toolName,
    toolStatus: "complete",
    toolSummary: text,
    ...options,
  };
}

function createUserMessage(text: string, turnId?: string, id = "user-1"): ConversationMessage {
  return {
    id,
    role: "user",
    status: "complete",
    text,
    ...(turnId ? { turnId } : {}),
  };
}

function createAssistantMessage(text: string, turnId?: string, id = "assistant-1"): ConversationMessage {
  return {
    id,
    role: "assistant",
    status: "complete",
    text,
    ...(turnId ? { turnId } : {}),
  };
}

function plain(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}
