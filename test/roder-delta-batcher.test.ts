import { afterEach, expect, test, vi } from "vitest";
import { createRoderDeltaBatcher, isBatchableDeltaNotification } from "../src/stores/roder-delta-batcher";
import type { RoderNotification, RoderThread } from "../src/types/roder";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function agentDelta(
  text: string,
  options: { threadId?: string; turnId?: string; itemId?: string; seq?: number; phase?: string } = {},
): RoderNotification {
  const { threadId = "thread-1", turnId = "turn-1", itemId = "msg-1", seq = 1, phase } = options;
  return {
    method: "item/agentMessage/delta",
    params: {
      seq,
      eventId: `evt-${seq}`,
      threadId,
      turnId,
      timestamp: "2026-11-30T00:00:00Z",
      event: {
        type: "itemDelta",
        itemId,
        delta: {
          type: "agentMessageText",
          delta: text,
          ...(phase ? { phase } : {}),
        },
      },
    },
  };
}

function flatDelta(method: string, delta: string, itemId = "item-1"): RoderNotification {
  return {
    method,
    params: { threadId: "thread-1", turnId: "turn-1", itemId, delta },
  };
}

test("classifies streaming delta notifications vs non-delta lifecycle notifications", () => {
  expect(isBatchableDeltaNotification(agentDelta("hi"))).toBe(true);
  expect(isBatchableDeltaNotification(flatDelta("item/reasoning/delta", "think"))).toBe(true);
  expect(isBatchableDeltaNotification(flatDelta("item/reasoning/textDelta", "think"))).toBe(true);
  expect(isBatchableDeltaNotification(flatDelta("item/reasoning/summaryTextDelta", "sum"))).toBe(true);
  expect(isBatchableDeltaNotification(flatDelta("item/commandExecution/outputDelta", "stdout"))).toBe(true);

  expect(isBatchableDeltaNotification({ method: "item/started", params: {} })).toBe(false);
  expect(isBatchableDeltaNotification({ method: "item/completed", params: {} })).toBe(false);
  expect(isBatchableDeltaNotification({ method: "turn/completed", params: {} })).toBe(false);
  expect(isBatchableDeltaNotification({ method: "thread/status/changed", params: {} })).toBe(false);
});

test("batches and coalesces rapid deltas into a single animation frame flush", () => {
  const scheduled: Array<() => void> = [];
  const flushes: RoderNotification[][] = [];
  const batcher = createRoderDeltaBatcher({
    onFlush: (batch) => flushes.push(batch),
    scheduler: {
      schedule: (callback) => {
        scheduled.push(callback);
        return () => {
          const index = scheduled.indexOf(callback);
          if (index !== -1) scheduled.splice(index, 1);
        };
      },
    },
  });

  expect(batcher.push(agentDelta("Hello", { seq: 1 }))).toBe(true);
  expect(batcher.push(agentDelta(", ", { seq: 2 }))).toBe(true);
  expect(batcher.push(agentDelta("world!", { seq: 3 }))).toBe(true);
  expect(scheduled).toHaveLength(1);
  expect(flushes).toHaveLength(0);
  expect(batcher.pendingCount()).toBe(1);

  // Trigger the animation frame.
  scheduled.shift()?.();
  expect(flushes).toHaveLength(1);
  expect(flushes[0]).toHaveLength(1);
  expect(flushes[0][0]).toMatchObject({
    method: "item/agentMessage/delta",
    params: {
      seq: 3,
      event: {
        type: "itemDelta",
        itemId: "msg-1",
        delta: { type: "agentMessageText", delta: "Hello, world!" },
      },
    },
  });
  expect(batcher.pendingCount()).toBe(0);
});

test("uses a 16ms timer fallback in Node when requestAnimationFrame is absent", async () => {
  vi.useFakeTimers();
  const flushes: RoderNotification[][] = [];
  const batcher = createRoderDeltaBatcher({
    onFlush: (batch) => flushes.push(batch),
  });

  batcher.push(flatDelta("item/commandExecution/outputDelta", "line 1\n"));
  batcher.push(flatDelta("item/commandExecution/outputDelta", "line 2\n"));
  batcher.push(flatDelta("item/reasoning/delta", "analyzing..."));

  await vi.advanceTimersByTimeAsync(15);
  expect(flushes).toHaveLength(0);

  await vi.advanceTimersByTimeAsync(1);
  expect(flushes).toHaveLength(1);
  expect(flushes[0]).toEqual([
    flatDelta("item/commandExecution/outputDelta", "line 1\nline 2\n"),
    flatDelta("item/reasoning/delta", "analyzing..."),
  ]);
});

test("flushes synchronously before item/completed, turn/completed, thread/status/changed, or any non-delta notification", async () => {
  vi.useFakeTimers();
  const events: string[] = [];
  const batcher = createRoderDeltaBatcher({
    onFlush: (batch) => {
      for (const item of batch) {
        const params = item.params as { delta?: string; event?: { delta?: { delta?: string } } };
        events.push(`delta:${params.event?.delta?.delta ?? params.delta}`);
      }
    },
  });

  function dispatch(notification: RoderNotification): void {
    if (!batcher.push(notification)) {
      events.push(`direct:${notification.method}`);
    }
  }

  dispatch(agentDelta("part-1 ", { seq: 1 }));
  dispatch(agentDelta("part-2", { seq: 2 }));
  dispatch({ method: "item/completed", params: {} });

  dispatch(flatDelta("item/reasoning/delta", "r1"));
  dispatch({ method: "turn/completed", params: {} });

  dispatch(flatDelta("item/commandExecution/outputDelta", "out"));
  dispatch({ method: "thread/status/changed", params: {} });

  // Everything must already be flushed synchronously in exact causal order.
  expect(events).toEqual([
    "delta:part-1 part-2",
    "direct:item/completed",
    "delta:r1",
    "direct:turn/completed",
    "delta:out",
    "direct:thread/status/changed",
  ]);

  // Advancing timers must not cause duplicate flushes.
  await vi.advanceTimersByTimeAsync(100);
  expect(events).toHaveLength(6);
});

test("preserves ordering across distinct items and phases within one frame batch", () => {
  const flushes: RoderNotification[][] = [];
  const batcher = createRoderDeltaBatcher({
    onFlush: (batch) => flushes.push(batch),
  });

  batcher.push(agentDelta("a", { itemId: "msg-1", phase: "commentary", seq: 1 }));
  batcher.push(agentDelta("b", { itemId: "msg-1", phase: "commentary", seq: 2 }));
  batcher.push(agentDelta("c", { itemId: "msg-2", phase: "final_answer", seq: 3 }));
  batcher.push(agentDelta("d", { itemId: "msg-1", phase: "commentary", seq: 4 }));
  batcher.flush();

  expect(flushes).toHaveLength(1);
  expect(flushes[0]).toHaveLength(3);
  expect((flushes[0][0].params as { event: { delta: { delta: string } } }).event.delta.delta).toBe("ab");
  expect((flushes[0][1].params as { event: { delta: { delta: string } } }).event.delta.delta).toBe("c");
  expect((flushes[0][2].params as { event: { delta: { delta: string } } }).event.delta.delta).toBe("d");
});

test("useRoderStore batches rapid streaming deltas into one update and flushes before completion", async () => {
  vi.useFakeTimers();
  vi.resetModules();

  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  globalThis.window = {
    localStorage: storage,
    roderDesktop: { request: vi.fn<() => Promise<unknown>>(async () => ({})) },
  } as unknown as Window & typeof globalThis;

  const { useRoderStore } = await import("../src/stores/roder-store");
  const initialThread: RoderThread = {
    id: "thread-1",
    cwd: "/workspace",
    preview: "Streaming test",
    model: "gpt-5",
    modelProvider: "openai",
    createdAt: 1,
    updatedAt: 1,
    status: { type: "running", activeTurnId: "turn-1", activeFlags: [] },
    turns: [
      {
        id: "turn-1",
        status: "inProgress",
        itemsView: "default",
        items: [{ id: "msg-1", type: "agentMessage", text: "", status: "inProgress" }],
      },
    ],
  };
  useRoderStore.setState({
    activeThreadId: "thread-1",
    threads: [{ ...initialThread, turns: undefined }],
    threadDetails: { "thread-1": initialThread },
  });

  let storeUpdates = 0;
  const unsubscribe = useRoderStore.subscribe(() => {
    storeUpdates += 1;
  });

  for (let index = 0; index < 20; index += 1) {
    useRoderStore.getState().applyNotification(agentDelta(`tok${index} `, { seq: index + 1 }));
  }

  // No store updates yet before the frame flush.
  expect(storeUpdates).toBe(0);

  await vi.advanceTimersByTimeAsync(16);
  expect(storeUpdates).toBe(1);
  expect(useRoderStore.getState().threadDetails["thread-1"].turns?.[0].items[0]).toMatchObject({
    text: Array.from({ length: 20 }, (_, index) => `tok${index} `).join(""),
  });

  // Another delta followed immediately by turn/completed flushes synchronously before completion.
  useRoderStore.getState().applyNotification(agentDelta("done!", { seq: 21 }));
  useRoderStore.getState().applyNotification({
    method: "turn/completed",
    params: { threadId: "thread-1", turn: { id: "turn-1", status: "completed" } },
  });

  const finalThread = useRoderStore.getState().threadDetails["thread-1"];
  expect(finalThread.status.type).toBe("idle");
  expect(finalThread.turns?.[0].items[0]).toMatchObject({
    text: `${Array.from({ length: 20 }, (_, index) => `tok${index} `).join("")}done!`,
  });

  unsubscribe();
});
