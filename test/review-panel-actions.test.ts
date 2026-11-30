import React, { type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { AppSidebar } from "../src/components/app-sidebar";
import { ReviewAiFindingsBanner } from "../src/components/review-panel/review-ai-findings";
import { ReviewToolbar } from "../src/components/review-panel/review-toolbar";
import {
  isVcsSyncOperationSupported,
  relativePathForFinding,
  resolveReviewCapabilities,
  stripReviewPriorityPrefix,
} from "../src/components/review-panel/review-types";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search: _search, ...props }: ComponentProps<"a"> & { to: string; search?: unknown }) =>
    React.createElement("a", { ...props, href: to }),
}));

vi.mock("../src/stores/roder-store", () => ({
  useRoderStore: (
    selector: (state: {
      workspaces: [];
      subagentTracesByThread: Record<string, never>;
      pendingWaitRequestsByThread: Record<string, never>;
      unreadFinishedThreads: Record<string, never>;
    }) => unknown,
  ) =>
    selector({
      workspaces: [],
      subagentTracesByThread: {},
      pendingWaitRequestsByThread: {},
      unreadFinishedThreads: {},
    }),
}));

vi.mock("../src/components/sidebar-update-button", () => ({
  SidebarUpdateButton: () => React.createElement("button", { type: "button" }, "Update"),
}));

type RoderRequest = (method: string, params?: Record<string, unknown>) => Promise<unknown>;

async function loadRoderIpc(request: RoderRequest) {
  vi.resetModules();
  globalThis.window = {
    roderDesktop: {
      request,
      onNotification: () => () => undefined,
      onStderr: () => () => undefined,
    },
  } as unknown as Window & typeof globalThis;
  return (await import("../src/lib/roder-ipc")).roderIpc;
}

describe("Review & VCS IPC wrappers", () => {
  test("send exact camelCase review/* and vcs/* wire payloads", async () => {
    const calls: Array<{ method: string; params: unknown }> = [];
    const roderIpc = await loadRoderIpc(async (method, params) => {
      calls.push({ method, params });
      return {};
    });

    await roderIpc.startReview({
      threadId: "thread-1",
      target: { kind: "uncommittedChanges" },
      delivery: "inline",
    });
    await roderIpc.listReviewPublishers();
    await roderIpc.publishReview({
      reviewId: "rev-1",
      publisherId: "github",
      findingIndexes: [0, 2],
      destination: { publisherId: "github", target: "acme/app#42" },
      dryRun: true,
    });
    await roderIpc.vcsStatus({ workspaceId: "ws-1", id: "root-1" });
    await roderIpc.listVcsLines({ workspaceId: "ws-1", id: "root-1" });
    await roderIpc.switchVcsLine({ workspaceId: "ws-1", id: "root-1" }, "refs/heads/main");
    await roderIpc.syncVcs({ workspaceId: "ws-1", id: "root-1" }, "pull");

    expect(JSON.parse(JSON.stringify(calls))).toEqual([
      {
        method: "review/start",
        params: { threadId: "thread-1", target: { kind: "uncommittedChanges" }, delivery: "inline" },
      },
      { method: "review/publishers/list", params: {} },
      {
        method: "review/publish",
        params: {
          reviewId: "rev-1",
          publisherId: "github",
          findingIndexes: [0, 2],
          destination: { publisherId: "github", target: "acme/app#42" },
          dryRun: true,
        },
      },
      { method: "vcs/status", params: { workspaceId: "ws-1", rootId: "root-1" } },
      { method: "vcs/lines/list", params: { workspaceId: "ws-1", rootId: "root-1" } },
      { method: "vcs/lines/switch", params: { workspaceId: "ws-1", rootId: "root-1", lineId: "refs/heads/main" } },
      { method: "vcs/sync", params: { workspaceId: "ws-1", rootId: "root-1", operation: "pull" } },
    ]);
  });
});

describe("Review helpers and toolbar/findings UI", () => {
  test("resolves capabilities, sync operation support, priority tags, and relative paths", () => {
    const caps = resolveReviewCapabilities({
      threadId: "thread-1",
      workspaceId: "ws-1",
      rootId: "root-1",
      appServerMethods: ["review/start", "vcs/status", "vcs/sync"],
    });
    expect(caps.canStartReview).toBe(true);
    expect(caps.canPublishReview).toBe(false);
    expect(caps.canVcsStatus).toBe(true);
    expect(caps.canVcsLines).toBe(false);
    expect(caps.canVcsSync).toBe(true);

    expect(
      isVcsSyncOperationSupported(
        {
          provider: { id: "git", displayName: "Git" },
          workspace: { root: "/repo" },
          changedFileCount: 1,
          capabilities: {
            operations: [
              { operation: "sync_fetch", state: "supported" },
              { operation: "sync_push", state: "unsupported" },
            ],
          },
        },
        "push",
      ),
    ).toBe(false);
    expect(isVcsSyncOperationSupported(null, "fetch")).toBe(true);

    expect(stripReviewPriorityPrefix("[P1] Guard null divisor")).toBe("Guard null divisor");
    expect(stripReviewPriorityPrefix("[p0]  Fix leak")).toBe("Fix leak");
    expect(stripReviewPriorityPrefix("Normal title")).toBe("Normal title");
    expect(relativePathForFinding("/repo/src/app.ts", "/repo")).toBe("src/app.ts");
  });

  test("ReviewToolbar renders branch switcher, sync, AI review, and disables Publish until review + publisher exist", () => {
    const baseProps = {
      fileTreeId: "tree-1",
      fileTreeVisible: false,
      fileTreeToggleLabel: "Show changed files",
      scope: "branch" as const,
      branchAreaFilter: "all" as const,
      effectiveTurnId: "turn-1",
      branchReviewAvailable: true,
      capabilities: resolveReviewCapabilities({
        threadId: "thread-1",
        workspaceId: "ws-1",
        rootId: "root-1",
        appServerMethods: [],
      }),
      vcsStatus: {
        provider: { id: "git", displayName: "Git" },
        workspace: { root: "/repo" },
        activeLine: { id: "main", name: "main", kind: "branch" },
        changedFileCount: 2,
      },
      vcsLines: [
        { id: "main", name: "main", kind: "branch" },
        { id: "feat/review", name: "feat/review", kind: "branch" },
      ],
      vcsLoading: false,
      vcsBusy: false,
      aiReviewRunning: false,
      activeReview: null,
      publishers: [],
      publishingReview: false,
      creatingCheckpoint: false,
      restoringCheckpoint: false,
      reviewFileCount: 2,
      lastCheckpoint: null,
      diffsCollapsed: false,
      diffViewMode: "split" as const,
      showWhitespace: true,
      onToggleFileTree: () => undefined,
      onSelectScope: () => undefined,
      onSelectBranchArea: () => undefined,
      onOpenVcsLines: () => undefined,
      onSwitchVcsLine: () => undefined,
      onSyncVcs: () => undefined,
      onStartAiReview: () => undefined,
      onOpenPublishReview: () => undefined,
      onOpenCheckpoint: () => undefined,
      onOpenRestore: () => undefined,
      onCollapsedChange: () => undefined,
      onDiffViewModeChange: () => undefined,
      onRefresh: () => undefined,
      onShowWhitespaceChange: () => undefined,
    };

    const withoutReviewHtml = renderToStaticMarkup(React.createElement(ReviewToolbar, baseProps));
    expect(withoutReviewHtml).toContain("main");
    expect(withoutReviewHtml).toContain("Sync");
    expect(withoutReviewHtml).toContain("AI Review");
    expect(withoutReviewHtml).not.toContain(">Publish<");

    const withReviewAndPublisherHtml = renderToStaticMarkup(
      React.createElement(ReviewToolbar, {
        ...baseProps,
        activeReview: {
          reviewId: "rev-1",
          reviewThreadId: "rev-thread-1",
          turnId: "turn-2",
          output: { findings: [] },
          published: null,
        },
        publishers: [
          {
            id: "github",
            displayName: "GitHub PR",
            capabilities: { inlineComments: true, summaryBody: true, autodetectDestination: true, dryRun: true },
          },
        ],
      }),
    );
    expect(withReviewAndPublisherHtml).toContain(">Publish<");
  });

  test("ReviewAiFindingsBanner renders findings with stripped priority tags and relative paths", () => {
    const html = renderToStaticMarkup(
      React.createElement(ReviewAiFindingsBanner, {
        review: {
          reviewId: "rev-1",
          reviewThreadId: "rev-thread-1",
          turnId: "turn-2",
          output: {
            overallCorrectness: "needs_attention",
            overallExplanation: "Found 1 potential bug.",
            findings: [
              {
                title: "[P1] Missing null guard",
                body: "Check input before dereferencing.",
                priority: "p1",
                codeLocation: {
                  absoluteFilePath: "/repo/src/lib/math.ts",
                  lineRange: { start: 12, end: 15 },
                },
              },
            ],
          },
          published: null,
        },
        running: false,
        publishers: [],
        publishing: false,
        repositoryRoot: "/repo",
        onSelectPath: () => undefined,
        onOpenPublish: () => undefined,
        onDismiss: () => undefined,
      }),
    );

    expect(html).toContain("AI Review · 1 finding");
    expect(html).toContain("Missing null guard");
    expect(html).not.toContain("[P1] Missing null guard");
    expect(html).toContain("src/lib/math.ts:L12–15");
  });
});

describe("AppSidebar /roders empty state deduplication", () => {
  test("suppresses the redundant Roders empty subtitle when already on /roders", () => {
    const noop = () => undefined;
    const baseProps = {
      roderAgentsState: { roderAgents: [], error: null, loading: false, refresh: async () => undefined },
      threads: [],
      activeThreadId: "",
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
    };

    const chatHtml = renderToStaticMarkup(React.createElement(AppSidebar, { ...baseProps, activeView: "chat" }));
    expect(chatHtml).toContain("No Roders yet. Use + to add one.");

    const rodersHtml = renderToStaticMarkup(React.createElement(AppSidebar, { ...baseProps, activeView: "roders" }));
    expect(rodersHtml).not.toContain("No Roders yet. Use + to add one.");
  });
});
