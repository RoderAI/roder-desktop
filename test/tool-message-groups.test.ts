import { expect, test } from "vitest";
import { groupToolMessagesForTranscript } from "../src/lib/tool-message-groups";

test("old mixed tools between user messages collapse into one activity row", () => {
  const tools = [
    createToolMessage("patch-1", "apply_patch", "Edited app.ts", "turn-1"),
    createToolMessage("browser-1", "chrome_click", "Clicked save", "turn-1"),
    createToolMessage("shell-1", "shell", "Ran tests", "turn-1"),
  ];
  const rows = groupToolMessagesForTranscript(
    [createUserMessage("Working"), ...tools, createUserMessage("Next request")],
    { activeTurnId: "turn-1" },
  );
  expect(rows).toHaveLength(3);
  expect(rows[1]).toMatchObject({ kind: "activityGroup" });
  expect(rows[1]).not.toHaveProperty("live");
});

test("assistant messages neither split the tool group nor collapse the latest activity", () => {
  const rows = groupToolMessagesForTranscript(
    [
      createUserMessage("Work"),
      createToolMessage("one", "read_file", "Read one.ts", "turn-1"),
      createAssistantMessage("Progress"),
      createToolMessage("two", "shell", "Tests passed", "turn-1"),
      createAssistantMessage("More progress"),
    ],
    { activeTurnId: "turn-1" },
  );
  const groups = rows.filter((row) => row.kind === "activityGroup");
  expect(groups).toHaveLength(1);
  expect(groups[0]).toMatchObject({
    live: true,
    entries: [{ message: { toolCallId: "one" } }, { message: { toolCallId: "two" } }],
  });
  expect(rows.filter((row) => row.kind === "message" && row.message.role === "assistant")).toHaveLength(2);
});

test("the next user message closes one shared history group across assistant updates", () => {
  const rows = groupToolMessagesForTranscript(
    [
      createUserMessage("First request"),
      createToolMessage("one", "read_file", "Read one.ts", "first"),
      createAssistantMessage("Progress"),
      createToolMessage("two", "shell", "Tests passed", "first"),
      createAssistantMessage("Done"),
      createUserMessage("Second request"),
      createToolMessage("three", "shell", "Next command", "second"),
    ],
    { activeTurnId: "second" },
  );
  const groups = rows.filter((row) => row.kind === "activityGroup");
  expect(groups).toHaveLength(2);
  expect(groups[0]).not.toHaveProperty("live");
  expect(groups[0]).toMatchObject({
    entries: [{ message: { toolCallId: "one" } }, { message: { toolCallId: "two" } }],
  });
  expect(groups[1]).toMatchObject({ live: true, entries: [{ message: { toolCallId: "three" } }] });
});

test("the latest active tool run is a single live scroll region with a stable key", () => {
  const tools = Array.from({ length: 8 }, (_, index) =>
    createToolMessage(`tool-${index}`, "shell", `Command ${index}`, "turn-1"),
  );
  const rows = groupToolMessagesForTranscript(tools, { activeTurnId: "turn-1" });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ kind: "activityGroup", live: true });
  if (rows[0].kind !== "activityGroup") throw Error("Expected a live tool group");
  expect(rows[0].entries).toHaveLength(8);
  const next = groupToolMessagesForTranscript(
    [...tools, createToolMessage("tool-next", "shell", "Another command", "turn-1")],
    { activeTurnId: "turn-1" },
  );
  expect(next[0]).toHaveProperty("id", rows[0].id);
  const finished = groupToolMessagesForTranscript([...tools, createAssistantMessage("Done")]);
  expect(finished[0]).toMatchObject({ kind: "activityGroup" });
  expect(finished[0]).not.toHaveProperty("live");
  expect(finished[0]).not.toHaveProperty("id", rows[0].id);
});

test("a live tail never absorbs tools from before the next user message", () => {
  const rows = groupToolMessagesForTranscript(
    [
      createToolMessage("old-1", "read_file", "Read old.ts", "old"),
      createToolMessage("old-2", "read_file", "Read old2.ts", "old"),
      createUserMessage("Next request"),
      createToolMessage("new-1", "read_file", "Read new.ts", "new"),
    ],
    { activeTurnId: "new" },
  );
  expect(rows).toHaveLength(3);
  expect(rows[0]).not.toHaveProperty("live");
  expect(rows[2]).toMatchObject({ live: true, entries: [{ message: { turnId: "new" } }] });
});

test("read-file tools on separate user requests stay in separate groups", () => {
  const grouped = groupToolMessagesForTranscript([
    createToolMessage("tool-1", "read_file", "Read README.md"),
    createToolMessage("tool-2", "read_file", "Read package.json"),
    createUserMessage("Next request"),
    createToolMessage("tool-3", "read_file", "Read tsconfig.json"),
  ]);

  expect(plain(grouped)).toEqual([
    {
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
    {
      kind: "message",
      message: createUserMessage("Next request"),
    },
    {
      kind: "message",
      message: createToolMessage("tool-3", "read_file", "Read tsconfig.json"),
    },
  ]);
});

test("adjacent skill read tool messages collapse into one transcript group", () => {
  const grouped = groupToolMessagesForTranscript([
    createToolMessage("tool-1", "read_skill", "Read ai-sdk Skill"),
    createToolMessage("tool-2", "read_skill_file", "Read ai-sdk streaming.md"),
    createToolMessage("tool-3", "read_file", "Read README.md"),
  ]);

  expect(plain(grouped)).toEqual([
    {
      id: "activity-group:tool-1:tool-3",
      kind: "activityGroup",
      summary: {
        commands: 0,
        files: 2,
        label: "Explored 2 files",
        searches: 0,
      },
      entries: [
        {
          id: "tool-group:read_skill:tool-1:tool-2",
          kind: "readSkillGroup",
          messages: [
            createToolMessage("tool-1", "read_skill", "Read ai-sdk Skill"),
            createToolMessage("tool-2", "read_skill_file", "Read ai-sdk streaming.md"),
          ],
        },
        {
          kind: "message",
          message: createToolMessage("tool-3", "read_file", "Read README.md"),
        },
      ],
    },
  ]);
});

test("adjacent search tool messages collapse into one transcript group", () => {
  const grouped = groupToolMessagesForTranscript([
    createToolMessage("tool-1", "glob", 'Searched "node_modules/.pnpm/7zip-bin@5.2.0/node_modules/7zip-bin/README.md"'),
    createToolMessage("tool-2", "glob", 'Searched "examples/extensions/aurora-theme/package.json"'),
    createToolMessage("tool-3", "search_files", 'Searched for "ToolTimelineItem" in src/components'),
    createAssistantMessage("Done."),
  ]);

  expect(plain(grouped)).toEqual([
    {
      id: "activity-group:tool-1:tool-3",
      kind: "activityGroup",
      summary: {
        commands: 0,
        files: 0,
        label: "Explored 3 searches",
        searches: 3,
      },
      entries: [
        {
          id: "tool-group:search:tool-1:tool-3",
          kind: "searchGroup",
          messages: [
            createToolMessage(
              "tool-1",
              "glob",
              'Searched "node_modules/.pnpm/7zip-bin@5.2.0/node_modules/7zip-bin/README.md"',
            ),
            createToolMessage("tool-2", "glob", 'Searched "examples/extensions/aurora-theme/package.json"'),
            createToolMessage("tool-3", "search_files", 'Searched for "ToolTimelineItem" in src/components'),
          ],
        },
      ],
    },
    {
      kind: "message",
      message: createAssistantMessage("Done."),
    },
  ]);
});

test("completed tool runs collapse into one expandable activity group", () => {
  const grouped = groupToolMessagesForTranscript([
    createUserMessage("Inspect this repo."),
    createToolMessage("tool-1", "read_file", "Read README.md"),
    createToolMessage("tool-2", "read_file", "Read package.json"),
    createToolMessage("tool-3", "grep", 'Searched for "Transcript" in src'),
    createToolMessage("tool-4", "shell", "Ran pnpm test"),
    createAssistantMessage("Done."),
  ]);

  expect(plain(grouped)).toEqual([
    {
      kind: "message",
      message: createUserMessage("Inspect this repo."),
    },
    {
      id: "activity-group:tool-1:tool-4",
      kind: "activityGroup",
      summary: {
        commands: 1,
        files: 2,
        label: "Explored 2 files, 1 search, ran 1 command",
        searches: 1,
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
        {
          kind: "message",
          message: createToolMessage("tool-3", "grep", 'Searched for "Transcript" in src'),
        },
        {
          kind: "message",
          message: createToolMessage("tool-4", "shell", "Ran pnpm test"),
        },
      ],
    },
    {
      kind: "message",
      message: createAssistantMessage("Done."),
    },
  ]);
});

test("namespaced exploration tools collapse into activity groups", () => {
  const grouped = groupToolMessagesForTranscript([
    createToolMessage("tool-1", "functions.read_file", "Read README.md"),
    createToolMessage("tool-2", "functions.grep", 'Searched for "Timeline" in src'),
    createToolMessage("tool-3", "functions.exec_command", "Ran pnpm test"),
  ]);

  expect(plain(grouped)).toEqual([
    {
      id: "activity-group:tool-1:tool-3",
      kind: "activityGroup",
      summary: {
        commands: 1,
        files: 1,
        label: "Explored 1 file, 1 search, ran 1 command",
        searches: 1,
      },
      entries: [
        {
          kind: "message",
          message: createToolMessage("tool-1", "functions.read_file", "Read README.md"),
        },
        {
          kind: "message",
          message: createToolMessage("tool-2", "functions.grep", 'Searched for "Timeline" in src'),
        },
        {
          kind: "message",
          message: createToolMessage("tool-3", "functions.exec_command", "Ran pnpm test"),
        },
      ],
    },
  ]);
});

test("goal tool mechanics are omitted from transcript activity", () => {
  const grouped = groupToolMessagesForTranscript([
    createToolMessage("tool-0", "get_goal", "Goal active: Inspect this repo."),
    createToolMessage("tool-1", "create_goal", "Goal active: Inspect this repo."),
    createToolMessage("tool-1b", "update_goal", "Goal complete: Inspect this repo."),
    createToolMessage("tool-1c", "update_plan", "Continue investigating the resize path."),
    createToolMessage("tool-1d", "verification_review", "Verification completed: 1 changed files, 2 tests recorded"),
    createToolMessage("tool-2", "list_files", "Listed files in ."),
    createToolMessage("tool-3", "read_file", "Read README.md"),
  ]);

  expect(plain(grouped)).toEqual([
    {
      id: "activity-group:tool-2:tool-3",
      kind: "activityGroup",
      summary: {
        commands: 0,
        files: 2,
        label: "Explored 2 files",
        searches: 0,
      },
      entries: [
        {
          kind: "message",
          message: createToolMessage("tool-2", "list_files", "Listed files in ."),
        },
        {
          kind: "message",
          message: createToolMessage("tool-3", "read_file", "Read README.md"),
        },
      ],
    },
  ]);
});

test("write stdin commands collapse into completed activity groups", () => {
  const grouped = groupToolMessagesForTranscript([
    createToolMessage("tool-1", "read_file", "Read package.json"),
    createToolMessage("tool-2", "write_stdin", "Ran pnpm typecheck"),
    createToolMessage("tool-3", "shell", "Ran pnpm lint"),
  ]);

  expect(plain(grouped)).toEqual([
    {
      id: "activity-group:tool-1:tool-3",
      kind: "activityGroup",
      summary: {
        commands: 2,
        files: 1,
        label: "Explored 1 file, ran 2 commands",
        searches: 0,
      },
      entries: [
        {
          kind: "message",
          message: createToolMessage("tool-1", "read_file", "Read package.json"),
        },
        {
          kind: "message",
          message: createToolMessage("tool-2", "write_stdin", "Ran pnpm typecheck"),
        },
        {
          kind: "message",
          message: createToolMessage("tool-3", "shell", "Ran pnpm lint"),
        },
      ],
    },
  ]);
});

test("running tool runs stay expanded while progress is active", () => {
  const grouped = groupToolMessagesForTranscript([
    createToolMessage("tool-1", "read_file", "Read README.md"),
    {
      ...createToolMessage("tool-2", "read_file", "Reading package.json"),
      status: "streaming",
      toolStatus: "running",
    },
  ]);

  expect(grouped).toHaveLength(1);
  expect(grouped[0]).toMatchObject({
    id: "live-activity-group:tool-1",
    kind: "activityGroup",
    live: true,
    entries: [
      { kind: "message", message: { toolCallId: "tool-1" } },
      { kind: "message", message: { toolCallId: "tool-2", toolStatus: "running" } },
    ],
  });
});

test("completed tools stay expanded while their turn is still active", () => {
  const grouped = groupToolMessagesForTranscript(
    [
      createToolMessage("tool-1", "read_file", "Read README.md", "turn-1"),
      createToolMessage("tool-2", "grep", 'Searched for "Transcript" in src', "turn-1"),
    ],
    { activeTurnId: "turn-1" },
  );

  expect(grouped).toHaveLength(1);
  expect(grouped[0]).toMatchObject({
    kind: "activityGroup",
    live: true,
    entries: [
      { kind: "message", message: { toolCallId: "tool-1" } },
      { kind: "message", message: { toolCallId: "tool-2" } },
    ],
  });
});

test("failed tool activity stays inside the completed exploration group", () => {
  const grouped = groupToolMessagesForTranscript([
    createToolMessage("tool-1", "read_file", "Read README.md"),
    createFailedToolMessage("tool-2", "read_file", "Failed to read package.json"),
    createToolMessage("tool-3", "grep", 'Searched for "Transcript" in src'),
  ]);

  expect(plain(grouped)).toEqual([
    {
      id: "activity-group:tool-1:tool-3",
      kind: "activityGroup",
      summary: {
        commands: 0,
        files: 2,
        label: "Explored 2 files, 1 search",
        searches: 1,
      },
      entries: [
        {
          id: "tool-group:read_file:tool-1:tool-2",
          kind: "readFileGroup",
          messages: [
            createToolMessage("tool-1", "read_file", "Read README.md"),
            createFailedToolMessage("tool-2", "read_file", "Failed to read package.json"),
          ],
        },
        {
          kind: "message",
          message: createToolMessage("tool-3", "grep", 'Searched for "Transcript" in src'),
        },
      ],
    },
  ]);
});

test("orchestrator subagent calls emit in a dedicated subagentGroup separate from activityGroup", () => {
  const subagent1 = createSubagentMessage("sub-1", "Shortcuts Researcher", "research", "turn-1", {
    status: "streaming",
    toolStatus: "running",
  });
  const subagent2 = createSubagentMessage("sub-2", "UI Auditor", "research", "turn-1");
  const rows = groupToolMessagesForTranscript(
    [
      createUserMessage("Research and check files"),
      createToolMessage("read-1", "read_file", "Read a.ts", "turn-1"),
      subagent1,
      subagent2,
      createToolMessage("read-2", "read_file", "Read b.ts", "turn-1"),
      createToolMessage("cmd-1", "run_command", "Ran pnpm test", "turn-1"),
    ],
    { activeTurnId: "turn-1" },
  );

  expect(rows.map((row) => row.kind)).toEqual(["message", "subagentGroup", "activityGroup"]);
  expect(rows[1]).toMatchObject({
    id: "live-subagent-group:sub-1",
    kind: "subagentGroup",
    live: true,
    messages: [subagent1, subagent2],
  });
  expect(rows[2]).toMatchObject({
    id: "live-activity-group:read-1",
    kind: "activityGroup",
    live: true,
    summary: {
      commands: 1,
      files: 2,
      label: "Explored 2 files, ran 1 command",
      searches: 0,
    },
  });

  const finished = groupToolMessagesForTranscript([
    { ...subagent1, status: "complete", toolStatus: "complete" },
    createAssistantMessage("Done."),
  ]);
  expect(finished).toHaveLength(2);
  expect(finished[0]).toMatchObject({
    id: "subagent-group:sub-1:sub-1",
    kind: "subagentGroup",
  });
  expect(finished[0]).not.toHaveProperty("live");
});

function createToolMessage(toolCallId, toolName, text, turnId) {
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
  };
}

function createSubagentMessage(toolCallId, title, role, turnId, overrides = {}) {
  const summary = `${title} · ${role}`;
  return {
    ...createToolMessage(toolCallId, "Run invoke_subagent", summary, turnId),
    orchestratorSubagent: {
      toolKind: "invoke_subagent",
      title,
      role,
    },
    ...overrides,
  };
}

function createFailedToolMessage(toolCallId, toolName, text, turnId) {
  return {
    ...createToolMessage(toolCallId, toolName, text, turnId),
    status: "failed",
    toolStatus: "failed",
  };
}

function createUserMessage(text) {
  return {
    id: "user-1",
    role: "user",
    status: "complete",
    text,
  };
}

function createAssistantMessage(text) {
  return {
    id: "assistant-1",
    role: "assistant",
    status: "complete",
    text,
  };
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}
