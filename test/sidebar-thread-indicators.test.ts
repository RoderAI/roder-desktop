import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  clearThreadUnreadFinished,
  markThreadUnreadFinished,
  threadNotificationDot,
  viewedThreadIdForPathname,
} from "../src/lib/sidebar-thread-indicators";
import type { PendingWaitRequestsByThread, RoderThread, SubagentTraceView } from "../src/types/roder";

function makeThread(overrides: Partial<RoderThread> = {}): RoderThread {
  return {
    id: "thread-1",
    name: "Test thread",
    preview: "Test thread",
    cwd: "/workspace/app",
    updatedAt: 100,
    turns: [],
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    ...overrides,
  };
}

describe("sidebar thread indicator helpers", () => {
  test("returns attention for approval, userInput, and planExit wait requests even while running", () => {
    const running = makeThread({
      id: "t-1",
      status: { type: "running", activeTurnId: "turn-1", activeFlags: [] },
    });

    const approvalPending: PendingWaitRequestsByThread = {
      "t-1": [
        {
          kind: "approval",
          id: "apr-1",
          approvalId: "apr-1",
          threadId: "t-1",
          turnId: "turn-1",
          toolId: "tool-1",
          toolName: "shell",
          reason: "Run command",
        },
      ],
    };
    const questionPending: PendingWaitRequestsByThread = {
      "t-1": [
        {
          kind: "userInput",
          id: "q-1",
          requestId: "q-1",
          threadId: "t-1",
          turnId: "turn-1",
          questions: [{ id: "q1", question: "Continue?", options: [] }],
        },
      ],
    };
    const planPending: PendingWaitRequestsByThread = {
      "t-1": [
        {
          kind: "planExit",
          id: "p-1",
          requestId: "p-1",
          threadId: "t-1",
          turnId: "turn-1",
          targetMode: "default",
          planSummary: "Proceed",
        },
      ],
    };

    expect(threadNotificationDot({ thread: running, pendingWaitRequestsByThread: approvalPending })).toBe("attention");
    expect(threadNotificationDot({ thread: running, pendingWaitRequestsByThread: questionPending })).toBe("attention");
    expect(threadNotificationDot({ thread: running, pendingWaitRequestsByThread: planPending })).toBe("attention");
  });

  test("returns attention for activeFlags and waiting subagent traces", () => {
    const flagged = makeThread({
      id: "t-flag",
      status: { type: "running", activeTurnId: "turn-1", activeFlags: ["userInputRequired"] },
    });
    expect(threadNotificationDot({ thread: flagged })).toBe("attention");

    const subagentTrace = { status: "waiting_for_approval" } as SubagentTraceView;
    const withWaitingSubagent = makeThread({ id: "t-sub" });
    expect(
      threadNotificationDot({
        thread: withWaitingSubagent,
        subagentTracesByThread: { "t-sub": [subagentTrace] },
      }),
    ).toBe("attention");
  });

  test("returns finished for unread idle threads and null while running without attention", () => {
    const idle = makeThread({ id: "t-done" });
    const running = makeThread({
      id: "t-done",
      status: { type: "running", activeTurnId: "turn-2", activeFlags: [] },
    });
    const unread = markThreadUnreadFinished({}, "t-done");

    expect(threadNotificationDot({ thread: idle, unreadFinishedThreads: unread })).toBe("finished");
    expect(threadNotificationDot({ thread: running, unreadFinishedThreads: unread })).toBeNull();
    expect(
      threadNotificationDot({ thread: idle, unreadFinishedThreads: clearThreadUnreadFinished(unread, "t-done") }),
    ).toBeNull();
  });

  test("extracts viewed thread ID only from /threads/$threadId paths", () => {
    expect(viewedThreadIdForPathname("/threads/thread-1")).toBe("thread-1");
    expect(viewedThreadIdForPathname("/threads/antigravity%3Aag-1")).toBe("antigravity:ag-1");
    expect(viewedThreadIdForPathname("/threads")).toBe("");
    expect(viewedThreadIdForPathname("/new")).toBe("");
    expect(viewedThreadIdForPathname("/settings/providers")).toBe("");
    expect(viewedThreadIdForPathname("/plugins/explore")).toBe("");
    expect(viewedThreadIdForPathname("/issues")).toBe("");
  });
});

describe("roder store unread finished tracking", () => {
  beforeEach(() => {
    const storage = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
        clear: () => storage.clear(),
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        roderDesktop: {
          request: vi.fn<() => Promise<{ thread: RoderThread }>>(async () => ({ thread: makeThread({ id: "t-bg" }) })),
        },
      },
    });
  });

  test("marks background threads unread on turn/completed and clears when checked in or restarted", async () => {
    vi.resetModules();
    const { useRoderStore } = await import("../src/stores/roder-store");
    const active = makeThread({
      id: "t-active",
      status: { type: "running", activeTurnId: "turn-a", activeFlags: [] },
    });
    const bg = makeThread({
      id: "t-bg",
      status: { type: "running", activeTurnId: "turn-b", activeFlags: [] },
    });

    useRoderStore.setState({
      threads: [active, bg],
      activeThreadId: "t-active",
      viewingThreadId: "t-active",
      unreadFinishedThreads: {},
      pendingWaitRequestsByThread: {},
    });

    // Active visible thread finishes -> already checked in, no unread dot.
    useRoderStore.getState().applyNotification({
      method: "turn/completed",
      params: { threadId: "t-active", turn: { id: "turn-a", status: "completed" } },
    });
    expect(useRoderStore.getState().unreadFinishedThreads["t-active"]).toBeUndefined();

    // Background thread finishes -> marked unread.
    useRoderStore.getState().applyNotification({
      method: "turn/completed",
      params: { threadId: "t-bg", turn: { id: "turn-b", status: "completed" } },
    });
    expect(useRoderStore.getState().unreadFinishedThreads["t-bg"]).toBe(true);

    // Checking in via setViewingThreadId clears unread.
    useRoderStore.getState().setViewingThreadId("t-bg");
    expect(useRoderStore.getState().unreadFinishedThreads["t-bg"]).toBeUndefined();

    // Leaving chat view (e.g. Settings) means activeThreadId finishing marks it unread.
    useRoderStore.setState({
      threads: [makeThread({ id: "t-active", status: { type: "running", activeTurnId: "turn-a2", activeFlags: [] } })],
      activeThreadId: "t-active",
      viewingThreadId: "",
      unreadFinishedThreads: {},
      threadHistoryByThread: {
        "t-active": {
          loaded: true,
          loading: false,
          loadingOlder: false,
          hasMore: false,
          nextCursor: null,
          error: null,
          requestId: 1,
        },
      },
    });
    useRoderStore.getState().applyNotification({
      method: "thread/status/changed",
      params: { threadId: "t-active", status: { type: "idle", activeTurnId: null, activeFlags: [] } },
    });
    expect(useRoderStore.getState().unreadFinishedThreads["t-active"]).toBe(true);

    // Clicking the already-loaded active thread still clears unread.
    await useRoderStore.getState().selectThread("t-active", { pushHistory: false });
    expect(useRoderStore.getState().unreadFinishedThreads["t-active"]).toBeUndefined();

    // New turn starting clears unread too.
    useRoderStore.setState({ unreadFinishedThreads: { "t-bg": true } });
    useRoderStore.getState().applyNotification({
      method: "turn/started",
      params: { threadId: "t-bg", turn: { id: "turn-b2" } },
    });
    expect(useRoderStore.getState().unreadFinishedThreads["t-bg"]).toBeUndefined();
  });
});

describe("AppSidebar notification dots", () => {
  test("renders orange attention dot and blue finished dot in sidebar and Roder rows", async () => {
    vi.resetModules();
    vi.doMock("@tanstack/react-router", () => ({
      Link: ({ to, search: _search, ...props }: ComponentProps<"a"> & { to: string; search?: unknown }) =>
        createElement("a", { ...props, href: to }),
    }));
    vi.doMock("../src/components/sidebar-update-button", () => ({
      SidebarUpdateButton: () => createElement("button", { type: "button" }, "Update"),
    }));

    const storeState = {
      workspaces: [],
      subagentTracesByThread: {},
      unreadFinishedThreads: { "t-finished": true as const, "t-pa-finished": true as const },
      pendingWaitRequestsByThread: {
        "t-question": [
          {
            kind: "userInput" as const,
            id: "q-1",
            requestId: "q-1",
            threadId: "t-question",
            turnId: "turn-2",
            questions: [{ id: "q1", question: "Pick one", options: [] }],
          },
        ],
      },
    };
    vi.doMock("@/stores/roder-store", () => ({
      useRoderStore: (selector: (state: typeof storeState) => unknown) => selector(storeState),
    }));

    const { AppSidebar } = await import("@/components/app-sidebar");

    const finishedThread = makeThread({ id: "t-finished", name: "Finished task" });
    const approvalThread = makeThread({
      id: "t-approval",
      name: "Needs approval",
      status: { type: "running", activeTurnId: "turn-1", activeFlags: ["approvalRequired"] },
    });
    const questionThread = makeThread({
      id: "t-question",
      name: "Asking question",
      status: { type: "running", activeTurnId: "turn-2", activeFlags: [] },
    });
    const runningThread = makeThread({
      id: "t-running",
      name: "Still working",
      status: { type: "running", activeTurnId: "turn-3", activeFlags: [] },
    });
    const persistentAgentThread = makeThread({ id: "t-pa-finished", name: "Nightly monitor" });

    const noop = vi.fn<() => void>();
    const html = renderToStaticMarkup(
      createElement(AppSidebar, {
        roderAgentsState: {
          roderAgents: [
            {
              id: "pa-1",
              name: "Monitor",
              mission: "Watch CI",
              workspaceId: "ws-1",
              threadId: "t-pa-finished",
              enabled: true,
              createdAt: 1,
              updatedAt: 1,
            },
          ],
          error: null,
          loading: false,
          refresh: async () => undefined,
        },
        threads: [finishedThread, approvalThread, questionThread, runningThread, persistentAgentThread],
        activeThreadId: "t-running",
        activeView: "chat",
        hasMoreThreads: false,
        loadingMoreThreads: false,
        reserveTitlebarSpace: false,
        onSelectThread: noop,
        onArchiveThread: noop,
        onLoadMoreThreads: noop,
        onNewProject: noop,
        onNewThread: noop,
        onNewThreadInFolder: noop,
        onOpenPlugins: noop,
        onOpenSettings: noop,
      }),
    );

    expect(html).toContain('data-thread-dot="finished"');
    expect(html).toContain("bg-blue-500");
    expect(html).toContain('data-thread-dot="attention"');
    expect(html).toContain("bg-orange-500");
    expect(html).toContain('aria-label="Turn running"');
    expect(html.match(/data-thread-dot="attention"/gu)?.length).toBe(2);
    expect(html.match(/data-thread-dot="finished"/gu)?.length).toBe(2);
  });
});
