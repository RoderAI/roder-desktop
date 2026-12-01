import { expect, test, vi } from "vitest";

const sol = { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", modelProvider: "openai", reasoningEfforts: ["low", "medium"] };
const kimi = { id: "kimi-k2.5", name: "Kimi K2.5", modelProvider: "moonshot", reasoningEfforts: [] };

const workspace = {
  id: "ws-1",
  name: "workspace",
  roots: [{ id: "root-1", path: "/workspace", name: "workspace" }],
  defaultRootId: "root-1",
  updatedAt: 1770000200,
};

type Call = { method: string; params: unknown };

async function loadRoderStore(request: (method: string, params?: unknown) => Promise<unknown>) {
  vi.resetModules();
  const storage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
    clear: () => undefined,
    key: () => null,
    length: 0,
  } as unknown as Storage;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  const ready = async () => ({ state: "ready", binary: "test", cwd: "/workspace" });
  globalThis.window = {
    localStorage: storage,
    roderDesktop: {
      start: ready,
      restart: ready,
      status: ready,
      appearance: async () => "light",
      openWorkspaceFolder: async () => null,
      openWorkspaceFolders: async () => null,
      request,
      onAppearance: () => () => undefined,
      onNotification: () => () => undefined,
      onStatus: () => () => undefined,
      onStderr: () => () => undefined,
    },
  } as unknown as Window & typeof globalThis;
  const module = await import("../src/stores/roder-store");
  module.useRoderStore.setState({
    activeThreadId: "",
    hunkRevisionByThread: {},
    status: { state: "ready", binary: "test", cwd: "/workspace" },
    selectedWorkspaceCwd: "/workspace",
    workspaces: [],
  });
  return module.useRoderStore;
}

function recordingRequest(calls: Call[], fail?: string) {
  return vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    calls.push({ method, params });
    if (method === fail) throw new Error(`${method} failed`);
    if (method === "workspace/create") return { workspace };
    if (method === "turn/start") return { turnId: "turn-1" };
    if (method === "thread/set_service_tier") {
      return {
        threadId: (params as { threadId: string }).threadId,
        serviceTier: (params as { serviceTier: unknown }).serviceTier,
      };
    }
    if (method === "thread/start") {
      const requested = params as { model: string; modelProvider: string; serviceTier?: string };
      return {
        thread: {
          id: "thread-new",
          preview: "Untitled thread",
          modelProvider: requested.modelProvider,
          model: requested.model,
          serviceTier: requested.serviceTier,
          createdAt: 1770000200,
          updatedAt: 1770000200,
          status: { type: "idle", activeTurnId: null, activeFlags: [] },
          workspaceId: workspace.id,
          rootId: workspace.defaultRootId,
          cwd: "/workspace",
          turns: [],
        },
        model: requested.model,
        modelProvider: requested.modelProvider,
        reasoning: "medium",
      };
    }
    return {};
  });
}

function draftOn(model: typeof sol | typeof kimi) {
  return {
    models: [model as never],
    selectedModel: model.id,
    selectedModelProvider: model.modelProvider,
    selectedSelectionMode: {
      type: "manual",
      provider: model.modelProvider,
      model: model.id,
      reasoning: "medium",
    } as never,
  };
}

const startParams = (calls: Call[]) =>
  calls.find((call) => call.method === "thread/start")?.params as Record<string, unknown> | undefined;

test("a draft's Fast mode is kept locally and sent as the new thread's service tier", async () => {
  const calls: Call[] = [];
  const useRoderStore = await loadRoderStore(recordingRequest(calls));
  useRoderStore.setState(draftOn(sol));

  await useRoderStore.getState().setFastMode(true);
  expect(useRoderStore.getState().fastMode).toBe(true);
  expect(calls).toEqual([]);

  await useRoderStore.getState().sendPrompt("hello");

  expect(startParams(calls)).toMatchObject({ model: "gpt-6.2-sol", serviceTier: "priority" });
  const state = useRoderStore.getState();
  expect(state.activeThreadId).toBe("thread-new");
  expect(state.fastMode).toBe(true);
  expect(state.threadControlsByThread["thread-new"]?.fastMode).toBe(true);
});

test("a new thread sends no service tier without Fast mode or on a model that cannot use it", async () => {
  const offCalls: Call[] = [];
  const off = await loadRoderStore(recordingRequest(offCalls));
  off.setState(draftOn(sol));
  await off.getState().sendPrompt("hello");
  expect(startParams(offCalls)).not.toHaveProperty("serviceTier");

  const unsupportedCalls: Call[] = [];
  const unsupported = await loadRoderStore(recordingRequest(unsupportedCalls));
  unsupported.setState({ ...draftOn(kimi), fastMode: true });
  await unsupported.getState().sendPrompt("hello");
  expect(startParams(unsupportedCalls)).not.toHaveProperty("serviceTier");
});

test("toggling Fast mode on a live thread sets and clears its service tier", async () => {
  const calls: Call[] = [];
  const useRoderStore = await loadRoderStore(recordingRequest(calls));
  useRoderStore.setState({ ...draftOn(sol), activeThreadId: "thread-1" });

  await useRoderStore.getState().setFastMode(true);
  await useRoderStore.getState().setFastMode(false);

  expect(calls).toEqual([
    { method: "thread/set_service_tier", params: { threadId: "thread-1", serviceTier: "priority" } },
    { method: "thread/set_service_tier", params: { threadId: "thread-1", serviceTier: null } },
  ]);
  expect(useRoderStore.getState().fastMode).toBe(false);
  expect(useRoderStore.getState().threadControlsByThread["thread-1"]?.fastMode).toBe(false);
});

test("a failed service tier change restores the previous Fast mode and reports the error", async () => {
  const calls: Call[] = [];
  const useRoderStore = await loadRoderStore(recordingRequest(calls, "thread/set_service_tier"));
  useRoderStore.setState({ ...draftOn(sol), activeThreadId: "thread-1" });

  await useRoderStore.getState().setFastMode(true);

  const state = useRoderStore.getState();
  expect(state.fastMode).toBe(false);
  expect(state.threadControlsByThread["thread-1"]?.fastMode).toBe(false);
  expect(state.error).toBe("thread/set_service_tier failed");
});

test("a stale Fast mode response cannot undo a newer toggle", async () => {
  const calls: Call[] = [];
  let failFirst: (error: Error) => void = () => undefined;
  const base = recordingRequest(calls);
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    if (method === "thread/set_service_tier" && (params as { serviceTier: unknown }).serviceTier === "priority") {
      calls.push({ method, params });
      return new Promise((_resolve, reject) => (failFirst = reject));
    }
    return base(method, params);
  });
  const useRoderStore = await loadRoderStore(request);
  useRoderStore.setState({ ...draftOn(sol), activeThreadId: "thread-1" });

  const first = useRoderStore.getState().setFastMode(true);
  await useRoderStore.getState().setFastMode(false);
  failFirst(new Error("late failure"));
  await first;

  const state = useRoderStore.getState();
  expect(state.fastMode).toBe(false);
  expect(state.threadControlsByThread["thread-1"]?.fastMode).toBe(false);
  expect(state.error).toBeNull();
});

test("refreshing a thread's model keeps its Fast mode", async () => {
  const calls: Call[] = [];
  const base = recordingRequest(calls);
  const thread = {
    id: "thread-1",
    preview: "Thread",
    modelProvider: "openai",
    model: "gpt-6.2-sol",
    createdAt: 1,
    updatedAt: 1,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/workspace",
    turns: [],
  };
  const useRoderStore = await loadRoderStore(async (method, params) =>
    method === "thread/read" ? { thread } : base(method, params),
  );
  useRoderStore.setState({ ...draftOn(sol), activeThreadId: "thread-1" });
  await useRoderStore.getState().setFastMode(true);

  await useRoderStore.getState().refreshThreadModel("thread-1");

  expect(useRoderStore.getState().threadControlsByThread["thread-1"]?.fastMode).toBe(true);
});

test("a new thread started without a prompt does not inherit the active thread's Fast mode", async () => {
  const calls: Call[] = [];
  const useRoderStore = await loadRoderStore(recordingRequest(calls));
  useRoderStore.setState({
    ...draftOn(sol),
    defaultModel: sol.id,
    defaultModelProvider: sol.modelProvider,
    defaultSelectionMode: { type: "manual", provider: "openai", model: sol.id, reasoning: "medium" } as never,
    activeThreadId: "thread-1",
    fastMode: true,
  });

  await useRoderStore.getState().newThread();

  expect(startParams(calls)).not.toHaveProperty("serviceTier");
  expect(useRoderStore.getState().fastMode).toBe(false);
});
