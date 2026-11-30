import { expect, test, vi } from "vitest";
import { AgentBackendsManager, type ExternalBackendClient } from "../electron/roder/agent-backends";
import type { RoderThread } from "../src/types/roder";
import type { TeamDescriptor, TeamMailboxMessage } from "../src/types/swarm";

async function loadRoderStore(
  request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async () => ({})),
) {
  vi.resetModules();
  const saved = new Map<string, string>();
  const localStorage = {
    getItem: vi.fn<(key: string) => string | null>((key) => saved.get(key) ?? null),
    setItem: vi.fn<(key: string, value: string) => void>((key, value) => {
      saved.set(key, value);
    }),
    removeItem: vi.fn<(key: string) => void>(),
    clear: vi.fn<() => void>(),
    key: vi.fn<(index: number) => string | null>(() => null),
    length: 0,
  } as unknown as Storage;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: localStorage,
  });
  globalThis.window = {
    localStorage,
    roderDesktop: {
      start: vi.fn<Window["roderDesktop"]["start"]>(async () => ({
        state: "ready",
        binary: "test",
        cwd: "/workspace",
      })),
      restart: vi.fn<Window["roderDesktop"]["restart"]>(async () => ({
        state: "ready",
        binary: "test",
        cwd: "/workspace",
      })),
      status: vi.fn<Window["roderDesktop"]["status"]>(async () => ({
        state: "ready",
        binary: "test",
        cwd: "/workspace",
      })),
      appearance: vi.fn<Window["roderDesktop"]["appearance"]>(async () => "light"),
      openWorkspaceFolder: vi.fn<Window["roderDesktop"]["openWorkspaceFolder"]>(async () => null),
      openWorkspaceFolders: vi.fn<Window["roderDesktop"]["openWorkspaceFolders"]>(async () => null),
      request,
      onAppearance: () => () => undefined,
      onNotification: () => () => undefined,
      onStatus: () => () => undefined,
      onStderr: () => () => undefined,
    },
  } as unknown as Window & typeof globalThis;

  const [{ useRoderStore }, { roderIpc }] = await Promise.all([
    import("../src/stores/roder-store"),
    import("../src/lib/roder-ipc"),
  ]);
  return { store: useRoderStore, roderIpc };
}

function makeTeam(overrides: Partial<TeamDescriptor> = {}): TeamDescriptor {
  return {
    id: "team-1",
    leadThreadId: "thread-lead",
    displayMode: "in_process",
    members: [
      {
        id: "lead",
        role: "lead",
        name: "Lead",
        taskName: "root",
        agentPath: "/root",
        threadId: "thread-lead",
        parentThreadId: null,
        currentTurnId: "turn-lead",
        modelProvider: "anthropic",
        model: "claude-sonnet-4-5",
        status: "running",
        paneId: null,
      },
      {
        id: "member-1",
        role: "teammate",
        name: "parser:coder",
        taskName: "parser",
        agentPath: "/root/parser",
        threadId: "thread-child-1",
        parentThreadId: "thread-lead",
        currentTurnId: "turn-child-1",
        modelProvider: "anthropic",
        model: "claude-sonnet-4-5",
        status: "running",
        paneId: null,
      },
    ],
    tasks: [
      {
        id: "task-1",
        title: "Build parser",
        status: "in_progress",
        assigneeMemberId: "member-1",
      },
    ],
    ...overrides,
  };
}

function makeMailboxMessage(overrides: Partial<TeamMailboxMessage> = {}): TeamMailboxMessage {
  return {
    id: "msg-1",
    teamId: "team-1",
    fromMemberId: "lead",
    toMemberId: "member-1",
    kind: "NEW_TASK",
    text: "Implement the parser and tests",
    delivered: true,
    timestamp: "2026-11-28T21:40:00Z",
    ...overrides,
  };
}

test("store reduces team/* and agentSwarm/* notifications while preserving subagent traces", async () => {
  const { store } = await loadRoderStore();
  store.setState({ activeThreadId: "thread-lead" });
  const notify = store.getState().applyNotification;

  const team = makeTeam();
  notify({ method: "team/started", params: { team } });

  expect(store.getState().swarmTeamsById["team-1"]).toMatchObject({
    id: "team-1",
    leadThreadId: "thread-lead",
    displayMode: "in_process",
    tasks: [{ id: "task-1", title: "Build parser", status: "in_progress", assigneeMemberId: "member-1" }],
  });
  expect(store.getState().swarmTeamsById["team-1"]?.members.map((member) => member.id)).toEqual(["lead", "member-1"]);
  expect(store.getState().swarmTeamIdsByThread["thread-lead"]).toEqual(["team-1"]);
  expect(store.getState().swarmTeamIdsByThread["thread-child-1"]).toEqual(["team-1"]);
  // Existing subagent trace pipeline still receives team notifications.
  expect(store.getState().subagentTracesByThread["thread-lead"]).toHaveLength(1);

  notify({
    method: "team/member/started",
    params: {
      teamId: "team-1",
      member: {
        id: "member-2",
        role: "teammate",
        name: "verifier:reviewer",
        taskName: "verifier",
        agentPath: "/root/verifier",
        threadId: "thread-child-2",
        parentThreadId: "thread-lead",
        currentTurnId: "turn-child-2",
        status: "running",
      },
    },
  });
  expect(store.getState().swarmTeamsById["team-1"]?.members.map((member) => member.id)).toEqual([
    "lead",
    "member-1",
    "member-2",
  ]);
  expect(store.getState().subagentTracesByThread["thread-lead"]).toHaveLength(2);

  notify({
    method: "team/member/messageDelta",
    params: {
      teamId: "team-1",
      memberId: "member-1",
      turnId: "turn-child-1",
      delta: "Parsing grammar...",
    },
  });
  expect(
    store.getState().swarmTeamsById["team-1"]?.members.find((member) => member.id === "member-1")?.latestDeltaText,
  ).toContain("Parsing grammar...");

  notify({
    method: "team/member/statusChanged",
    params: {
      teamId: "team-1",
      memberId: "member-2",
      status: "blocked",
    },
  });
  expect(store.getState().swarmTeamsById["team-1"]?.members.find((member) => member.id === "member-2")?.status).toBe(
    "blocked",
  );

  notify({
    method: "team/member/completed",
    params: {
      teamId: "team-1",
      memberId: "member-1",
      turnId: "turn-child-1",
      status: "completed",
      finalMessage: "Parser complete.",
    },
  });
  expect(store.getState().swarmTeamsById["team-1"]?.members.find((member) => member.id === "member-1")).toMatchObject({
    status: "completed",
    finalMessage: "Parser complete.",
    currentTurnId: null,
  });

  notify({
    method: "team/cleanupCompleted",
    params: { teamId: "team-1", forced: false },
  });
  expect(store.getState().swarmTeamsById["team-1"]?.cleanedUp).toBe(true);
  expect(store.getState().swarmTeamsById["team-1"]?.members.find((member) => member.id === "member-2")?.status).toBe(
    "closed",
  );

  // Snake_case agentSwarm/* notifications.
  notify({
    method: "agentSwarm/started",
    params: {
      thread_id: "thread-lead",
      turn_id: "turn-9",
      tool_id: "tool-swarm-1",
      child_count: 3,
      timestamp: "2026-11-28T21:41:00Z",
    },
  });
  notify({
    method: "agentSwarm/progress",
    params: {
      thread_id: "thread-lead",
      turn_id: "turn-9",
      tool_id: "tool-swarm-1",
      snapshot: { total: 3, completed: 1, failed: 1, aborted: 0 },
      timestamp: "2026-11-28T21:41:10Z",
    },
  });
  expect(store.getState().swarmProgressByThread["thread-lead"]).toEqual([
    expect.objectContaining({
      toolId: "tool-swarm-1",
      threadId: "thread-lead",
      turnId: "turn-9",
      total: 3,
      completed: 1,
      failed: 1,
      aborted: 0,
      active: true,
    }),
  ]);

  notify({
    method: "agentSwarm/completed",
    params: {
      thread_id: "thread-lead",
      turn_id: "turn-9",
      tool_id: "tool-swarm-1",
      completed: 2,
      failed: 1,
      aborted: 0,
      timestamp: "2026-11-28T21:41:20Z",
    },
  });
  expect(store.getState().swarmProgressByThread["thread-lead"]?.[0]).toMatchObject({
    toolId: "tool-swarm-1",
    total: 3,
    completed: 2,
    failed: 1,
    aborted: 0,
    active: false,
  });
});

test("hydrateSwarmForThread safely skips when appServerMethods lacks team/list or team/read", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async () => ({}));
  const { store } = await loadRoderStore(request);

  // Undefined appServerMethods
  store.setState({ status: { state: "ready", binary: "roder" } });
  await store.getState().hydrateSwarmForThread("thread-lead");
  expect(request).not.toHaveBeenCalled();

  // Only team/list without team/read
  store.setState({ status: { state: "ready", binary: "roder", appServerMethods: ["team/list"] } });
  await store.getState().hydrateSwarmForThread("thread-lead");
  expect(request).not.toHaveBeenCalled();

  // Only team/read without team/list
  store.setState({ status: { state: "ready", binary: "roder", appServerMethods: ["team/read"] } });
  await store.getState().hydrateSwarmForThread("thread-lead");
  expect(request).not.toHaveBeenCalled();
});

test("hydrateSwarmForThread hydrates matched teams by leadThreadId or member threadId and reads mailbox", async () => {
  const matchedTeam = makeTeam();
  const unrelatedTeam = makeTeam({
    id: "team-other",
    leadThreadId: "thread-other",
    members: [
      {
        id: "lead",
        role: "lead",
        name: "Lead",
        threadId: "thread-other",
        status: "idle",
      },
    ],
  });
  const messages = [
    makeMailboxMessage({ id: "msg-1", kind: "NEW_TASK", text: "Build parser" }),
    makeMailboxMessage({
      id: "msg-2",
      fromMemberId: "member-1",
      toMemberId: "lead",
      kind: "FINAL_ANSWER",
      text: "Parser ready",
      timestamp: "2026-11-28T21:42:00Z",
    }),
  ];

  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    if (method === "team/list") {
      return { data: [matchedTeam, unrelatedTeam], nextCursor: null };
    }
    if (method === "team/read" && (params as { teamId?: string })?.teamId === "team-1") {
      return { team: matchedTeam, messages };
    }
    return {};
  });
  const { store } = await loadRoderStore(request);
  store.setState({
    status: {
      state: "ready",
      binary: "roder",
      appServerMethods: ["team/list", "team/read"],
    },
  });

  // Match via child member threadId as well as leadThreadId
  await store.getState().hydrateSwarmForThread("thread-child-1");

  expect(request).toHaveBeenCalledWith("team/list", {});
  expect(request).toHaveBeenCalledWith("team/read", { teamId: "team-1" });
  expect(request).not.toHaveBeenCalledWith("team/read", { teamId: "team-other" });

  expect(store.getState().swarmTeamsById["team-1"]?.id).toBe("team-1");
  expect(store.getState().swarmTeamsById["team-other"]).toBeUndefined();
  expect(store.getState().swarmTeamIdsByThread["thread-lead"]).toEqual(["team-1"]);
  expect(store.getState().swarmTeamIdsByThread["thread-child-1"]).toEqual(["team-1"]);
  expect(store.getState().swarmMailboxByTeamId["team-1"]).toHaveLength(2);
});

test("selectThread triggers non-blocking swarm hydration alongside subagent traces", async () => {
  const team = makeTeam();
  const thread: RoderThread = {
    id: "thread-lead",
    preview: "Swarm lead",
    modelProvider: "anthropic",
    model: "claude-sonnet-4-5",
    createdAt: 1000,
    updatedAt: 2000,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/workspace",
    turns: [],
  };

  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "thread/history/read") {
      return { thread, before: null, hasMore: false };
    }
    if (method === "thread/goal/get") {
      return { goal: null };
    }
    if (method === "team/list") {
      return { data: [team], nextCursor: null };
    }
    if (method === "team/read") {
      return { team, messages: [makeMailboxMessage()] };
    }
    return {};
  });

  const { store } = await loadRoderStore(request);
  store.setState({
    status: {
      state: "ready",
      binary: "roder",
      cwd: "/workspace",
      appServerMethods: ["team/list", "team/read"],
    },
    threads: [thread],
  });

  await store.getState().selectThread("thread-lead", { pushHistory: false });
  await vi.waitFor(() => {
    expect(store.getState().swarmTeamsById["team-1"]?.id).toBe("team-1");
    expect(store.getState().swarmMailboxByTeamId["team-1"]).toHaveLength(1);
  });
});

test("sendSwarmMemberMessage and interruptSwarmMember call team RPCs and refresh team/read", async () => {
  const updatedTeam = makeTeam({
    members: [
      ...makeTeam().members.slice(0, 1),
      {
        ...makeTeam().members[1],
        status: "interrupted",
        currentTurnId: null,
      },
    ],
  });
  const updatedMessages = [
    makeMailboxMessage(),
    makeMailboxMessage({
      id: "msg-steer",
      kind: "NEW_TASK",
      text: "Focus on edge cases",
      timestamp: "2026-11-28T21:45:00Z",
    }),
  ];

  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "team/member/message") {
      return { turnId: "turn-new" };
    }
    if (method === "team/member/interrupt") {
      return { interrupted: true, turnId: "turn-child-1" };
    }
    if (method === "team/read") {
      return { team: updatedTeam, messages: updatedMessages };
    }
    return {};
  });

  const { store, roderIpc } = await loadRoderStore(request);

  // Blank message is a no-op
  await store.getState().sendSwarmMemberMessage("team-1", "member-1", "   ");
  expect(request).not.toHaveBeenCalled();

  await store.getState().sendSwarmMemberMessage("team-1", "member-1", "  Focus on edge cases  ");
  expect(request).toHaveBeenNthCalledWith(1, "team/member/message", {
    teamId: "team-1",
    memberId: "member-1",
    text: "Focus on edge cases",
  });
  expect(request).toHaveBeenNthCalledWith(2, "team/read", { teamId: "team-1" });
  expect(store.getState().swarmMailboxByTeamId["team-1"]).toHaveLength(2);

  request.mockClear();
  await store.getState().interruptSwarmMember("team-1", "member-1", "turn-child-1");
  expect(request).toHaveBeenNthCalledWith(1, "team/member/interrupt", {
    teamId: "team-1",
    memberId: "member-1",
    turnId: "turn-child-1",
  });
  expect(request).toHaveBeenNthCalledWith(2, "team/read", { teamId: "team-1" });
  expect(store.getState().swarmTeamsById["team-1"]?.members.find((member) => member.id === "member-1")?.status).toBe(
    "interrupted",
  );

  // Verify remaining roderIpc wrappers forward exact RPC methods & params.
  request.mockClear();
  await roderIpc.listTeams(25);
  expect(request).toHaveBeenCalledWith("team/list", { limit: 25 });
  await roderIpc.focusTeamMember({ teamId: "team-1", memberId: "member-1" });
  expect(request).toHaveBeenCalledWith("team/member/focus", { teamId: "team-1", memberId: "member-1" });
});

test("AgentBackendsManager intercepts team/list and team/read safely for external backends", async () => {
  const clientRequest = vi.fn<ExternalBackendClient["request"]>(async () => {
    throw new Error("should not reach external backend client");
  });
  const fakeClient: ExternalBackendClient = {
    start: vi.fn<ExternalBackendClient["start"]>(async () => ({})),
    request: clientRequest,
    stop: vi.fn<ExternalBackendClient["stop"]>(async () => undefined),
    on: vi.fn<ExternalBackendClient["on"]>(),
  };
  const manager = new AgentBackendsManager({
    createClient: () => fakeClient,
    findRuntime: () => null,
  });

  await expect(manager.handleRequest("antigravity", "team/list", {})).resolves.toEqual({
    data: [],
    nextCursor: null,
  });
  await expect(manager.handleRequest("codex", "team/read", { teamId: "team-1" })).resolves.toEqual({
    team: null,
    messages: [],
  });
  expect(clientRequest).not.toHaveBeenCalled();
});
