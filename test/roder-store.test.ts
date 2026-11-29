import { expect, test, vi } from "vitest";
import type { RoderThread } from "../src/types/roder";

async function loadRoderStore(
  request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(),
  desktopOverrides: Partial<Window["roderDesktop"]> = {},
  saved = new Map<string, string>(),
) {
  vi.resetModules();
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
      ...desktopOverrides,
    },
  } as unknown as Window & typeof globalThis;

  const module = await import("../src/stores/roder-store");
  module.useRoderStore.setState({
    activeThreadId: "thread-1",
    hunkRevisionByThread: {},
  });
  return module.useRoderStore;
}

test.each(["claude-code", "pi"] as const)(
  "renders a %s prompt once when its canonical item follows the start response",
  async (backend) => {
    const request = vi.fn<(method: string) => Promise<unknown>>(async (method) =>
      method === "turn/start" ? { turnId: "native-turn" } : {},
    );
    const store = await loadRoderStore(request);
    const thread: RoderThread = {
      ...runningThread(),
      turns: [],
      model: "haiku",
      modelProvider: backend,
      agentBackend: backend,
      status: { type: "idle", activeTurnId: null, activeFlags: [] },
    };
    store.setState({ activeBackend: backend, threads: [thread], threadDetails: { [thread.id]: thread } });
    await store.getState().sendPrompt("Read sample.txt");
    store.getState().applyNotification({
      method: "item/completed",
      params: {
        threadId: thread.id,
        turnId: "native-turn",
        seq: 1,
        eventId: "user-item-event",
        timestamp: "2026-11-28T17:00:00Z",
        event: { type: "itemCompleted", item: { id: "server-user", type: "userMessage", text: "Read sample.txt" } },
      },
    });
    expect(store.getState().threadDetails[thread.id]?.turns?.[0]?.items.map((item) => item.id)).toEqual([
      "server-user",
    ]);
  },
);

test("shows progress only for the matching Claude turn and keeps its native token usage", async () => {
  const store = await loadRoderStore();
  const thread: RoderThread = {
    id: "thread-1",
    model: "haiku",
    modelProvider: "claude-code",
    agentBackend: "claude-code",
    preview: "Claude",
    cwd: "/workspace",
    createdAt: 1,
    updatedAt: 1,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
  };
  store.setState({ threads: [thread] });
  const notify = store.getState().applyNotification;
  notify({ method: "turn/started", params: { threadId: thread.id, turn: { id: "current" } } });
  notify({
    method: "turn/progress",
    params: { threadId: thread.id, turnId: "current", workingStatus: "Germinating…" },
  });
  notify({ method: "turn/progress", params: { threadId: thread.id, turnId: "old", workingStatus: "Old…" } });
  expect(store.getState().threadDetails[thread.id]?.turns?.[0]?.workingStatus).toBe("Germinating…");
  const usage = { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cached_prompt_tokens: 40 };
  notify({
    method: "turn/completed",
    params: { threadId: thread.id, turn: { id: "current", status: "completed", usage } },
  });
  expect(store.getState().threadDetails[thread.id]?.turns?.[0]).toMatchObject({ usage });
  expect(store.getState().threadDetails[thread.id]?.turns?.[0]?.workingStatus).toBeUndefined();
});

test("composer permission and reasoning survive a renderer reload for the thread and the new-chat draft", async () => {
  vi.useFakeTimers();
  try {
    const saved = new Map<string, string>();
    const thread: RoderThread = {
      id: "thread-1",
      model: "test-model",
      modelProvider: "test",
      preview: "Thread",
      cwd: "/workspace",
      createdAt: 1,
      updatedAt: 1,
      status: { type: "idle", activeTurnId: null, activeFlags: [] },
    };
    const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
      if (method === "thread/set_mode") return params;
      if (method === "thread/read") return { thread };
      return {};
    });
    const first = await loadRoderStore(request, {}, saved);
    first.getState().setSelectedReasoning("high");
    await first.getState().setSelectedPolicyMode("bypass");
    first.getState().stageNewThread("/workspace");
    first.getState().setSelectedReasoning("low");
    await first.getState().setSelectedPolicyMode("plan");
    expect(request.mock.calls.filter(([method]) => method === "thread/set_mode")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(550);

    const reloaded = await loadRoderStore(request, {}, saved);
    reloaded.getState().stageNewThread("/workspace");
    expect(reloaded.getState()).toMatchObject({ selectedReasoning: "low", selectedPolicyMode: "plan" });
    await reloaded.getState().selectThread(thread.id);
    expect(reloaded.getState()).toMatchObject({ selectedReasoning: "high", selectedPolicyMode: "bypass" });
  } finally {
    vi.useRealTimers();
  }
});

test("selecting a thread restores its saved model and permissions before the transcript loads", async () => {
  const thread: RoderThread = {
    id: "thread-2",
    model: "old-model",
    modelProvider: "old-provider",
    preview: "Thread",
    cwd: "/workspace",
    createdAt: 1,
    updatedAt: 1,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
  };
  let finish!: (result: { thread: RoderThread }) => void;
  const pending = new Promise<{ thread: RoderThread }>((resolve) => {
    finish = resolve;
  });
  const request = vi.fn<(method: string) => Promise<unknown>>(async (method) =>
    method === "thread/history/read" ? pending : {},
  );
  const store = await loadRoderStore(request);
  const selectionMode = { type: "manual" as const, provider: "my-provider", model: "my-model", reasoning: "high" };
  store.setState({
    threads: [thread],
    selectedModel: "other-model",
    threadControlsByThread: {
      [thread.id]: {
        model: "my-model",
        modelProvider: "my-provider",
        reasoning: "high",
        policyMode: "bypass",
        agentSwarmMode: true,
        selectionMode,
      },
    },
  });

  const selected = store.getState().selectThread(thread.id);
  const expected = {
    selectedModel: "my-model",
    selectedModelProvider: "my-provider",
    selectedReasoning: "high",
    selectedPolicyMode: "bypass",
    agentSwarmMode: true,
    selectedSelectionMode: selectionMode,
  };
  expect(store.getState()).toMatchObject(expected);
  finish({ thread });
  await selected;
  expect(store.getState()).toMatchObject(expected);
});

test("a model selection response updates its originating thread, not the thread now open", async () => {
  const thread: RoderThread = {
    id: "thread-2",
    model: "other-model",
    modelProvider: "other-provider",
    preview: "Other thread",
    cwd: "/workspace",
    createdAt: 1,
    updatedAt: 1,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
  };
  let finish!: (result: unknown) => void;
  const pending = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const request = vi.fn<(method: string) => Promise<unknown>>(async (method) => {
    if (method === "model/select") return pending;
    if (method === "thread/history/read") return { thread };
    return {};
  });
  const store = await loadRoderStore(request);
  const modelChange = store.getState().setSelectedModel("my-model", "my-provider");
  await store.getState().selectThread(thread.id);
  finish({
    model: "canonical-model",
    provider: "my-provider",
    reasoning: "low",
    selectionMode: { type: "manual", provider: "my-provider", model: "canonical-model", reasoning: "low" },
  });
  await modelChange;

  expect(store.getState()).toMatchObject({ activeThreadId: thread.id, selectedModel: thread.model });
  expect(store.getState().threadControlsByThread["thread-1"]).toMatchObject({
    model: "canonical-model",
    modelProvider: "my-provider",
  });
  expect(store.getState().threadControlsByThread[thread.id]).toBeUndefined();
});

test("Full access can be saved as the app default without a model or changing an explicit thread override", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    if (method === "settings/set_default_mode") return { default_mode: (params as { mode: string }).mode };
    if (method === "thread/set_mode") return params;
    return {};
  });
  const store = await loadRoderStore(request);
  await store.getState().setSelectedPolicyMode("plan");
  store.getState().setDefaultPolicyMode("bypass");
  expect(store.getState().defaultPolicyMode).not.toBe("bypass");

  await store.getState().saveDefaults();

  expect(request).toHaveBeenCalledWith("settings/set_default_mode", { mode: "bypass" });
  expect(request.mock.calls.map(([method]) => method)).not.toContain("model/select");
  expect(store.getState()).toMatchObject({ defaultPolicyMode: "bypass", selectedPolicyMode: "plan" });

  await store.getState().setSelectedPolicyMode(null);
  expect(request).toHaveBeenLastCalledWith(
    "thread/set_mode",
    expect.objectContaining({ threadId: "thread-1", mode: "bypass" }),
  );
  expect(store.getState().threadControlsByThread["thread-1"]?.policyMode).toBeUndefined();
  expect(store.getState().selectedPolicyMode).toBe("bypass");

  store.getState().stageNewThread("/workspace");
  expect(store.getState().selectedPolicyMode).toBe("bypass");
});

test("external Roder promotion refreshes cached model controls without losing the active transcript", async () => {
  const cached: RoderThread = {
    id: "thread-1",
    preview: "Project",
    model: "old-model",
    modelProvider: "old-provider",
    cwd: "/workspace",
    createdAt: 1,
    updatedAt: 1,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    turns: [{ id: "prior-turn", items: [], itemsView: "default", status: "completed" }],
  };
  const refreshed: RoderThread = {
    ...cached,
    turns: undefined,
    model: "new-model",
    modelProvider: "new-provider",
    selectionMode: { type: "manual", provider: "new-provider", model: "new-model", reasoning: "high" },
  };
  const request = vi
    .fn<(method: string, params?: unknown) => Promise<unknown>>()
    .mockResolvedValue({ thread: refreshed });
  const store = await loadRoderStore(request);
  const defaultModel = store.getState().defaultModel;
  store.setState({
    threads: [cached],
    threadDetails: { [cached.id]: cached },
    selectedModel: "old-model",
    selectedModelProvider: "old-provider",
    threadControlsByThread: {
      [cached.id]: {
        model: "old-model",
        modelProvider: "old-provider",
        reasoning: "low",
        policyMode: "plan",
        agentSwarmMode: false,
        selectionMode: { type: "manual", provider: "old-provider", model: "old-model" },
      },
    },
  });
  await store.getState().refreshThreadModel(cached.id);
  expect(request).toHaveBeenCalledWith("thread/read", { threadId: cached.id, includeTurns: false });
  expect(store.getState()).toMatchObject({
    selectedModel: "new-model",
    selectedModelProvider: "new-provider",
    selectedReasoning: "high",
    defaultModel,
  });
  expect(store.getState().threadDetails[cached.id].turns).toEqual(cached.turns);
  expect(store.getState().threadControlsByThread[cached.id]).toMatchObject({
    model: "new-model",
    modelProvider: "new-provider",
    reasoning: "high",
    policyMode: "plan",
  });
  store.setState({ activeThreadId: "other", selectedModel: "other-model" });
  await store.getState().refreshThreadModel(cached.id);
  expect(store.getState().selectedModel).toBe("other-model");
});

test("newProject creates a configured multi-root workspace and starts in the default root", async () => {
  const workspace = {
    id: "ws_multi",
    name: "Monorepo",
    roots: [
      { id: "root_app", path: "/workspace/app", name: "app" },
      { id: "root_api", path: "/workspace/api", name: "api" },
    ],
    defaultRootId: "root_api",
    updatedAt: 1770000200,
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "workspace/create":
        return { workspace };
      case "thread/start":
        return {
          thread: {
            id: "thread-api",
            preview: "Untitled thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            createdAt: 1770000200,
            updatedAt: 1770000200,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: workspace.id,
            rootId: workspace.defaultRootId,
            cwd: "/workspace/api",
            turns: [],
          },
          model: "gpt-5.5",
          reasoning: "medium",
        };
      default:
        return {};
    }
  });
  const openWorkspaceFolder = vi.fn<Window["roderDesktop"]["openWorkspaceFolder"]>(async () => {
    throw new Error("legacy folder picker should not open for configured projects");
  });
  const useRoderStore = await loadRoderStore(request, { openWorkspaceFolder });

  useRoderStore.setState({
    activeThreadId: "",
    status: { state: "ready", binary: "test", cwd: "/workspace" },
    selectedWorkspaceCwd: "/workspace",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    defaultModel: "gpt-5.5",
    selectedModel: "gpt-5.5",
    threadDetails: {},
    threads: [],
    workspaces: [],
  });

  await useRoderStore.getState().newProject({
    name: "Monorepo",
    roots: [{ path: "/workspace/app" }, { path: "/workspace/api" }],
    defaultRootPath: "/workspace/api",
  });

  expect(openWorkspaceFolder).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledWith("workspace/create", {
    name: "Monorepo",
    roots: [{ path: "/workspace/app" }, { path: "/workspace/api" }],
    defaultRootPath: "/workspace/api",
  });
  expect(request).toHaveBeenCalledWith(
    "thread/start",
    expect.objectContaining({
      workspaceId: "ws_multi",
      rootId: "root_api",
      cwd: "/workspace/api",
    }),
  );
  expect(useRoderStore.getState().selectedWorkspaceCwd).toBe("/workspace/api");
  expect(useRoderStore.getState().workspaces[0]?.roots).toHaveLength(2);
});

test("changing selected policy mode applies it to the running thread immediately", async () => {
  const calls: Array<{ method: string; params: unknown }> = [];
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    calls.push({ method, params });
    if (method === "thread/set_mode") {
      return { mode: (params as { mode: string }).mode };
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({ selectedPolicyMode: "default", activeThreadId: "thread-1" });

  await useRoderStore.getState().setSelectedPolicyMode("accept_all");

  expect(useRoderStore.getState().selectedPolicyMode).toBe("accept_all");
  expect(useRoderStore.getState().threadControlsByThread["thread-1"]?.policyMode).toBe("accept_all");
  expect(JSON.parse(JSON.stringify(calls))).toEqual([
    {
      method: "thread/set_mode",
      params: {
        threadId: "thread-1",
        mode: "accept_all",
        reason: "desktop permission selector",
      },
    },
  ]);
});

test("reselecting Full access reapplies it to the engine for a waiting thread", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async () => ({ mode: "bypass" }));
  const store = await loadRoderStore(request);
  store.setState({
    activeThreadId: "thread-1",
    selectedPolicyMode: "bypass",
    threadControlsByThread: { "thread-1": { policyMode: "bypass" } },
    busy: true,
  });

  await store.getState().setSelectedPolicyMode("bypass");

  expect(request).toHaveBeenCalledWith("thread/set_mode", {
    threadId: "thread-1",
    mode: "bypass",
    reason: "desktop permission selector",
  });
});

test("a late permission response cannot replace the settings of a newly selected thread", async () => {
  let finish!: (result: { mode: string }) => void;
  const pending = new Promise<{ mode: string }>((resolve) => {
    finish = resolve;
  });
  const thread: RoderThread = {
    id: "thread-2",
    model: "test-model",
    modelProvider: "test",
    preview: "Thread",
    cwd: "/workspace",
    createdAt: 1,
    updatedAt: 1,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
  };
  const store = await loadRoderStore(
    vi.fn(async (method) => {
      if (method === "thread/set_mode") return pending;
      if (method === "thread/read") return { thread };
      return {};
    }),
  );
  const change = store.getState().setSelectedPolicyMode("bypass");
  await store.getState().selectThread(thread.id);
  finish({ mode: "bypass" });
  await change;
  expect(store.getState().selectedPolicyMode).toBe(store.getState().defaultPolicyMode);
  expect(store.getState().threadControlsByThread[thread.id]).toBeUndefined();
  expect(store.getState().threadControlsByThread["thread-1"]?.policyMode).toBe("bypass");
});

test("bootstrap requests a bounded recent transcript without waiting for it", async () => {
  const threadReadParams: unknown[] = [];
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    switch (method) {
      case "thread/list":
        return {
          data: [
            {
              id: "thread-active",
              preview: "Active thread",
              modelProvider: "openai",
              model: "gpt-5.5",
              createdAt: 1770000200,
              updatedAt: 1770000200,
              status: { type: "idle", activeTurnId: null, activeFlags: [] },
              workspaceId: null,
              rootId: null,
              cwd: "/workspace",
            },
          ],
          nextCursor: null,
          backwardsCursor: null,
        };
      case "model/list":
        return {
          models: [
            {
              id: "gpt-5.5",
              name: "GPT-5.5",
              modelProvider: "openai",
              isDefault: true,
              defaultReasoningEffort: "medium",
              reasoningEfforts: ["low", "medium", "high", "xhigh"],
            },
          ],
        };
      case "settings/get":
        return {
          default_provider: "openai",
          default_model: "gpt-5.5",
          default_reasoning: "medium",
          default_mode: "accept_all",
        };
      case "workspace/list":
        return { workspaces: [] };
      case "thread/history/read":
        threadReadParams.push(params);
        return {
          thread: {
            id: "thread-active",
            preview: "Active thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            createdAt: 1770000200,
            updatedAt: 1770000200,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: null,
            rootId: null,
            cwd: "/workspace",
          },
        };
      case "thread/goal/get":
        return { goal: null };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);
  useRoderStore.setState({ activeThreadId: "", threads: [], threadDetails: {} });

  await expect(useRoderStore.getState().bootstrap()).resolves.toBeUndefined();

  expect(useRoderStore.getState().hydrated).toBe(true);
  expect(useRoderStore.getState().busy).toBe(false);
  expect(useRoderStore.getState().activeThreadId).toBe("thread-active");
  await vi.waitFor(() => expect(threadReadParams.length).toBe(1));
  expect(threadReadParams[0]).toEqual({ threadId: "thread-active", limit: 160 });
});

test("bootstrap stores display names for provider models", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "thread/list":
        return { data: [], nextCursor: null, backwardsCursor: null };
      case "model/list":
        return { models: [] };
      case "providers/list":
        return {
          active_provider: "claude-code",
          active_model: "claude-code/sonnet",
          active_reasoning: "medium",
          routingOptions: [],
          selectionMode: null,
          providers: [
            {
              id: "claude-code",
              name: "Claude Code",
              authType: "none",
              authenticated: true,
              models: [{ id: "claude-code/sonnet", name: "Claude Code Sonnet 4.7" }],
            },
          ],
        };
      case "settings/get":
        return {
          default_provider: "claude-code",
          default_model: "claude-code/sonnet",
          default_reasoning: "medium",
          default_mode: "accept_all",
        };
      case "workspace/list":
        return { workspaces: [] };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);
  useRoderStore.setState({ activeThreadId: "", threads: [], threadDetails: {} });

  await useRoderStore.getState().bootstrap();

  expect(useRoderStore.getState().models[0]).toMatchObject({
    id: "claude-code/sonnet",
    name: "Claude Code Sonnet 4.7",
    displayName: "Sonnet 4.7",
    modelProvider: "claude-code",
  });
});

test("new threads use the current cwd instead of an unmatched stale workspace", async () => {
  const currentCwd = "/Users/example/gode-desktop";
  const staleCwd = "/private/var/folders/example/roder-thread-cwd-123/process-workspace";
  const staleWorkspace = {
    id: "ws_stale",
    name: "process-workspace",
    roots: [{ id: "root_stale", path: staleCwd, name: "process-workspace" }],
    defaultRootId: "root_stale",
    updatedAt: 1770000100,
  };
  const currentWorkspace = {
    id: "ws_current",
    name: "gode-desktop",
    roots: [{ id: "root_current", path: currentCwd, name: "gode-desktop" }],
    defaultRootId: "root_current",
    updatedAt: 1770000200,
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "thread/list":
        return { data: [] };
      case "model/list":
        return {
          models: [
            {
              id: "gpt-5.5",
              name: "GPT-5.5",
              modelProvider: "openai",
              isDefault: true,
              defaultReasoningEffort: "medium",
              reasoningEfforts: ["low", "medium", "high", "xhigh"],
            },
          ],
        };
      case "settings/get":
        return {
          default_provider: "openai",
          default_model: "gpt-5.5",
          default_reasoning: "medium",
          default_mode: "accept_all",
        };
      case "workspace/list":
        return { workspaces: [staleWorkspace] };
      case "workspace/create":
        return { workspace: currentWorkspace };
      case "thread/start":
        return {
          thread: {
            id: "thread-current",
            preview: "Untitled thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            createdAt: 1770000200,
            updatedAt: 1770000200,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: currentWorkspace.id,
            rootId: currentWorkspace.defaultRootId,
            cwd: currentCwd,
            turns: [],
          },
          model: "gpt-5.5",
          reasoning: "medium",
        };
      default:
        return {};
    }
  });
  const status = vi.fn<Window["roderDesktop"]["status"]>(async () => ({
    state: "ready",
    binary: "test",
    cwd: currentCwd,
  }));
  const useRoderStore = await loadRoderStore(request, { start: status, status });

  useRoderStore.setState({
    activeThreadId: "",
    selectedWorkspaceId: "",
    selectedRootId: "",
    selectedWorkspaceCwd: "",
    threads: [],
    threadDetails: {},
    workspaces: [],
    workspaceRecents: [],
  });

  await useRoderStore.getState().bootstrap();

  expect(useRoderStore.getState().selectedWorkspaceCwd).toBe(currentCwd);
  expect(useRoderStore.getState().selectedWorkspaceId).toBe("");

  await useRoderStore.getState().newThread();

  expect(request).toHaveBeenCalledWith("workspace/create", {
    roots: [{ path: currentCwd }],
    defaultRootPath: currentCwd,
  });
  expect(request).toHaveBeenCalledWith(
    "thread/start",
    expect.objectContaining({
      workspaceId: currentWorkspace.id,
      rootId: currentWorkspace.defaultRootId,
    }),
  );
});

test("staging a new thread keeps the clicked project when a previous thread read finishes late", async () => {
  let resolveThreadRead: ((value: unknown) => void) | undefined;
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>((method) => {
    switch (method) {
      case "thread/history/read":
      case "thread/read":
        return new Promise((resolve) => {
          resolveThreadRead = resolve;
        });
      case "thread/goal/get":
        return Promise.resolve({ goal: null });
      default:
        return Promise.resolve({});
    }
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({
    activeThreadId: "previous-thread",
    selectedWorkspaceCwd: "/work/previous-project",
    selectedWorkspaceId: "ws-previous",
    selectedRootId: "root-previous",
    threads: [],
    threadDetails: {},
  });

  const selectingPrevious = useRoderStore.getState().selectThread("previous-thread", { pushHistory: false });
  useRoderStore.getState().setSelectedWorkspaceCwd("/work/clicked-project");
  await useRoderStore.getState().selectThread("", { pushHistory: false });

  resolveThreadRead?.({
    thread: {
      id: "previous-thread",
      preview: "Previous thread",
      modelProvider: "openai",
      model: "gpt-5.5",
      createdAt: 1770000100,
      updatedAt: 1770000100,
      status: { type: "idle", activeTurnId: null, activeFlags: [] },
      workspaceId: "ws-previous",
      rootId: "root-previous",
      cwd: "/work/previous-project",
      turns: [],
    },
  });
  await selectingPrevious;

  expect(useRoderStore.getState().activeThreadId).toBe("");
  expect(useRoderStore.getState().selectedWorkspaceCwd).toBe("/work/clicked-project");
  expect(useRoderStore.getState().selectedWorkspaceId).toBe("");
  expect(useRoderStore.getState().selectedRootId).toBe("");
});

test("new agent in clicked project starts in that project on the first send", async () => {
  const godeDesktopWorkspace = {
    id: "ws-desktop",
    name: "gode-desktop",
    roots: [{ id: "root-desktop", path: "/Users/pz/w/gode-desktop", name: "gode-desktop" }],
    defaultRootId: "root-desktop",
    updatedAt: 1770000100,
  };
  const godeWorkspace = {
    id: "ws-gode",
    name: "gode",
    roots: [{ id: "root-gode", path: "/Users/pz/w/gode", name: "gode" }],
    defaultRootId: "root-gode",
    updatedAt: 1770000200,
  };
  const threadStartParams: unknown[] = [];
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    if (method === "thread/start") {
      threadStartParams.push(params);
      return {
        thread: {
          id: "thread-gode",
          preview: "Untitled thread",
          modelProvider: "openai",
          model: "gpt-5.5",
          createdAt: 1770000300,
          updatedAt: 1770000300,
          status: { type: "idle", activeTurnId: null, activeFlags: [] },
          workspaceId: "ws-gode",
          rootId: "root-gode",
          cwd: "/Users/pz/w/gode",
          turns: [],
        },
        model: "gpt-5.5",
        reasoning: "medium",
      };
    }
    if (method === "turn/start") {
      return { turnId: "turn-gode" };
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({
    activeThreadId: "thread-desktop",
    status: { state: "ready", binary: "test", cwd: "/Users/pz/w/gode-desktop" },
    selectedWorkspaceCwd: "/Users/pz/w/gode-desktop",
    selectedWorkspaceId: "ws-desktop",
    selectedRootId: "root-desktop",
    workspaces: [godeDesktopWorkspace, godeWorkspace],
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    defaultModel: "gpt-5.5",
    defaultModelProvider: "openai",
    selectedModel: "gpt-5.5",
    selectedModelProvider: "openai",
    threads: [
      {
        id: "thread-desktop",
        preview: "Desktop thread",
        modelProvider: "openai",
        model: "gpt-5.5",
        createdAt: 1770000100,
        updatedAt: 1770000200,
        status: { type: "idle", activeTurnId: null, activeFlags: [] },
        workspaceId: "ws-desktop",
        rootId: "root-desktop",
        cwd: "/Users/pz/w/gode-desktop",
        turns: [],
      },
    ],
    threadDetails: {},
  });

  useRoderStore.getState().stageNewThread("/Users/pz/w/gode");
  await useRoderStore.getState().selectThread("", { pushHistory: false });
  await useRoderStore.getState().sendPrompt("start in gode");

  expect(useRoderStore.getState().selectedWorkspaceCwd).toBe("/Users/pz/w/gode");
  expect(useRoderStore.getState().selectedWorkspaceId).toBe("ws-gode");
  expect(useRoderStore.getState().selectedRootId).toBe("root-gode");
  expect(threadStartParams).toEqual([
    expect.objectContaining({
      workspaceId: "ws-gode",
      rootId: "root-gode",
      cwd: "/Users/pz/w/gode",
    }),
  ]);
  expect(request).toHaveBeenCalledWith("turn/start", expect.objectContaining({ threadId: "thread-gode" }));
});

test("switching projects after another thread in the same project updates workspace selection immediately", async () => {
  let resolveProjectBRead: ((value: unknown) => void) | undefined;
  const projectAThread1 = storeThread("thread-a-1", "ws-a", "root-a", "/work/project-a");
  const projectAThread2 = storeThread("thread-a-2", "ws-a", "root-a", "/work/project-a");
  const projectBThread1 = storeThread("thread-b-1", "ws-b", "root-b", "/work/project-b");
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>((method, params) => {
    const threadId = (params as { threadId?: string } | undefined)?.threadId;
    if (method === "thread/history/read" && threadId === "thread-a-2") {
      return Promise.resolve({ thread: projectAThread2 });
    }
    if (method === "thread/history/read" && threadId === "thread-b-1") {
      return new Promise((resolve) => {
        resolveProjectBRead = resolve;
      });
    }
    if (method === "thread/goal/get") {
      return Promise.resolve({ goal: null });
    }
    return Promise.resolve({});
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({
    activeThreadId: projectAThread1.id,
    selectedWorkspaceCwd: projectAThread1.cwd,
    selectedWorkspaceId: projectAThread1.workspaceId ?? "",
    selectedRootId: projectAThread1.rootId ?? "",
    threads: [projectAThread1, projectAThread2, projectBThread1],
    threadDetails: { [projectAThread1.id]: projectAThread1 },
    workspaces: [
      {
        id: "ws-a",
        name: "project-a",
        roots: [{ id: "root-a", path: "/work/project-a", name: "project-a" }],
        defaultRootId: "root-a",
        updatedAt: 1770000100,
      },
      {
        id: "ws-b",
        name: "project-b",
        roots: [{ id: "root-b", path: "/work/project-b", name: "project-b" }],
        defaultRootId: "root-b",
        updatedAt: 1770000200,
      },
    ],
  });

  await useRoderStore.getState().selectThread(projectAThread2.id, { pushHistory: false });
  const selectingProjectB = useRoderStore.getState().selectThread(projectBThread1.id, { pushHistory: false });

  expect(useRoderStore.getState().activeThreadId).toBe(projectBThread1.id);
  expect(useRoderStore.getState().selectedWorkspaceCwd).toBe(projectBThread1.cwd);
  expect(useRoderStore.getState().selectedWorkspaceId).toBe("ws-b");
  expect(useRoderStore.getState().selectedRootId).toBe("root-b");

  resolveProjectBRead?.({ thread: projectBThread1 });
  await selectingProjectB;
});

test("bootstrap still loads core app data when workspace listing is unavailable", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "thread/list":
        return {
          data: [
            {
              id: "thread-1",
              preview: "Existing thread",
              modelProvider: "openai",
              model: "gpt-6.1-sol",
              createdAt: 1770000000,
              updatedAt: 1770000100,
              status: { type: "idle", activeTurnId: null, activeFlags: [] },
              cwd: "/workspace",
              turns: [],
            },
          ],
        };
      case "model/list":
        return {
          models: [
            {
              id: "gpt-6.1-sol",
              name: "GPT-6.1 Sol",
              modelProvider: "openai",
              isDefault: true,
              defaultReasoningEffort: "medium",
              reasoningEfforts: ["low", "medium", "high", "xhigh"],
            },
          ],
        };
      case "settings/get":
        return {
          default_provider: "openai",
          default_model: "gpt-6.1-sol",
          default_reasoning: "medium",
          default_mode: "accept_all",
        };
      case "workspace/list":
        throw new Error("method not found: workspace/list");
      case "thread/history/read":
      case "thread/read":
        return {
          thread: {
            id: "thread-1",
            preview: "Existing thread",
            modelProvider: "openai",
            model: "gpt-6.1-sol",
            createdAt: 1770000000,
            updatedAt: 1770000100,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            cwd: "/workspace",
            turns: [],
          },
        };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);

  await useRoderStore.getState().bootstrap();

  expect(useRoderStore.getState().status.state).toBe("ready");
  expect(useRoderStore.getState().error).toBeNull();
  expect(useRoderStore.getState().threads).toHaveLength(1);
  expect(useRoderStore.getState().models).toHaveLength(1);
  expect(useRoderStore.getState().workspaces).toEqual([]);
});

test("stale root ids do not silently select the first root in a workspace", async () => {
  const currentCwd = "/workspace/current";
  const createdWorkspace = {
    id: "ws_current",
    name: "current",
    roots: [{ id: "root_current", path: currentCwd, name: "current" }],
    defaultRootId: "root_current",
    updatedAt: 1770000200,
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "workspace/create":
        return { workspace: createdWorkspace };
      case "thread/start":
        return {
          thread: {
            id: "thread-current",
            preview: "Untitled thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            createdAt: 1770000200,
            updatedAt: 1770000200,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: createdWorkspace.id,
            rootId: createdWorkspace.defaultRootId,
            cwd: currentCwd,
            turns: [],
          },
          model: "gpt-5.5",
          reasoning: "medium",
        };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({
    activeThreadId: "",
    status: { state: "ready", binary: "test", cwd: currentCwd },
    selectedWorkspaceId: "ws_multi",
    selectedRootId: "root_removed",
    selectedWorkspaceCwd: "",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    defaultModel: "gpt-5.5",
    selectedModel: "gpt-5.5",
    workspaces: [
      {
        id: "ws_multi",
        name: "Multi-root",
        roots: [
          { id: "root_a", path: "/workspace/a", name: "a" },
          { id: "root_b", path: "/workspace/b", name: "b" },
        ],
        defaultRootId: "root_a",
        updatedAt: 1770000100,
      },
    ],
  });

  await useRoderStore.getState().newThread();

  expect(request).toHaveBeenCalledWith("workspace/create", {
    roots: [{ path: currentCwd }],
    defaultRootPath: currentCwd,
  });
  expect(request).toHaveBeenCalledWith(
    "thread/start",
    expect.objectContaining({
      workspaceId: createdWorkspace.id,
      rootId: createdWorkspace.defaultRootId,
    }),
  );
  expect(request).not.toHaveBeenCalledWith(
    "thread/start",
    expect.objectContaining({
      workspaceId: "ws_multi",
      rootId: "root_a",
    }),
  );
});

test("new blank threads preserve an explicitly selected project folder", async () => {
  const targetCwd = "/workspace/project-b";
  const targetWorkspace = {
    id: "ws_target",
    name: "project-b",
    roots: [{ id: "root_target", path: targetCwd, name: "project-b" }],
    defaultRootId: "root_target",
    updatedAt: 1770000200,
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "workspace/create":
        return { workspace: targetWorkspace };
      case "thread/start":
        return {
          thread: {
            id: "thread-target",
            preview: "Untitled thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            createdAt: 1770000200,
            updatedAt: 1770000200,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: targetWorkspace.id,
            rootId: targetWorkspace.defaultRootId,
            cwd: targetCwd,
            turns: [],
          },
          model: "gpt-5.5",
          reasoning: "medium",
        };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({
    activeThreadId: "thread-a",
    status: { state: "ready", binary: "test", cwd: "/workspace" },
    selectedWorkspaceCwd: "/workspace/project-a",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    defaultModel: "gpt-5.5",
    selectedModel: "gpt-5.5",
    threadDetails: {
      "thread-a": {
        id: "thread-a",
        preview: "Project A",
        modelProvider: "openai",
        model: "gpt-5.5",
        createdAt: 1770000100,
        updatedAt: 1770000100,
        status: { type: "idle", activeTurnId: null, activeFlags: [] },
        cwd: "/workspace/project-a",
        turns: [],
      },
    },
    workspaces: [],
  });

  useRoderStore.getState().setSelectedWorkspaceCwd(targetCwd);
  await useRoderStore.getState().selectThread("", { pushHistory: false });
  await useRoderStore.getState().newThread();

  expect(request).toHaveBeenCalledWith("workspace/create", {
    roots: [{ path: targetCwd }],
    defaultRootPath: targetCwd,
  });
  expect(request).toHaveBeenCalledWith(
    "thread/start",
    expect.objectContaining({
      workspaceId: targetWorkspace.id,
      rootId: targetWorkspace.defaultRootId,
    }),
  );
});

test("new threads preserve the Auto default selection in thread/start", async () => {
  const workspace = {
    id: "ws-1",
    name: "workspace",
    roots: [{ id: "root-1", path: "/workspace", name: "workspace" }],
    defaultRootId: "root-1",
    updatedAt: 1770000200,
  };
  const selectionMode = {
    type: "auto" as const,
    optionId: "local:coding",
    routerId: "local",
    label: "Auto: Coding",
    baseline: { provider: "openai", model: "gpt-5.5" },
  };
  const wireSelectionMode = {
    type: "auto",
    option_id: "local:coding",
    router_id: "local",
    label: "Auto: Coding",
    baseline: { provider: "openai", model: "gpt-5.5" },
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "workspace/create":
        return { workspace };
      case "thread/start":
        return {
          thread: {
            id: "thread-auto",
            preview: "Untitled thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            selectionMode: wireSelectionMode,
            createdAt: 1770000200,
            updatedAt: 1770000200,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: workspace.id,
            rootId: workspace.defaultRootId,
            cwd: "/workspace",
            turns: [],
          },
          model: "gpt-5.5",
          modelProvider: "openai",
          reasoning: "medium",
          selectionMode: wireSelectionMode,
        };
      case "turn/start":
        return { turnId: "turn-auto" };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);
  useRoderStore.setState({
    activeThreadId: "",
    status: { state: "ready", binary: "test", cwd: "/workspace" },
    selectedWorkspaceCwd: "/workspace",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    defaultModel: "gpt-5.5",
    defaultModelProvider: "openai",
    defaultSelectionMode: selectionMode,
    defaultReasoning: "medium",
    workspaces: [],
  });

  await useRoderStore.getState().newThread();

  expect(request).toHaveBeenCalledWith(
    "thread/start",
    expect.objectContaining({
      selection: { type: "auto", option_id: "local:coding" },
    }),
  );
  expect(useRoderStore.getState().selectedSelectionMode).toEqual(selectionMode);
});

test("new threads do not send malformed Auto defaults without an option id", async () => {
  const workspace = {
    id: "ws-1",
    name: "workspace",
    roots: [{ id: "root-1", path: "/workspace", name: "workspace" }],
    defaultRootId: "root-1",
    updatedAt: 1770000200,
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "workspace/create":
        return { workspace };
      case "thread/start":
        return {
          thread: {
            id: "thread-manual",
            preview: "Untitled thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            createdAt: 1770000200,
            updatedAt: 1770000200,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: workspace.id,
            rootId: workspace.defaultRootId,
            cwd: "/workspace",
            turns: [],
          },
          model: "gpt-5.5",
          modelProvider: "openai",
          reasoning: "medium",
        };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);
  useRoderStore.setState({
    activeThreadId: "",
    status: { state: "ready", binary: "test", cwd: "/workspace" },
    selectedWorkspaceCwd: "/workspace",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    defaultModel: "gpt-5.5",
    defaultModelProvider: "openai",
    defaultSelectionMode: {
      type: "auto",
      routerId: "local",
      label: "Auto: Coding",
      baseline: { provider: "openai", model: "gpt-5.5" },
    } as never,
    defaultReasoning: "medium",
    workspaces: [],
  });

  await useRoderStore.getState().newThread();

  expect(request).toHaveBeenCalledWith(
    "thread/start",
    expect.objectContaining({
      selection: { type: "manual", provider: "openai", model: "gpt-5.5", reasoning: "medium" },
    }),
  );
  expect(useRoderStore.getState().selectedSelectionMode).toEqual({
    type: "manual",
    provider: "openai",
    model: "gpt-5.5",
    reasoning: "medium",
  });
});

test("saveDefaults saves Auto routing through model/select", async () => {
  const calls: Array<{ method: string; params: unknown }> = [];
  const selectionMode = {
    type: "auto" as const,
    optionId: "local:coding",
    routerId: "local",
    label: "Auto: Coding",
    baseline: { provider: "openai", model: "gpt-5.5" },
  };
  const wireSelectionMode = {
    type: "auto",
    option_id: "local:coding",
    router_id: "local",
    label: "Auto: Coding",
    baseline: { provider: "openai", model: "gpt-5.5" },
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    calls.push({ method, params });
    if (method === "model/select") {
      return {
        selectionMode: wireSelectionMode,
        provider: "openai",
        model: "gpt-5.5",
        reasoning: "medium",
      };
    }
    if (method === "settings/set_default_mode") {
      return { default_mode: "accept_all" };
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);
  useRoderStore.setState({
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    defaultModel: "gpt-5.5",
    defaultModelProvider: "openai",
    defaultSelectionMode: selectionMode,
    defaultReasoning: "medium",
    defaultPolicyMode: "accept_all",
  });

  await useRoderStore.getState().saveDefaults();

  expect(calls).toEqual([
    {
      method: "model/select",
      params: {
        selection: { type: "auto", option_id: "local:coding" },
      },
    },
    {
      method: "settings/set_default_mode",
      params: { mode: "accept_all" },
    },
  ]);
});

test("setSelectedAutoModel applies the canonical app-server selection response", async () => {
  const calls: Array<{ method: string; params: unknown }> = [];
  const selectionMode = {
    type: "auto" as const,
    optionId: "local:coding",
    routerId: "local",
    label: "Auto: Coding",
    baseline: { provider: "openai", model: "gpt-5.5" },
  };
  const wireSelectionMode = {
    type: "auto",
    option_id: "local:coding",
    router_id: "local",
    label: "Auto: Coding",
    baseline: { provider: "openai", model: "gpt-5.5" },
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    calls.push({ method, params });
    if (method === "model/select") {
      return {
        selectionMode: wireSelectionMode,
        provider: "openai",
        model: "gpt-5.5",
        reasoning: "low",
      };
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({
    activeThreadId: "thread-1",
    selectedReasoning: "low",
    routingOptions: [
      {
        id: "local:coding",
        label: "Auto: Coding",
        routerId: "local",
        baseline: { provider: "openai", model: "gpt-5.5" },
      },
    ],
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
  });

  await useRoderStore.getState().setSelectedAutoModel("local:coding");

  expect(calls).toContainEqual({
    method: "model/select",
    params: {
      threadId: "thread-1",
      selection: { type: "auto", option_id: "local:coding" },
    },
  });
  expect(useRoderStore.getState().selectedSelectionMode).toEqual(selectionMode);
});

test("sendPrompt starts a blank thread with the selected Auto routing option", async () => {
  const workspace = {
    id: "ws-1",
    name: "workspace",
    roots: [{ id: "root-1", path: "/workspace", name: "workspace" }],
    defaultRootId: "root-1",
    updatedAt: 1770000200,
  };
  const selectedSelectionMode = {
    type: "auto" as const,
    optionId: "local:coding",
    routerId: "local",
    label: "Auto: Coding",
    baseline: { provider: "openai", model: "gpt-5.5" },
  };
  const wireSelectionMode = {
    type: "auto",
    option_id: "local:coding",
    router_id: "local",
    label: "Auto: Coding",
    baseline: { provider: "openai", model: "gpt-5.5" },
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "workspace/create":
        return { workspace };
      case "thread/start":
        return {
          thread: {
            id: "thread-auto",
            preview: "Untitled thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            selectionMode: wireSelectionMode,
            createdAt: 1770000200,
            updatedAt: 1770000200,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: workspace.id,
            rootId: workspace.defaultRootId,
            cwd: "/workspace",
            turns: [],
          },
          model: "gpt-5.5",
          modelProvider: "openai",
          reasoning: "low",
          selectionMode: wireSelectionMode,
        };
      case "turn/start":
        return { turnId: "turn-auto" };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({
    activeThreadId: "",
    status: { state: "ready", binary: "test", cwd: "/workspace" },
    selectedWorkspaceCwd: "/workspace",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    selectedModel: "gpt-5.5",
    selectedModelProvider: "openai",
    selectedSelectionMode,
    selectedReasoning: "low",
    defaultModel: "gpt-5.4-mini",
    defaultModelProvider: "openai",
    defaultSelectionMode: {
      type: "manual",
      provider: "openai",
      model: "gpt-5.4-mini",
      reasoning: "medium",
    },
    defaultReasoning: "medium",
    workspaces: [],
  });

  await useRoderStore.getState().sendPrompt("route this automatically");

  expect(request).toHaveBeenCalledWith(
    "thread/start",
    expect.objectContaining({
      model: "gpt-5.5",
      reasoning: "low",
      selection: { type: "auto", option_id: "local:coding" },
      initialPrompt: "route this automatically",
    }),
  );
});

test("hunk recorded notifications bump the hunk revision for the changed thread", async () => {
  const useRoderStore = await loadRoderStore();

  useRoderStore.getState().applyNotification({
    method: "hunk/recorded",
    params: {
      hunk: {
        threadId: "thread-1",
      },
    },
  });
  useRoderStore.getState().applyNotification({
    method: "hunk/recorded",
    params: {
      hunk: {
        threadId: "thread-1",
      },
    },
  });

  expect(useRoderStore.getState().hunkRevisionByThread).toEqual({
    "thread-1": 2,
  });
});

test("subagent trace notifications update the per-thread store slice", async () => {
  const useRoderStore = await loadRoderStore();
  useRoderStore.setState({
    activeThreadId: "thread-1",
    threadDetails: {
      "thread-1": {
        id: "thread-1",
        preview: "Trace thread",
        modelProvider: "openai",
        model: "gpt-5.5",
        createdAt: 1770000000,
        updatedAt: 1770000100,
        status: { type: "running", activeTurnId: "turn-1", activeFlags: [] },
        cwd: "/workspace",
        turns: [
          {
            id: "turn-1",
            items: [
              {
                id: "item-1",
                type: "userMessage",
                text: "delegate",
              },
            ],
            itemsView: "default",
            status: "inProgress",
            error: null,
          },
        ],
      },
    },
    subagentTracesByThread: {},
    subagentLifecycleByThread: {},
  });

  useRoderStore.getState().applyNotification({
    method: "turn/subagentTraceCreated",
    params: {
      summary: {
        traceId: "trace-1",
        parent: { threadId: "thread-1", turnId: "turn-1" },
        childThreadId: "child",
        childTurnId: "child-turn",
        title: "Native runner review",
        role: "explore",
        status: "running",
        elapsedMs: 0,
        latestActivity: "starting",
      },
      timestamp: "2026-07-21T12:00:00.000Z",
    },
  });
  useRoderStore.getState().applyNotification({
    method: "turn/subagentTraceCompleted",
    params: {
      summary: {
        traceId: "trace-1",
        parent: { threadId: "thread-1", turnId: "turn-1" },
        childThreadId: "child",
        childTurnId: "child-turn",
        title: "Native runner review",
        role: "explore",
        status: "completed",
        elapsedMs: 1200,
        latestActivity: "finished review",
      },
      timestamp: "2026-07-21T12:01:00.000Z",
    },
  });

  const traces = useRoderStore.getState().subagentTracesByThread["thread-1"];
  const lifecycle = useRoderStore.getState().subagentLifecycleByThread["thread-1"];
  expect(traces).toHaveLength(1);
  expect(traces[0]).toMatchObject({ title: "Native runner review", status: "completed" });
  expect(lifecycle.map((event) => event.verb)).toEqual(["started working", "finished"]);
});

test("team member notifications populate subagent traces on the active thread", async () => {
  const useRoderStore = await loadRoderStore();
  const teamId = "824ae94d-aaaa-bbbb-cccc-ddddeeeeffff";

  useRoderStore.setState({ activeThreadId: "thread-1" });

  useRoderStore.getState().applyNotification({
    method: "team/member/messageDelta",
    params: {
      teamId,
      memberId: "lead",
      turnId: "turn-1",
      delta: ".",
    },
  });
  useRoderStore.getState().applyNotification({
    method: "team/member/messageDelta",
    params: {
      teamId,
      memberId: "member-3",
      turnId: "turn-1",
      delta: "Scanning demo repo",
    },
  });
  useRoderStore.getState().applyNotification({
    method: "team/member/completed",
    params: {
      teamId,
      memberId: "member-3",
      turnId: "turn-1",
      status: "completed",
      finalMessage: "Demo repo used to validate subagent behavior.",
    },
  });

  const traces = useRoderStore.getState().subagentTracesByThread["thread-1"];
  expect(traces).toHaveLength(1);
  expect(traces[0]).toMatchObject({
    traceId: `team:${teamId}:member-3`,
    title: "Member 3",
    status: "completed",
    latestActivity: "Demo repo used to validate subagent behavior.",
  });
});

test("thread goal reads ignore goals from another thread", async () => {
  const useRoderStore = await loadRoderStore(async (method, params) => {
    const requestParams = params as { threadId?: string };
    if (method === "thread/history/read") {
      return {
        thread: {
          id: requestParams.threadId,
          preview: "Other thread",
          modelProvider: "openai",
          model: "gpt-5.5",
          createdAt: 1770000000,
          updatedAt: 1770000100,
          status: { type: "idle", activeTurnId: null, activeFlags: [] },
          cwd: "/workspace",
          turns: [],
        },
      };
    }
    if (method === "thread/goal/get") {
      return {
        goal: {
          threadId: "thread-with-goal",
          objective: "Research the codebase",
          status: "active",
          tokensUsed: 0,
          timeUsedSeconds: 0,
          createdAt: "2026-05-30T12:00:00Z",
          updatedAt: "2026-05-30T12:00:00Z",
        },
      };
    }
    return {};
  });

  useRoderStore.setState({
    activeThreadId: "",
    threadDetails: {},
    threadGoalsByThread: {},
    threads: [],
  });

  await useRoderStore.getState().selectThread("thread-without-goal", { pushHistory: false });

  expect(useRoderStore.getState().threadGoalsByThread).toEqual({});
});

test("observed workspace change notifications refresh review summaries", async () => {
  const useRoderStore = await loadRoderStore();

  useRoderStore.getState().applyNotification({
    method: "workspace/changeObserved",
    params: {
      change: {
        threadId: "thread-1",
      },
    },
  });

  expect(useRoderStore.getState().hunkRevisionByThread).toEqual({
    "thread-1": 1,
  });
});

test("sendPrompt ignores active running turns so the composer can queue them", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async () => ({}));
  const useRoderStore = await loadRoderStore(request);
  const thread = {
    id: "thread-1",
    preview: "Active thread",
    modelProvider: "codex",
    model: "gpt-5.5",
    createdAt: 1770000000,
    updatedAt: 1770000100,
    status: { type: "running", activeTurnId: "turn-1", activeFlags: [] },
    cwd: "/workspace",
    turns: [{ id: "turn-1", items: [], itemsView: "default", status: "inProgress" }],
  };

  useRoderStore.setState({
    activeThreadId: "thread-1",
    busy: true,
    threadDetails: { "thread-1": thread },
    threads: [thread],
  });

  await expect(useRoderStore.getState().sendPrompt("did you set a goal?")).rejects.toThrow("Thread is still running");

  expect(request).not.toHaveBeenCalledWith("turn/steer", expect.anything());
  expect(request).not.toHaveBeenCalledWith("turn/start", expect.anything());
});

test("sendPrompt rejects when the app-server does not start a turn", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "turn/start") {
      return {};
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);
  const thread = {
    id: "thread-1",
    preview: "Idle thread",
    modelProvider: "codex",
    model: "gpt-5.5",
    createdAt: 1770000000,
    updatedAt: 1770000100,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/workspace",
    turns: [],
  };

  useRoderStore.setState({
    activeThreadId: "thread-1",
    busy: false,
    threadDetails: { "thread-1": thread },
    threads: [thread],
  });

  await expect(useRoderStore.getState().sendPrompt("follow up")).rejects.toThrow(
    "roder app-server did not return a turn",
  );

  expect(useRoderStore.getState().error).toBe("roder app-server did not return a turn");
  expect(useRoderStore.getState().threadDetails["thread-1"].status).toEqual({
    type: "idle",
    activeTurnId: null,
    activeFlags: [],
  });
});

test("steerPrompt sends queued input to the active running turn", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async () => ({}));
  const useRoderStore = await loadRoderStore(request);
  const thread = {
    id: "thread-1",
    preview: "Active thread",
    modelProvider: "codex",
    model: "gpt-5.5",
    createdAt: 1770000000,
    updatedAt: 1770000100,
    status: { type: "running", activeTurnId: "turn-1", activeFlags: [] },
    cwd: "/workspace",
    turns: [{ id: "turn-1", items: [], itemsView: "default", status: "inProgress" }],
  };

  useRoderStore.setState({
    activeThreadId: "thread-1",
    busy: true,
    threadDetails: { "thread-1": thread },
    threads: [thread],
  });

  await useRoderStore.getState().steerPrompt("one more thing");

  expect(request).toHaveBeenCalledWith("turn/steer", {
    threadId: "thread-1",
    expectedTurnId: "turn-1",
    input: [{ type: "text", text: "one more thing" }],
  });
});

function runningThread(): RoderThread {
  return {
    id: "thread-1",
    preview: "Running thread",
    model: "gpt-5.2",
    modelProvider: "openai",
    status: { type: "running", activeTurnId: "turn-1", activeFlags: [] },
    cwd: "/workspace",
    turns: [{ id: "turn-1", items: [], itemsView: "default", status: "inProgress" }],
  };
}

test("turn lifecycle synchronizes cached transcript status and composer busy state", async () => {
  const store = await loadRoderStore();
  const thread = runningThread();
  thread.status = { type: "idle", activeTurnId: null, activeFlags: [] };
  store.setState({ threads: [thread], threadDetails: { "thread-1": thread }, busy: false });

  store.getState().applyNotification({
    method: "turn/started",
    params: { threadId: "thread-1", turn: { id: "turn-1" } },
  });
  expect(store.getState().threadDetails["thread-1"].status).toEqual(store.getState().threads[0].status);
  expect(store.getState().threadDetails["thread-1"].status.activeTurnId).toBe("turn-1");
  expect(store.getState().busy).toBe(true);

  store.getState().applyNotification({
    method: "turn/completed",
    params: { threadId: "thread-1", turn: { id: "turn-1", status: "completed" } },
  });
  expect(store.getState().threadDetails["thread-1"].status.type).toBe("idle");
  expect(store.getState().threadDetails["thread-1"].status).toEqual(store.getState().threads[0].status);
  expect(store.getState().threadDetails["thread-1"].turns?.[0].status).toBe("completed");
  expect(store.getState().busy).toBe(false);
});

test("an idle status notification releases the composer only for the active thread", async () => {
  const store = await loadRoderStore();
  const thread = runningThread();
  store.setState({ threads: [thread], threadDetails: { "thread-1": thread }, busy: true });
  for (const threadId of ["other-thread", "thread-1"]) {
    store.getState().applyNotification({
      method: "thread/status/changed",
      params: { threadId, status: { type: "idle", activeTurnId: null, activeFlags: [] } },
    });
    expect(store.getState().busy).toBe(threadId !== "thread-1");
  }
  expect(store.getState().threadDetails["thread-1"].status.type).toBe("idle");
});

test("a stale steer releases working state without consuming the queued prompt", async () => {
  const request = vi
    .fn<(method: string, params?: unknown) => Promise<unknown>>()
    .mockRejectedValue(new Error("Error invoking remote method 'roder:request': Error: no active turn to steer"));
  const store = await loadRoderStore(request);
  const thread = runningThread();
  store.setState({ threads: [thread], threadDetails: { "thread-1": thread }, busy: true });
  const queued = store.getState().addQueuedPrompt("thread-1", "are you still working?");

  await expect(store.getState().steerPrompt(queued.prompt)).rejects.toThrow("no active turn to steer");
  expect(store.getState().busy).toBe(false);
  expect(store.getState().threads[0].status.type).toBe("idle");
  expect(store.getState().threadDetails["thread-1"].status.type).toBe("idle");
  expect(store.getState().queuedPromptsByThread["thread-1"]).toEqual([queued]);
});

test("a rejected steer does not clear a newer running turn", async () => {
  let reject!: (error: Error) => void;
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(
    () =>
      new Promise((_, rejectRequest) => {
        reject = rejectRequest;
      }),
  );
  const store = await loadRoderStore(request);
  const thread = runningThread();
  store.setState({ threads: [thread], threadDetails: { "thread-1": thread }, busy: true });
  const pending = store.getState().steerPrompt("follow up");
  store.getState().applyNotification({
    method: "turn/started",
    params: { threadId: "thread-1", turn: { id: "turn-2" } },
  });
  reject(new Error("no active turn to steer"));
  await expect(pending).rejects.toThrow("no active turn to steer");
  expect(store.getState().busy).toBe(true);
  expect(store.getState().threadDetails["thread-1"].status.activeTurnId).toBe("turn-2");
});

test("unrelated steer errors do not clear working state", async () => {
  const store = await loadRoderStore(
    vi.fn<(method: string, params?: unknown) => Promise<unknown>>().mockRejectedValue(new Error("connection lost")),
  );
  const thread = runningThread();
  store.setState({ threads: [thread], threadDetails: { "thread-1": thread }, busy: true });
  await expect(store.getState().steerPrompt("follow up")).rejects.toThrow("connection lost");
  expect(store.getState().busy).toBe(true);
  expect(store.getState().threadDetails["thread-1"].status.type).toBe("running");
});

test("queued prompts are stored per thread and persisted", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-11T12:00:00Z"));
  try {
    const useRoderStore = await loadRoderStore();
    const attachment = {
      id: "attachment-1",
      name: "notes.md",
      path: "/workspace/notes.md",
      type: "text/markdown",
      size: 42,
      source: "file" as const,
    };

    const first = useRoderStore.getState().addQueuedPrompt("thread-1", "follow up one", [attachment]);
    const second = useRoderStore.getState().addQueuedPrompt("thread-2", "follow up two");

    expect(useRoderStore.getState().queuedPromptsByThread).toMatchObject({
      "thread-1": [{ id: first.id, prompt: "follow up one", attachments: [attachment] }],
      "thread-2": [{ id: second.id, prompt: "follow up two", attachments: [] }],
    });

    useRoderStore.getState().removeQueuedPrompt("thread-1", first.id);

    expect(useRoderStore.getState().queuedPromptsByThread).toEqual({
      "thread-2": [second],
    });

    // Persistence is debounced so streaming deltas don't hit localStorage.
    vi.advanceTimersByTime(600);

    const setItem = vi.mocked(globalThis.localStorage.setItem);
    const lastPersistedNavigation = [...setItem.mock.calls]
      .reverse()
      .find(([key]) => key === "roder-desktop-navigation");
    expect(lastPersistedNavigation).toBeDefined();
    expect(JSON.parse(lastPersistedNavigation?.[1] ?? "{}").state.queuedPromptsByThread).toEqual({
      "thread-2": [second],
    });
  } finally {
    vi.useRealTimers();
  }
});

test("steerPrompt rejects without consuming queued input when the turn has ended", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async () => ({}));
  const useRoderStore = await loadRoderStore(request);
  useRoderStore.setState({ activeThreadId: "thread-ended", busy: false });
  const queued = useRoderStore.getState().addQueuedPrompt("thread-ended", "keep this message");

  await expect(useRoderStore.getState().steerPrompt(queued.prompt)).rejects.toThrow("No running turn to steer");

  expect(request).not.toHaveBeenCalled();
  expect(useRoderStore.getState().error).toBe("No running turn to steer");
  expect(useRoderStore.getState().queuedPromptsByThread["thread-ended"]).toEqual([queued]);
});

test("removing a migrated prompt uses its original queue key without affecting other messages", async () => {
  const useRoderStore = await loadRoderStore();
  const sent = useRoderStore.getState().addQueuedPrompt("", "sent message");
  const pending = useRoderStore.getState().addQueuedPrompt("", "pending message");
  const other = useRoderStore.getState().addQueuedPrompt("thread-other", "unrelated message");
  // Thread creation moves the queue while the composer's onSend is still pending.
  useRoderStore.setState({
    queuedPromptsByThread: { "thread-created": [sent, pending], "thread-other": [other] },
  });
  const newDraft = useRoderStore.getState().addQueuedPrompt("", "another new thread");

  useRoderStore.getState().removeQueuedPrompt("new-thread", sent.id);
  useRoderStore.getState().removeQueuedPrompt("new-thread", sent.id);

  expect(useRoderStore.getState().queuedPromptsByThread).toEqual({
    "thread-created": [pending],
    "thread-other": [other],
    "new-thread": [newDraft],
  });
  // An ordinary thread key must never remove another thread's messages.
  useRoderStore.getState().removeQueuedPrompt("thread-other", pending.id);
  expect(useRoderStore.getState().queuedPromptsByThread["thread-created"]).toEqual([pending]);
});

test.each(["select", "stage"] as const)(
  "%s new-thread navigation clears composer busy without stopping the background thread",
  async (navigation) => {
    const store = await loadRoderStore();
    const thread = runningThread();
    store.setState({ threads: [thread], threadDetails: { "thread-1": thread }, busy: true });
    const queued = store.getState().addQueuedPrompt("thread-1", "background follow-up");

    if (navigation === "select") {
      await store.getState().selectThread("");
    } else {
      store.getState().stageNewThread("/workspace");
    }

    expect(store.getState().activeThreadId).toBe("");
    expect(store.getState().busy).toBe(false);
    expect(store.getState().threadDetails["thread-1"].status.type).toBe("running");
    expect(store.getState().threads[0].status.type).toBe("running");
    expect(store.getState().queuedPromptsByThread["thread-1"]).toEqual([queued]);

    store.getState().applyNotification({
      method: "turn/started",
      params: { threadId: "thread-1", turn: { id: "background-turn" } },
    });
    expect(store.getState().busy).toBe(false);
  },
);

test("switching chats derives composer busy from the selected thread", async () => {
  const running = runningThread();
  const idle: RoderThread = {
    ...running,
    id: "idle-thread",
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    turns: [],
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    const id = (params as { threadId?: string })?.threadId;
    return method === "thread/goal/read" ? { goal: null } : { thread: id === idle.id ? idle : running };
  });
  const store = await loadRoderStore(request);
  store.setState({
    threads: [running, idle],
    threadDetails: { [running.id]: running, [idle.id]: idle },
    busy: true,
  });
  await store.getState().selectThread(idle.id);
  expect(store.getState().busy).toBe(false);
  await store.getState().selectThread(running.id);
  expect(store.getState().busy).toBe(true);
});

test("first send creates the opted-in worktree and reuses it when retrying thread startup", async () => {
  const workspace = {
    id: "ws-1",
    name: "workspace",
    roots: [{ id: "root-1", path: "/workspace", name: "workspace" }],
    defaultRootId: "root-1",
    updatedAt: 1770000000,
  };
  const path = "/checkouts/isolated";
  let shouldFail = true;
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "thread/start") {
      if (shouldFail) throw new Error("Thread startup failed");
      return {
        thread: {
          ...runningThread(),
          id: "thread-created",
          workspaceId: workspace.id,
          rootId: "checkout-root",
          cwd: path,
          status: { type: "idle", activeTurnId: null, activeFlags: [] },
        },
      };
    }
    if (method === "turn/start") return { turnId: "turn-created" };
    return {};
  });
  const createThreadWorktree = vi.fn<Window["roderDesktop"]["createThreadWorktree"]>(async (_context, progress) => {
    progress("checking-out");
    return {
      path,
      branch: "roder-thread-test",
      head: "abc",
      primary: false,
      managed: true,
      locked: false,
      missing: false,
    };
  });
  const store = await loadRoderStore(request, { createThreadWorktree });
  store.setState({
    status: { state: "ready", binary: "test", cwd: "/workspace" },
    workspaces: [workspace],
    selectedWorkspaceId: workspace.id,
    selectedRootId: workspace.defaultRootId,
    selectedWorkspaceCwd: "/workspace",
  });
  store.getState().stageNewThread("/workspace");
  const draft = { workspaceId: workspace.id, rootId: workspace.defaultRootId };
  store.getState().setDraftWorktree(draft);
  expect(createThreadWorktree).not.toHaveBeenCalled();
  const steps: (string | null)[] = [];
  const unsubscribe = store.subscribe((state, previous) => {
    if (state.worktreeSetupStep !== previous.worktreeSetupStep) steps.push(state.worktreeSetupStep);
  });

  try {
    await expect(store.getState().sendPrompt("first prompt")).rejects.toThrow("Thread startup failed");
    expect(store.getState().draftWorktree).toEqual({ ...draft, path });
    expect(store.getState().activeThreadId).toBe("");
    expect(steps).toEqual(["preparing", "checking-out", "starting-thread", null]);
    shouldFail = false;

    await store.getState().sendPrompt("first prompt");
    expect(createThreadWorktree).toHaveBeenCalledExactlyOnceWith(draft, expect.any(Function));
    expect(request).toHaveBeenCalledWith(
      "thread/start",
      expect.objectContaining({ ...draft, desktopWorktreePath: path }),
    );
    expect(request).toHaveBeenCalledWith("turn/start", expect.objectContaining({ threadId: "thread-created" }));
    expect(store.getState().activeThreadId).toBe("thread-created");
    expect(store.getState().draftWorktree).toBeNull();
  } finally {
    unsubscribe();
  }
});

test("queued prompts staged on the new-thread route move to the created thread", async () => {
  const workspace = {
    id: "ws-1",
    name: "workspace",
    roots: [{ id: "root-1", path: "/workspace", name: "workspace" }],
    defaultRootId: "root-1",
    updatedAt: 1770000000,
  };
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "workspace/create") {
      return { workspace };
    }
    if (method === "thread/start") {
      return {
        thread: {
          id: "thread-created",
          preview: "First prompt",
          modelProvider: "codex",
          model: "gpt-5.5",
          createdAt: 1770000000,
          updatedAt: 1770000100,
          status: { type: "idle", activeTurnId: null, activeFlags: [] },
          workspaceId: "ws-1",
          rootId: "root-1",
          cwd: "/workspace",
          turns: [],
        },
        model: "gpt-5.5",
        reasoning: "medium",
      };
    }
    if (method === "turn/start") {
      return { turnId: "turn-created" };
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);
  useRoderStore.setState({
    activeThreadId: "thread-1",
    busy: true,
    status: { state: "ready", binary: "test", cwd: "/workspace" },
    selectedWorkspaceCwd: "/workspace",
    models: [{ id: "gpt-5.5", name: "GPT-5.5", modelProvider: "codex", isDefault: true }],
    defaultModel: "gpt-5.5",
    selectedModel: "gpt-5.5",
    threadDetails: { "thread-1": runningThread() },
    threads: [runningThread()],
    workspaces: [],
  });

  await useRoderStore.getState().selectThread("");
  expect(useRoderStore.getState().busy).toBe(false);
  const queuedPrompt = useRoderStore.getState().addQueuedPrompt("", "second prompt");
  await useRoderStore.getState().sendPrompt("first prompt");

  expect(useRoderStore.getState().activeThreadId).toBe("thread-created");
  expect(request).toHaveBeenCalledWith(
    "thread/start",
    expect.not.objectContaining({ desktopWorktreePath: expect.anything() }),
  );
  expect(request).toHaveBeenCalledWith("turn/start", expect.objectContaining({ threadId: "thread-created" }));
  expect(useRoderStore.getState().threadDetails["thread-1"].status.type).toBe("running");
  expect(useRoderStore.getState().queuedPromptsByThread).toEqual({
    "thread-created": [queuedPrompt],
  });
});

test("sendPrompt starts a new turn when a stale activeTurnId is not running", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "turn/start") {
      return { turnId: "turn-2" };
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);
  const thread = {
    id: "thread-1",
    preview: "Paused thread",
    modelProvider: "codex",
    model: "gpt-5.5",
    createdAt: 1770000000,
    updatedAt: 1770000100,
    status: { type: "paused", activeTurnId: "turn-1", activeFlags: [] },
    cwd: "/workspace",
    turns: [{ id: "turn-1", items: [], itemsView: "default", status: "completed" }],
  };

  useRoderStore.setState({
    activeThreadId: "thread-1",
    busy: false,
    selectedModel: "gpt-5.5",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    threadDetails: { "thread-1": thread },
    threads: [thread],
  });

  await useRoderStore.getState().sendPrompt("continue from here");

  expect(request).toHaveBeenCalledWith(
    "turn/start",
    expect.objectContaining({
      threadId: "thread-1",
      model: "gpt-5.5",
    }),
  );
});

test("sendPrompt leaves model selection to the app-server when Auto routing is active", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "turn/start") {
      return { turnId: "turn-2" };
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);
  const selectionMode = {
    type: "auto" as const,
    optionId: "local:coding",
    routerId: "local",
    label: "Auto: Coding",
    baseline: { provider: "openai", model: "gpt-5.5" },
  };
  const thread = {
    id: "thread-1",
    preview: "Auto thread",
    modelProvider: "openai",
    model: "gpt-5.5",
    selectionMode,
    createdAt: 1770000000,
    updatedAt: 1770000100,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/workspace",
    turns: [],
  };

  useRoderStore.setState({
    activeThreadId: "thread-1",
    busy: false,
    selectedModel: "gpt-5.5",
    selectedModelProvider: "openai",
    selectedSelectionMode: selectionMode,
    selectedReasoning: "high",
    selectedPolicyMode: "plan",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    threadDetails: { "thread-1": thread },
    threads: [thread],
  });

  await useRoderStore.getState().sendPrompt("continue from here");

  expect(request).toHaveBeenCalledWith("turn/start", {
    threadId: "thread-1",
    input: [{ type: "text", text: "continue from here" }],
    policyMode: "plan",
  });
});

test("sendPrompt sends manual overrides when Auto state is not configured", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "turn/start") {
      return { turnId: "turn-2" };
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);
  const thread = {
    id: "thread-1",
    preview: "Manual thread",
    modelProvider: "openai",
    model: "gpt-5.5",
    createdAt: 1770000000,
    updatedAt: 1770000100,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/workspace",
    turns: [],
  };

  useRoderStore.setState({
    activeThreadId: "thread-1",
    busy: false,
    selectedModel: "gpt-5.5",
    selectedModelProvider: "openai",
    selectedSelectionMode: {
      type: "auto",
      routerId: "local",
      label: "Auto: Coding",
      baseline: { provider: "openai", model: "gpt-5.5" },
    } as never,
    selectedReasoning: "high",
    selectedPolicyMode: "plan",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    threadDetails: { "thread-1": thread },
    threads: [thread],
  });

  await useRoderStore.getState().sendPrompt("continue from here");

  expect(request).toHaveBeenCalledWith("turn/start", {
    threadId: "thread-1",
    input: [{ type: "text", text: "continue from here" }],
    modelProvider: "openai",
    model: "gpt-5.5",
    reasoning: "high",
    policyMode: "plan",
  });
});

test("sendPrompt immediately labels an untitled blank thread from the first prompt", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "turn/start") {
      return { turnId: "turn-1" };
    }
    return {};
  });
  const useRoderStore = await loadRoderStore(request);
  const thread = {
    id: "thread-untitled",
    preview: "Untitled thread",
    modelProvider: "openai",
    model: "gpt-5.5",
    createdAt: 1770000000,
    updatedAt: 1770000100,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/workspace",
    turns: [],
  };

  useRoderStore.setState({
    activeThreadId: "thread-untitled",
    busy: false,
    selectedModel: "gpt-5.5",
    selectedModelProvider: "openai",
    selectedReasoning: "medium",
    selectedPolicyMode: "accept_all",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    threadDetails: { "thread-untitled": thread },
    threads: [thread],
  });

  await useRoderStore.getState().sendPrompt("fix the failing desktop tests");

  expect(useRoderStore.getState().threads[0]?.name).toBe("fix the failing desktop tests");
  expect(useRoderStore.getState().threads[0]?.preview).toBe("fix the failing desktop tests");
  expect(useRoderStore.getState().threadDetails["thread-untitled"]?.name).toBe("fix the failing desktop tests");
});

test("prompt-created threads use the first prompt as an immediate optimistic title", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    switch (method) {
      case "thread/start":
        return {
          thread: {
            id: "thread-new",
            preview: "Untitled thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            createdAt: 1770000000,
            updatedAt: 1770000100,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: "ws_1",
            rootId: "root_1",
            cwd: "/workspace",
            turns: [],
          },
          model: "gpt-5.5",
          reasoning: "medium",
        };
      case "turn/start":
        return { turnId: "turn-1" };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({
    activeThreadId: "",
    busy: false,
    selectedWorkspaceId: "ws_1",
    selectedRootId: "root_1",
    selectedWorkspaceCwd: "/workspace",
    defaultModel: "gpt-5.5",
    defaultModelProvider: "openai",
    defaultReasoning: "medium",
    defaultPolicyMode: "accept_all",
    selectedModel: "gpt-5.5",
    selectedModelProvider: "openai",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    workspaces: [
      {
        id: "ws_1",
        name: "workspace",
        roots: [{ id: "root_1", path: "/workspace", name: "workspace" }],
        defaultRootId: "root_1",
        updatedAt: 1770000000,
      },
    ],
    threads: [],
    threadDetails: {},
  });

  await useRoderStore.getState().sendPrompt("summarize the project architecture");

  expect(useRoderStore.getState().activeThreadId).toBe("thread-new");
  expect(useRoderStore.getState().threads[0]?.name).toBe("summarize the project architecture");
  expect(useRoderStore.getState().threadDetails["thread-new"]?.preview).toBe("summarize the project architecture");
});

test("prompt-created threads use the submission picker model instead of defaults", async () => {
  const calls: Array<{ method: string; params: unknown }> = [];
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    calls.push({ method, params });
    switch (method) {
      case "thread/start":
        return {
          thread: {
            id: "thread-new",
            preview: "Untitled thread",
            modelProvider: "openai",
            model: "gpt-5.5",
            createdAt: 1770000000,
            updatedAt: 1770000100,
            status: { type: "idle", activeTurnId: null, activeFlags: [] },
            workspaceId: "ws_1",
            rootId: "root_1",
            cwd: "/workspace",
            turns: [],
          },
          model: "gpt-5.5",
          reasoning: "high",
        };
      case "turn/start":
        return { turnId: "turn-1" };
      default:
        return {};
    }
  });
  const useRoderStore = await loadRoderStore(request);

  useRoderStore.setState({
    activeThreadId: "",
    busy: false,
    selectedWorkspaceId: "ws_1",
    selectedRootId: "root_1",
    selectedWorkspaceCwd: "/workspace",
    defaultModel: "gpt-5.3",
    defaultModelProvider: "openai",
    defaultReasoning: "medium",
    defaultPolicyMode: "accept_all",
    selectedModel: "gpt-5.5",
    selectedModelProvider: "openai",
    selectedReasoning: "high",
    selectedPolicyMode: "accept_all",
    models: [
      {
        id: "gpt-5.3",
        name: "GPT-5.3",
        modelProvider: "openai",
        isDefault: true,
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
    ],
    workspaces: [
      {
        id: "ws_1",
        name: "workspace",
        roots: [{ id: "root_1", path: "/workspace", name: "workspace" }],
        defaultRootId: "root_1",
        updatedAt: 1770000000,
      },
    ],
    threads: [],
    threadDetails: {},
  });

  await useRoderStore.getState().sendPrompt("use the selected model");

  expect(calls).toContainEqual({
    method: "thread/start",
    params: expect.objectContaining({
      model: "gpt-5.5",
      modelProvider: "openai",
      reasoning: "high",
      initialPrompt: "use the selected model",
    }),
  });
});

test("model visibility can hide one provider when duplicate model ids exist", async () => {
  const useRoderStore = await loadRoderStore();

  useRoderStore.setState({
    selectedModel: "gpt-5.5",
    selectedModelProvider: "openai",
    models: [
      {
        id: "gpt-5.5",
        name: "GPT-5.5",
        modelProvider: "openai",
        defaultReasoningEffort: "medium",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
      },
      { id: "gpt-5.5", name: "GPT-5.5", modelProvider: "opencode" },
      { id: "claude-code/sonnet", name: "Claude Code Sonnet", modelProvider: "claude-code" },
    ],
    hiddenModelIds: [],
  });

  useRoderStore.getState().setModelVisibility("opencode:gpt-5.5", false);

  expect(useRoderStore.getState().hiddenModelIds).toEqual(["opencode:gpt-5.5"]);
  expect(useRoderStore.getState().selectedModelProvider).toBe("openai");
});

test("untitled thread notifications do not clobber an optimistic first-prompt title", async () => {
  const useRoderStore = await loadRoderStore();
  const optimisticThread = {
    id: "thread-optimistic",
    name: "fix the resize handle",
    preview: "fix the resize handle",
    modelProvider: "openai",
    model: "gpt-5.5",
    createdAt: 1770000000,
    updatedAt: 1770000100,
    status: { type: "running", activeTurnId: "turn-1", activeFlags: [] },
    cwd: "/workspace",
    turns: [],
  };

  useRoderStore.setState({
    activeThreadId: "thread-optimistic",
    threads: [optimisticThread],
    threadDetails: { "thread-optimistic": optimisticThread },
  });

  useRoderStore.getState().applyNotification({
    method: "thread/updated",
    params: {
      thread: {
        id: "thread-optimistic",
        preview: "Untitled thread",
        modelProvider: "openai",
        model: "gpt-5.5",
        createdAt: 1770000000,
        updatedAt: 1770000200,
        status: { type: "running", activeTurnId: "turn-1", activeFlags: [] },
        cwd: "/workspace",
        turns: [],
      },
    },
  });

  expect(useRoderStore.getState().threads[0]?.name).toBe("fix the resize handle");
  expect(useRoderStore.getState().threads[0]?.preview).toBe("fix the resize handle");
  expect(useRoderStore.getState().threads[0]?.updatedAt).toBe(1770000200);
});

test("goal notifications update the thread goal state", async () => {
  const useRoderStore = await loadRoderStore();

  useRoderStore.getState().applyNotification({
    method: "thread/goal/updated",
    params: {
      threadId: "thread-1",
      goal: {
        threadId: "thread-1",
        objective: "Ship the header goal signal",
        status: "active",
        tokensUsed: 0,
        timeUsedSeconds: 0,
        createdAt: "2026-05-30T12:00:00Z",
        updatedAt: "2026-05-30T12:00:00Z",
      },
    },
  });

  expect(useRoderStore.getState().threadGoalsByThread["thread-1"]?.objective).toBe("Ship the header goal signal");

  useRoderStore.getState().applyNotification({
    method: "thread/goal/updated",
    params: {
      threadId: "thread-1",
      goal: {
        threadId: "thread-1",
        objective: "Ship the header goal signal",
        status: "usageLimited",
        tokensUsed: 120000,
        timeUsedSeconds: 0,
        createdAt: "2026-05-30T12:00:00Z",
        updatedAt: "2026-05-30T12:00:30Z",
      },
    },
  });

  expect(useRoderStore.getState().threadGoalsByThread["thread-1"]?.status).toBe("usageLimited");

  useRoderStore.getState().applyNotification({
    method: "thread/goal/updated",
    params: {
      threadId: "thread-1",
      goal: {
        threadId: "thread-1",
        objective: "Ship the header goal signal",
        status: "budgetLimited",
        tokensUsed: 120000,
        timeUsedSeconds: 0,
        createdAt: "2026-05-30T12:00:00Z",
        updatedAt: "2026-05-30T12:00:45Z",
      },
    },
  });

  expect(useRoderStore.getState().threadGoalsByThread["thread-1"]?.status).toBe("budgetLimited");

  useRoderStore.getState().applyNotification({
    method: "thread/goal/updated",
    params: {
      threadId: "thread-1",
      goal: {
        threadId: "thread-1",
        objective: "Ship the header goal signal",
        status: "complete",
        tokensUsed: 0,
        timeUsedSeconds: 0,
        createdAt: "2026-05-30T12:00:00Z",
        updatedAt: "2026-05-30T12:01:00Z",
      },
    },
  });

  expect(useRoderStore.getState().threadGoalsByThread).toEqual({});

  useRoderStore.getState().applyNotification({
    method: "thread/goal/updated",
    params: {
      threadId: "thread-1",
      goal: {
        threadId: "thread-1",
        objective: "Ship the header goal signal",
        status: "active",
        tokensUsed: 0,
        timeUsedSeconds: 0,
        createdAt: "2026-05-30T12:00:00Z",
        updatedAt: "2026-05-30T12:02:00Z",
      },
    },
  });

  useRoderStore.getState().applyNotification({
    method: "thread/goal/cleared",
    params: {
      threadId: "thread-1",
    },
  });

  expect(useRoderStore.getState().threadGoalsByThread).toEqual({});
});

function storeThread(id: string, workspaceId: string, rootId: string, cwd: string) {
  return {
    id,
    preview: id,
    modelProvider: "openai",
    model: "gpt-5.5",
    createdAt: 1770000100,
    updatedAt: 1770000100,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    workspaceId,
    rootId,
    cwd,
    turns: [],
  };
}

test("a thread the app started itself takes the engine's title once its turn starts", async () => {
  const worker = {
    id: "worker-1",
    preview: "Untitled thread",
    modelProvider: "codex",
    model: "m",
    createdAt: 1770000300,
    updatedAt: 1770000300,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/workspace/worktree",
    turns: [],
  } as unknown as RoderThread;
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "thread/list")
      return {
        data: [
          { ...worker, name: '[From the Roder "Release"] Add CONTRIBUTING.md', preview: "Add CONTRIBUTING.md" },
          { ...worker, id: "thread-2", name: "[Roder turn context: added by the app", preview: "x" },
        ],
        nextCursor: null,
      };
    return {};
  });
  const useRoderStore = await loadRoderStore(request);
  // A Roder's worker: started by the main process, so the renderer never typed its first message.
  useRoderStore.getState().applyNotification({ method: "thread/started", params: { thread: worker } });
  useRoderStore.getState().applyNotification({
    method: "thread/started",
    params: { thread: { ...worker, id: "thread-2", name: "Ship it", preview: "Ship it" } },
  });
  expect(useRoderStore.getState().threads.find((thread) => thread.id === "worker-1")?.preview).toBe("Untitled thread");

  useRoderStore.getState().applyNotification({ method: "turn/completed", params: { threadId: "worker-1" } });
  await vi.waitFor(() =>
    expect(useRoderStore.getState().threads.find((thread) => thread.id === "worker-1")?.name).toBe(
      "Add CONTRIBUTING.md",
    ),
  );

  // Only the untitled thread is touched: another thread keeps the title it has here.
  expect(useRoderStore.getState().threads.find((thread) => thread.id === "thread-2")?.name).toBe("Ship it");

  // A titled thread needs no second look.
  request.mockClear();
  useRoderStore.getState().applyNotification({ method: "turn/completed", params: { threadId: "worker-1" } });
  expect(request).not.toHaveBeenCalledWith("thread/list", expect.anything());
});
