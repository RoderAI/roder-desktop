import type { Meta, StoryObj } from "@storybook/react-vite";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { BrowserPanel } from "@/components/browser-panel";
import { CanvasPanel } from "@/components/canvas-panel";
import { DesignCanvasPanel } from "@/components/design-canvas/design-canvas-panel";
import { FilePanel } from "@/components/file-panel";
import { ReviewPanel } from "@/components/review-panel";
import { SwarmPanel } from "@/components/swarm/swarm-panel";
import { TerminalPanel } from "@/components/terminal-panel";
import type { HunkRecord } from "@/types/roder";
import type { SwarmSnapshot, SwarmTabId } from "@/types/swarm";
import type { RouteReviewScope } from "@/lib/route-search";
import { noop, noopAsync, threads, workspace, workspacePath } from "./fixtures";

const meta = { title: "Desktop/Workspace panels" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function PanelFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-[28rem] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border">
      {children}
    </div>
  );
}

export const BrowserChrome: Story = {
  render: () => (
    <PanelFrame>
      <BrowserPanel onAttach={noop} />
    </PanelFrame>
  ),
};
export const Terminal: Story = {
  render: () => (
    <PanelFrame>
      <TerminalPanel cwd={workspacePath} />
    </PanelFrame>
  ),
};
export const FilesOffline: Story = {
  render: () => (
    <PanelFrame>
      <FilePanel
        workspaceId={workspace.id}
        roots={workspace.roots}
        selectedRootId={workspace.defaultRootId}
        appServerMethods={[]}
      />
    </PanelFrame>
  ),
};
export const SketchCanvas: Story = {
  render: () => (
    <PanelFrame>
      <CanvasPanel onAttach={noop} />
    </PanelFrame>
  ),
};
export const DesignCanvasOffline: Story = {
  render: () => (
    <PanelFrame>
      <DesignCanvasPanel
        workspaceId={workspace.id}
        rootId={workspace.defaultRootId}
        workspaceRootPath={workspacePath}
        appServerMethods={[]}
        onAttach={noop}
        onSendPrompt={noopAsync}
      />
    </PanelFrame>
  ),
};

const hunks: HunkRecord[] = [
  {
    id: "sample-hunk",
    threadId: threads[0].id,
    turnId: "sample-turn",
    path: "README.md",
    oldStart: 1,
    oldLines: 2,
    newStart: 1,
    newLines: 2,
    diff: [
      { kind: "context", text: "# Roder Desktop", oldLine: 1, newLine: 1 },
      { kind: "removed", text: "Desktop app for Roder.", oldLine: 2 },
      { kind: "added", text: "Desktop workbench for Roder.", newLine: 2 },
    ],
    toolCallId: "sample-edit",
    toolName: "apply_patch",
    rollback: { unavailable: { reason: "Storybook fixture" } },
    createdAt: "2026-01-01T00:00:00Z",
  },
];

function ReviewExample() {
  const [scope, setScope] = useState<RouteReviewScope>("turn");
  const [path, setPath] = useState("README.md");
  return (
    <PanelFrame>
      <ReviewPanel
        workspaceId={workspace.id}
        rootId={workspace.defaultRootId}
        threadId={threads[0].id}
        threadHunks={hunks}
        threadObservedChanges={[]}
        threadLatestTurnId="sample-turn"
        turnId="sample-turn"
        selectedPath={path}
        scope={scope}
        width={800}
        appServerMethods={[]}
        onScopeChange={setScope}
        onSelectedPathChange={setPath}
      />
    </PanelFrame>
  );
}

export const ReviewChanges: Story = { render: () => <ReviewExample /> };

const swarmNow = Date.parse("2026-11-28T21:50:00Z");

const liveSwarmSnapshot: SwarmSnapshot = {
  threadId: threads[0].id,
  title: "Desktop Swarm Panel",
  subtitle: "4 owners · 4 issues · 6 board entries",
  isLive: true,
  hasSwarmData: true,
  mode: "team",
  teamId: "team-swarm-ui",
  channels: ["protocol", "store", "ui"],
  progress: {
    toolId: "swarm-fanout-1",
    threadId: threads[0].id,
    turnId: "turn-4",
    total: 4,
    completed: 1,
    failed: 0,
    aborted: 0,
    active: true,
    updatedAt: swarmNow - 15_000,
  },
  owners: [
    {
      id: "owner-coordinator",
      handle: "coordinator",
      name: "Swarm Lead",
      role: "coordinator",
      roleLabel: "lead",
      status: "running",
      source: "team",
      teamId: "team-swarm-ui",
      memberId: "lead",
      childThreadId: threads[0].id,
      parentOwnerId: null,
      agentPath: "/root",
      taskName: "root",
      model: "claude-opus-4-5",
      elapsedMs: 195_000,
      usage: {
        promptTokens: 64_100,
        completionTokens: 5_240,
        totalTokens: 69_340,
        cachedPromptTokens: 42_000,
      },
      latestActivity: "Coordinating protocol verification and final panel integration",
      updatedAt: swarmNow - 10_000,
      issueCount: 0,
      activeIssueCount: 0,
    },
    {
      id: "owner-protocol-store",
      handle: "protocol-store",
      name: "Protocol & Store",
      role: "worker",
      roleLabel: "editor",
      status: "running",
      source: "team",
      teamId: "team-swarm-ui",
      memberId: "member-1",
      traceId: "team:team-swarm-ui:member-1",
      childThreadId: threads[1].id,
      parentOwnerId: "owner-coordinator",
      agentPath: "/root/protocol-store",
      taskName: "protocol-store",
      model: "claude-sonnet-4-5",
      lane: "editor",
      destination: {
        kind: "local_worktree",
        label: "worktree/protocol-store",
        path: `${workspacePath}/.worktrees/protocol-store`,
      },
      elapsedMs: 142_000,
      usage: {
        promptTokens: 48_200,
        completionTokens: 6_450,
        totalTokens: 54_650,
        cachedPromptTokens: 31_000,
      },
      latestActivity: "Running Vitest suite for team/read hydration and member steering",
      updatedAt: swarmNow - 12_000,
      issueCount: 1,
      activeIssueCount: 1,
      canMessage: true,
      canInterrupt: true,
      trace: {
        traceId: "orchestrator:protocol-store",
        parent: { threadId: threads[0].id, turnId: "turn-4" },
        childThreadId: threads[1].id,
        childTurnId: "turn-child-1",
        title: "Protocol & Store",
        role: "editor",
        model: "claude-sonnet-4-5",
        lane: "editor",
        status: "running",
        elapsedMs: 142_000,
        createdAt: swarmNow - 154_000,
        updatedAt: swarmNow - 12_000,
        source: "orchestrator",
        prompt: "Wire team/* IPC wrappers, Zustand SwarmStoreSlice reducers, and hydration guards.",
        output: "IPC wrappers and reducers wired; verifying external backend stubs.",
      },
    },
    {
      id: "owner-schema-verifier",
      handle: "schema-verifier",
      name: "Schema Verifier",
      role: "worker",
      roleLabel: "reviewer",
      status: "blocked",
      source: "team",
      teamId: "team-swarm-ui",
      memberId: "member-3",
      parentOwnerId: "owner-protocol-store",
      agentPath: "/root/protocol-store/schema-verifier",
      taskName: "schema-verifier",
      model: "gemini-2.5-pro",
      lane: "reviewer",
      destination: {
        kind: "remote_runner",
        label: "blaxel:ci-runner",
        providerId: "blaxel",
      },
      elapsedMs: 64_000,
      usage: {
        promptTokens: 19_400,
        completionTokens: 2_110,
        totalTokens: 21_510,
      },
      errorSummary: "Needs confirmation on external backend team/read fallback contract",
      updatedAt: swarmNow - 35_000,
      issueCount: 1,
      activeIssueCount: 1,
      canMessage: true,
      canInterrupt: true,
    },
    {
      id: "owner-board-ui",
      handle: "board-ui",
      name: "Board & Issues UI",
      role: "worker",
      roleLabel: "editor",
      status: "completed",
      source: "team",
      teamId: "team-swarm-ui",
      memberId: "member-2",
      traceId: "team:team-swarm-ui:member-2",
      childThreadId: threads[2].id,
      parentOwnerId: "owner-coordinator",
      agentPath: "/root/board-ui",
      taskName: "board-ui",
      model: "claude-sonnet-4-5",
      lane: "editor",
      destination: {
        kind: "in_process",
        label: "in-process",
      },
      elapsedMs: 96_000,
      usage: {
        promptTokens: 32_100,
        completionTokens: 4_820,
        totalTokens: 36_920,
      },
      latestActivity: "Board filters, claimable work items, and status-grouped Issues ready",
      updatedAt: swarmNow - 48_000,
      issueCount: 1,
      activeIssueCount: 0,
      canMessage: true,
      canInterrupt: false,
      trace: {
        traceId: "orchestrator:board-ui",
        parent: { threadId: threads[0].id, turnId: "turn-4" },
        childThreadId: threads[2].id,
        childTurnId: "turn-child-2",
        title: "Board & Issues UI",
        role: "editor",
        model: "claude-sonnet-4-5",
        lane: "editor",
        status: "completed",
        elapsedMs: 96_000,
        createdAt: swarmNow - 144_000,
        updatedAt: swarmNow - 48_000,
        source: "orchestrator",
        prompt: "Build SwarmBoardTab and SwarmIssuesTab with owner filters and expandable detail.",
        output: "Completed both tabs with 0 oxlint warnings and full SSR coverage.",
      },
    },
  ],
  issues: [
    {
      id: "issue-1",
      key: "#1",
      title: "Confirm external backend fallback for team/read",
      description:
        "Verify Codex and Antigravity external backend managers return `{ team: null, messages: [] }` without requiring an active sidecar.",
      status: "blocked",
      source: "board_work",
      ownerId: "owner-schema-verifier",
      ownerHandle: "schema-verifier",
      ownerName: "Schema Verifier",
      channel: "protocol",
      updatedAt: swarmNow - 35_000,
      postId: "post-4",
    },
    {
      id: "issue-2",
      key: "#2",
      title: "Wire team/* RPC hydration and member steering in roder-store",
      description:
        "Hydrate matched teams on thread selection when `appServerMethods` advertises `team/list` and `team/read`, and refresh state after message/interrupt actions.",
      status: "in_progress",
      source: "board_work",
      ownerId: "owner-protocol-store",
      ownerHandle: "protocol-store",
      ownerName: "Protocol & Store",
      channel: "store",
      childThreadId: threads[1].id,
      updatedAt: swarmNow - 18_000,
      postId: "post-2",
    },
    {
      id: "issue-3",
      key: "#3",
      title: "Add keyboard shortcut hint for Swarm panel tab cycling",
      description: "Optional polish pass once core workspace panel entry-points and Storybook stories are verified.",
      status: "open",
      source: "board_work",
      ownerId: null,
      ownerHandle: null,
      ownerName: null,
      channel: "ui",
      updatedAt: swarmNow - 62_000,
      postId: "post-5",
    },
    {
      id: "issue-4",
      key: "#4",
      title: "Implement Board feed and status-grouped Issues view",
      description:
        "Render chronological board entries with owner/channel/kind filters and collapsible status/owner issue groups.",
      evidence: "pnpm vitest run test/swarm-panel-ui.test.ts passed (14/14); oxlint --max-warnings 0 clean.",
      status: "completed",
      source: "board_work",
      ownerId: "owner-board-ui",
      ownerHandle: "board-ui",
      ownerName: "Board & Issues UI",
      channel: "ui",
      childThreadId: threads[2].id,
      updatedAt: swarmNow - 48_000,
      postId: "post-6",
    },
  ],
  board: [
    {
      id: "board-1",
      seq: 1,
      kind: "task",
      channel: "store",
      fromOwnerId: "owner-coordinator",
      fromHandle: "coordinator",
      toOwnerIds: ["owner-protocol-store"],
      toHandles: ["protocol-store"],
      text: "Wire `team/list`, `team/read`, `team/member/message`, and `team/member/interrupt` in `roder-ipc.ts` and `roder-store.ts`. Keep hydration strictly gated on `appServerMethods`.",
      timestamp: swarmNow - 180_000,
      delivered: true,
      workStatus: "claimed",
      workOwnerHandle: "protocol-store",
      postId: "post-2",
      source: "board_post",
    },
    {
      id: "board-2",
      seq: 2,
      kind: "task",
      channel: "ui",
      fromOwnerId: "owner-coordinator",
      fromHandle: "coordinator",
      toOwnerIds: ["owner-board-ui"],
      toHandles: ["board-ui"],
      text: "Build `SwarmBoardTab` and `SwarmIssuesTab` using Base UI primitives and calm workbench surfaces from `docs/design.md`.",
      timestamp: swarmNow - 165_000,
      delivered: true,
      source: "team_mailbox",
    },
    {
      id: "board-3",
      seq: 3,
      kind: "claim",
      channel: "protocol",
      fromOwnerId: "owner-protocol-store",
      fromHandle: "protocol-store",
      toOwnerIds: ["owner-schema-verifier"],
      toHandles: ["schema-verifier"],
      text: "Spun up child verifier to check `agentSwarm/*` snake_case wire payloads and external backend `team/read` stubs.",
      timestamp: swarmNow - 110_000,
      replyToId: "post-2",
      delivered: true,
      workStatus: "claimed",
      workOwnerHandle: "schema-verifier",
      postId: "post-4",
      source: "board_post",
    },
    {
      id: "board-4",
      seq: 4,
      kind: "message",
      channel: "ui",
      fromOwnerId: "owner-coordinator",
      fromHandle: "coordinator",
      toOwnerIds: [],
      toHandles: ["all"],
      text: "Open follow-up item: add keyboard shortcut hint for Swarm panel tab cycling after integration lands.",
      timestamp: swarmNow - 62_000,
      workStatus: "open",
      postId: "post-5",
      source: "board_post",
    },
    {
      id: "board-5",
      seq: 5,
      kind: "final_answer",
      channel: "ui",
      fromOwnerId: "owner-board-ui",
      fromHandle: "board-ui",
      toOwnerIds: ["owner-coordinator"],
      toHandles: ["coordinator"],
      text: "Board and Issues tabs are complete with owner chips, channel filtering, claimable work status bars, and expandable issue details.",
      timestamp: swarmNow - 48_000,
      delivered: true,
      workStatus: "completed",
      workOwnerHandle: "board-ui",
      workEvidence: "pnpm vitest run test/swarm-panel-ui.test.ts passed (14/14); oxlint --max-warnings 0 clean.",
      postId: "post-6",
      source: "board_post",
    },
    {
      id: "board-6",
      seq: 6,
      kind: "handoff",
      channel: "protocol",
      fromOwnerId: "owner-schema-verifier",
      fromHandle: "schema-verifier",
      toOwnerIds: ["owner-protocol-store", "owner-coordinator"],
      toHandles: ["protocol-store", "coordinator"],
      text: "Blocked on verifying whether `team/read` should return `team: null` on external backends before spawning the sidecar client. Waiting for confirmation.",
      timestamp: swarmNow - 35_000,
      replyToId: "post-4",
      delivered: true,
      source: "board_post",
    },
  ],
  counts: {
    ownersTotal: 4,
    ownersActive: 3,
    issuesTotal: 4,
    issuesOpen: 1,
    issuesInProgress: 1,
    issuesBlocked: 1,
    issuesCompleted: 1,
    issuesFailed: 0,
    boardTotal: 6,
    attentionCount: 2,
  },
};

const emptySwarmSnapshot: SwarmSnapshot = {
  threadId: threads[0].id,
  title: "Swarm",
  isLive: false,
  hasSwarmData: false,
  mode: "none",
  channels: [],
  owners: [],
  issues: [],
  board: [],
  progress: null,
  counts: {
    ownersTotal: 0,
    ownersActive: 0,
    issuesTotal: 0,
    issuesOpen: 0,
    issuesInProgress: 0,
    issuesBlocked: 0,
    issuesCompleted: 0,
    issuesFailed: 0,
    boardTotal: 0,
    attentionCount: 0,
  },
};

function SwarmStoryFrame({ snapshot, initialTab }: { snapshot: SwarmSnapshot; initialTab: SwarmTabId }) {
  const [router] = useState(() => {
    const root = createRootRoute({
      component: () => (
        <div className="flex h-[42rem] w-full max-w-md flex-col overflow-hidden rounded-xl border border-border bg-background">
          <SwarmPanel threadId={snapshot.threadId} initialTab={initialTab} snapshotOverride={snapshot} />
        </div>
      ),
    });
    return createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/"] }) });
  });
  return <RouterProvider router={router} />;
}

export const SwarmOverview: Story = {
  render: () => <SwarmStoryFrame snapshot={liveSwarmSnapshot} initialTab="overview" />,
};

export const SwarmBoard: Story = {
  render: () => <SwarmStoryFrame snapshot={liveSwarmSnapshot} initialTab="board" />,
};

export const SwarmIssues: Story = {
  render: () => <SwarmStoryFrame snapshot={liveSwarmSnapshot} initialTab="issues" />,
};

export const SwarmOwners: Story = {
  render: () => <SwarmStoryFrame snapshot={liveSwarmSnapshot} initialTab="owners" />,
};

export const SwarmEmpty: Story = {
  render: () => <SwarmStoryFrame snapshot={emptySwarmSnapshot} initialTab="overview" />,
};
