import { expect, test, vi } from "vitest";
import type { RoderThread } from "../src/types/roder";

function makeThread(
  id: string,
  options: {
    running?: boolean;
    activeTurnId?: string | null;
    inProgressItem?: boolean;
    messageText?: string;
  } = {},
): RoderThread {
  const status: RoderThread["status"] = options.running
    ? { type: "running", activeTurnId: options.activeTurnId ?? `${id}-turn`, activeFlags: [] }
    : { type: "idle", activeTurnId: null, activeFlags: [] };
  return {
    id,
    cwd: "/workspace",
    preview: `Thread ${id}`,
    model: "test-model",
    modelProvider: "test-provider",
    createdAt: 1,
    updatedAt: 1,
    status,
    turns: [
      {
        id: `${id}-turn`,
        status: options.running || options.inProgressItem ? "inProgress" : "completed",
        itemsView: "default",
        items: [
          {
            id: `${id}-msg-1`,
            type: "agentMessage",
            text: options.messageText ?? `Hello from ${id}`,
            status: options.inProgressItem ? "inProgress" : "completed",
          },
        ],
      },
    ],
  };
}

async function setupLruStore(
  threadsById: Map<string, RoderThread> = new Map(),
  customRequest?: (method: string, params?: unknown) => Promise<unknown>,
) {
  vi.resetModules();
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method, params) => {
    if (customRequest) {
      return customRequest(method, params);
    }
    if (method === "thread/history/read") {
      const { threadId } = params as { threadId: string };
      const thread = threadsById.get(threadId) ?? makeThread(threadId);
      return { thread, before: null, hasMore: false };
    }
    if (method === "thread/read") {
      const { threadId } = params as { threadId: string };
      const thread = threadsById.get(threadId) ?? makeThread(threadId);
      return { thread };
    }
    if (method === "thread/goal/read") {
      return { goal: null };
    }
    return {};
  });
  globalThis.window = { localStorage: storage, roderDesktop: { request } } as unknown as Window & typeof globalThis;
  const mod = await import("../src/stores/roder-store");
  const store = mod.useRoderStore;
  store.setState({
    status: { state: "ready", binary: "test", cwd: "/workspace", appServerMethods: ["thread/history/read"] },
    threads: Array.from(threadsById.values()).map((t) => ({ ...t, turns: undefined })),
    threadDetails: {},
    threadHistoryByThread: {},
    activeThreadId: "",
  });
  return { store, request, MAX_CACHED_THREAD_DETAILS: mod.MAX_CACHED_THREAD_DETAILS };
}

test("exports MAX_CACHED_THREAD_DETAILS = 24 and evicts least-recently-used entries beyond the cap", async () => {
  const { store, MAX_CACHED_THREAD_DETAILS } = await setupLruStore();
  expect(MAX_CACHED_THREAD_DETAILS).toBe(24);

  for (let i = 1; i <= 30; i += 1) {
    await store.getState().selectThread(`t-${i}`);
  }

  const cachedIds = Object.keys(store.getState().threadDetails);
  expect(cachedIds).toHaveLength(24);

  for (let i = 1; i <= 6; i += 1) {
    expect(store.getState().threadDetails[`t-${i}`]).toBeUndefined();
    expect(store.getState().threadHistoryByThread[`t-${i}`]).toBeUndefined();
  }
  for (let i = 7; i <= 30; i += 1) {
    expect(store.getState().threadDetails[`t-${i}`]).toBeDefined();
  }
});

test("re-selecting a cached thread refreshes its LRU recency so the next-oldest thread is evicted", async () => {
  const { store } = await setupLruStore();

  for (let i = 1; i <= 24; i += 1) {
    await store.getState().selectThread(`t-${i}`);
  }
  expect(Object.keys(store.getState().threadDetails)).toHaveLength(24);

  // Touch t-1 so t-2 becomes the least-recently-used entry.
  await store.getState().selectThread("t-1");
  await store.getState().selectThread("t-25");

  const details = store.getState().threadDetails;
  expect(Object.keys(details)).toHaveLength(24);
  expect(details["t-1"]).toBeDefined();
  expect(details["t-25"]).toBeDefined();
  expect(details["t-2"]).toBeUndefined();
});

test("uses true access order even for numeric-string thread IDs", async () => {
  const { store } = await setupLruStore();

  await store.getState().selectThread("10");
  await store.getState().selectThread("2");
  await store.getState().selectThread("1");
  for (let i = 100; i < 121; i += 1) {
    await store.getState().selectThread(String(i));
  }
  expect(Object.keys(store.getState().threadDetails)).toHaveLength(24);

  // Opening one more thread must evict "10" (oldest accessed), NOT "1" (smallest numeric key).
  await store.getState().selectThread("999");

  const details = store.getState().threadDetails;
  expect(Object.keys(details)).toHaveLength(24);
  expect(details["10"]).toBeUndefined();
  expect(details["1"]).toBeDefined();
  expect(details["2"]).toBeDefined();
  expect(details["999"]).toBeDefined();
});

test("always pins activeThreadId even when >24 background threads update", async () => {
  const { store } = await setupLruStore();

  await store.getState().selectThread("t-active");

  for (let i = 1; i <= 30; i += 1) {
    store.getState().applyNotification({
      method: "thread/started",
      params: { thread: makeThread(`bg-${i}`) },
    });
  }

  const details = store.getState().threadDetails;
  expect(Object.keys(details)).toHaveLength(24);
  expect(details["t-active"]).toBeDefined();
  expect(store.getState().activeThreadId).toBe("t-active");
  // Oldest background threads should have been evicted while newest 23 + active stay.
  expect(details["bg-1"]).toBeUndefined();
  expect(details["bg-7"]).toBeUndefined();
  expect(details["bg-8"]).toBeDefined();
  expect(details["bg-30"]).toBeDefined();
});

test("always pins running and streaming threads and unpins them once they settle", async () => {
  const threadsById = new Map<string, RoderThread>([
    ["t-running", makeThread("t-running", { running: true })],
    ["t-streaming", makeThread("t-streaming", { running: false, inProgressItem: true })],
  ]);
  const { store } = await setupLruStore(threadsById);

  await store.getState().selectThread("t-running");
  await store.getState().selectThread("t-streaming");

  for (let i = 1; i <= 30; i += 1) {
    await store.getState().selectThread(`idle-${i}`);
  }

  const details = store.getState().threadDetails;
  expect(Object.keys(details)).toHaveLength(24);
  expect(details["t-running"]).toBeDefined();
  expect(details["t-streaming"]).toBeDefined();
  // 2 pinned + 22 newest idle threads (idle-9 .. idle-30) = 24
  expect(details["idle-1"]).toBeUndefined();
  expect(details["idle-8"]).toBeUndefined();
  expect(details["idle-9"]).toBeDefined();
  expect(details["idle-30"]).toBeDefined();

  // Complete the running thread so it becomes unpinned.
  store.getState().applyNotification({
    method: "turn/completed",
    params: {
      threadId: "t-running",
      turn: { id: "t-running-turn", status: "completed" },
    },
  });

  // Push enough new idle threads to age out t-running once it is no longer running.
  for (let i = 31; i <= 60; i += 1) {
    await store.getState().selectThread(`idle-${i}`);
  }

  expect(Object.keys(store.getState().threadDetails)).toHaveLength(24);
  expect(store.getState().threadDetails["t-running"]).toBeUndefined();
  expect(store.getState().threadDetails["t-streaming"]).toBeDefined();
});

test("always pins threads with pending approvals until the approval resolves", async () => {
  const { store } = await setupLruStore();

  await store.getState().selectThread("t-approval");
  store.getState().applyNotification({
    method: "thread/approvalRequested",
    params: {
      threadId: "t-approval",
      approvalId: "appr-1",
      turnId: "t-approval-turn",
      toolId: "tool-1",
      toolName: "bash",
      reason: "Needs approval",
    },
  });

  for (let i = 1; i <= 30; i += 1) {
    await store.getState().selectThread(`idle-${i}`);
  }

  expect(Object.keys(store.getState().threadDetails)).toHaveLength(24);
  expect(store.getState().threadDetails["t-approval"]).toBeDefined();
  expect(store.getState().threadDetails["idle-7"]).toBeUndefined();
  expect(store.getState().threadDetails["idle-8"]).toBeDefined();

  // Resolving the approval unpins t-approval; next selection evicts it since it is oldest.
  store.getState().applyNotification({
    method: "thread/approvalResolved",
    params: { threadId: "t-approval", approvalId: "appr-1" },
  });
  await store.getState().selectThread("idle-31");

  expect(Object.keys(store.getState().threadDetails)).toHaveLength(24);
  expect(store.getState().threadDetails["t-approval"]).toBeUndefined();
});

test("never evicts pinned threads even when >24 threads are simultaneously running, then trims once they finish", async () => {
  const { store } = await setupLruStore();

  for (let i = 1; i <= 26; i += 1) {
    store.getState().applyNotification({
      method: "thread/started",
      params: { thread: makeThread(`run-${i}`, { running: true }) },
    });
  }

  // All 26 are running -> none can be evicted.
  expect(Object.keys(store.getState().threadDetails)).toHaveLength(26);

  // Finish the first 5 running threads.
  for (let i = 1; i <= 5; i += 1) {
    store.getState().applyNotification({
      method: "turn/completed",
      params: { threadId: `run-${i}`, turn: { id: `run-${i}-turn`, status: "completed" } },
    });
  }

  // Once unpinned, cache trims back down to 24 (keeping all 21 still-running + 3 most recent idle/active).
  expect(Object.keys(store.getState().threadDetails)).toHaveLength(24);
  for (let i = 6; i <= 26; i += 1) {
    expect(store.getState().threadDetails[`run-${i}`]).toBeDefined();
  }
});

test("evicted threads reload cleanly on demand when selected again", async () => {
  const threadsById = new Map<string, RoderThread>();
  for (let i = 1; i <= 30; i += 1) {
    threadsById.set(`t-${i}`, makeThread(`t-${i}`, { messageText: `Full transcript for t-${i}` }));
  }
  const { store, request } = await setupLruStore(threadsById);

  for (let i = 1; i <= 30; i += 1) {
    await store.getState().selectThread(`t-${i}`);
  }

  expect(store.getState().threadDetails["t-1"]).toBeUndefined();
  expect(store.getState().threads.some((t) => t.id === "t-1")).toBe(true);

  const historyCallsBefore = request.mock.calls.filter(
    ([method, params]) => method === "thread/history/read" && (params as { threadId: string }).threadId === "t-1",
  ).length;
  expect(historyCallsBefore).toBe(1);

  // Re-open the evicted thread on demand.
  await store.getState().selectThread("t-1");

  const historyCallsAfter = request.mock.calls.filter(
    ([method, params]) => method === "thread/history/read" && (params as { threadId: string }).threadId === "t-1",
  ).length;
  expect(historyCallsAfter).toBe(2);
  expect(store.getState().activeThreadId).toBe("t-1");
  expect(store.getState().threadDetails["t-1"]?.turns?.[0]?.items[0]).toMatchObject({
    id: "t-1-msg-1",
    text: "Full transcript for t-1",
  });
  expect(store.getState().threadHistoryByThread["t-1"]?.loaded).toBe(true);
  expect(Object.keys(store.getState().threadDetails)).toHaveLength(24);
});

test("goBack reloads an evicted thread on demand and preserves navigation", async () => {
  const threadsById = new Map<string, RoderThread>();
  for (let i = 1; i <= 26; i += 1) {
    threadsById.set(`t-${i}`, makeThread(`t-${i}`, { messageText: `Back transcript ${i}` }));
  }
  const { store } = await setupLruStore(threadsById);

  for (let i = 1; i <= 26; i += 1) {
    await store.getState().selectThread(`t-${i}`, { pushHistory: true });
  }
  expect(store.getState().threadDetails["t-1"]).toBeUndefined();

  // Navigate directly back to t-1 via backStack.
  store.setState({ backStack: [{ threadId: "t-1", at: Date.now() }] });
  await store.getState().goBack();

  expect(store.getState().activeThreadId).toBe("t-1");
  expect(store.getState().threadDetails["t-1"]?.turns?.[0]?.items[0]).toMatchObject({
    text: "Back transcript 1",
  });
  expect(Object.keys(store.getState().threadDetails)).toHaveLength(24);
});

test("settling running threads on engine stop trims excess cached entries back to the cap", async () => {
  const { store } = await setupLruStore();

  for (let i = 1; i <= 26; i += 1) {
    store.getState().applyNotification({
      method: "thread/started",
      params: { thread: makeThread(`run-${i}`, { running: true }) },
    });
  }
  // Complete the turns to non-inProgress items while status remains running so applyStatus unpins them cleanly.
  store.setState((state) => ({
    threadDetails: Object.fromEntries(
      Object.entries(state.threadDetails).map(([id, thread]) => [
        id,
        {
          ...thread,
          turns: thread.turns?.map((turn) => ({
            ...turn,
            status: "completed",
            items: turn.items.map((item) => ({ ...item, status: "completed" })),
          })),
        },
      ]),
    ),
  }));
  expect(Object.keys(store.getState().threadDetails)).toHaveLength(26);

  store.getState().applyStatus({ state: "stopped", binary: "test", cwd: "/workspace" });

  expect(Object.keys(store.getState().threadDetails)).toHaveLength(24);
  expect(store.getState().threadDetails[store.getState().activeThreadId]).toBeDefined();
});

test("realThreads deduplicates threads by id keeping newer updatedAt or later entry on tie", async () => {
  const { realThreads } = await import("../src/stores/roder-store/helpers");

  const result = realThreads([
    { ...makeThread("demo-welcome"), updatedAt: 9999, preview: "demo" },
    { ...makeThread("t1"), updatedAt: 100, preview: "older" },
    { ...makeThread("t2"), updatedAt: 200, preview: "first-tie" },
    { ...makeThread("t1"), updatedAt: 300, preview: "newer" },
    { ...makeThread("t2"), updatedAt: 200, preview: "second-tie" },
    { ...makeThread("t1"), updatedAt: 150, preview: "stale-later" },
  ]);

  expect(result.map((thread) => thread.id)).toEqual(["t1", "t2"]);
  expect(result[0]?.preview).toBe("newer");
  expect(result[0]?.updatedAt).toBe(300);
  expect(result[1]?.preview).toBe("second-tie");
});
