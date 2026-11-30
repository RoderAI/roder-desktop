import React, { type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { SwarmBoardTab } from "../src/components/swarm/swarm-board-tab";
import { SwarmIssuesTab } from "../src/components/swarm/swarm-issues-tab";
import { SwarmPanel } from "../src/components/swarm/swarm-panel";
import { firstLineTitle } from "../src/lib/swarm-parsers";
import type { SwarmSnapshot } from "../src/types/swarm";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    search: _search,
    ...props
  }: ComponentProps<"a"> & { to: string; params?: { threadId?: string }; search?: unknown }) =>
    React.createElement("a", {
      ...props,
      href: params?.threadId ? to.replace("$threadId", params.threadId) : to,
    }),
}));

const BASE_TIME = Date.UTC(2026, 10, 29, 14, 30, 0);

function makeEmptySnapshot(): SwarmSnapshot {
  return {
    threadId: "thread-empty",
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
}

function makeLiveTeamSnapshot(): SwarmSnapshot {
  const longFinalReport = [
    "Completed full parser verification across every protocol frame variant.",
    "",
    "- Verified snake_case and camelCase event payloads for agentSwarm/progress.",
    "- Confirmed deduplication of board_post work items across lead and child threads.",
    "- Checked reply threading via reply_to links and channel normalization.",
    "- Re-ran the full unit test suite and strict TypeScript check with zero errors.",
    "- Validated fallback behavior when team/list is omitted on external backends.",
    "- Ready for coordinator sign-off and final integration.",
  ].join("\n");

  return {
    threadId: "thread-lead",
    title: "Swarm UI Delivery",
    subtitle: "Native team · 3 owners",
    isLive: true,
    hasSwarmData: true,
    mode: "team",
    teamId: "team-1",
    channels: ["main", "parser"],
    owners: [
      {
        id: "owner-coord",
        handle: "coordinator",
        name: "Coordinator",
        role: "coordinator",
        roleLabel: "Team lead",
        status: "running",
        source: "team",
        teamId: "team-1",
        memberId: "member-lead",
        model: "claude-sonnet-4",
        updatedAt: BASE_TIME,
        issueCount: 0,
        activeIssueCount: 0,
      },
      {
        id: "owner-parser",
        handle: "parser",
        name: "Parser Worker",
        role: "worker",
        roleLabel: "Teammate",
        status: "running",
        source: "team",
        teamId: "team-1",
        memberId: "member-parser",
        childThreadId: "thread-parser",
        parentOwnerId: "owner-coord",
        agentPath: "/root/parser",
        model: "gpt-5.4",
        lane: "default",
        destination: { kind: "local", label: "Local worktree" },
        elapsedMs: 14_200,
        usage: { promptTokens: 4000, completionTokens: 1200, totalTokens: 5200 },
        latestActivity: "Streaming parser state reducer updates",
        updatedAt: BASE_TIME + 10_000,
        issueCount: 1,
        activeIssueCount: 1,
        canMessage: true,
        canInterrupt: true,
      },
      {
        id: "owner-verifier",
        handle: "verifier",
        name: "Test Verifier",
        role: "worker",
        roleLabel: "Teammate",
        status: "completed",
        source: "team",
        teamId: "team-1",
        memberId: "member-verifier",
        childThreadId: "thread-verifier",
        parentOwnerId: "owner-parser",
        agentPath: "/root/parser/verifier",
        model: "gemini-2.5-pro",
        elapsedMs: 6500,
        updatedAt: BASE_TIME + 20_000,
        issueCount: 1,
        activeIssueCount: 0,
      },
    ],
    issues: [
      {
        id: "issue-1",
        key: "#1",
        title: "Normalize board work items",
        description: "Deduplicate `BoardPost` updates across lead and teammate histories.",
        status: "in_progress",
        source: "board_work",
        ownerId: "owner-parser",
        ownerHandle: "parser",
        ownerName: "Parser Worker",
        channel: "parser",
        childThreadId: "thread-parser",
        updatedAt: BASE_TIME + 12_000,
        postId: "post-2",
      },
      {
        id: "issue-2",
        key: "#2",
        title: "Audit empty channel fallback",
        status: "open",
        source: "board_work",
        ownerId: null,
        ownerHandle: null,
        ownerName: null,
        channel: "main",
        updatedAt: BASE_TIME + 15_000,
      },
      {
        id: "issue-3",
        key: "#3",
        title: "Verify selector snapshots",
        evidence: "vitest: 24/24 passing",
        status: "completed",
        source: "team_task",
        ownerId: "owner-verifier",
        ownerHandle: "verifier",
        ownerName: "Test Verifier",
        channel: "parser",
        childThreadId: "thread-verifier",
        updatedAt: BASE_TIME + 22_000,
      },
    ],
    board: [
      {
        id: "board-1",
        seq: 1,
        kind: "task",
        channel: "main",
        fromOwnerId: "owner-coord",
        fromHandle: "coordinator",
        toOwnerIds: ["owner-parser"],
        toHandles: ["parser"],
        text: "Own board post normalization and wire selector snapshots.",
        timestamp: BASE_TIME,
        source: "team_mailbox",
      },
      {
        id: "board-2",
        seq: 2,
        kind: "claim",
        channel: "parser",
        fromOwnerId: "owner-parser",
        fromHandle: "parser",
        toOwnerIds: ["owner-coord"],
        toHandles: ["coordinator"],
        text: "Claimed board work normalization in #parser.",
        timestamp: BASE_TIME + 8_000,
        workStatus: "claimed",
        workOwnerHandle: "parser",
        postId: "post-2",
        source: "board_post",
      },
      {
        id: "board-2b",
        seq: 3,
        kind: "task",
        channel: "main",
        fromOwnerId: "owner-coord",
        fromHandle: "coordinator",
        toOwnerIds: [],
        toHandles: ["all"],
        text: "Audit empty channel fallback behavior.",
        timestamp: BASE_TIME + 15_000,
        workStatus: "open",
        postId: "post-2b",
        source: "board_post",
      },
      {
        id: "board-3",
        seq: 4,
        kind: "final_answer",
        channel: "parser",
        fromOwnerId: "owner-verifier",
        fromHandle: "verifier",
        toOwnerIds: ["owner-coord"],
        toHandles: ["coordinator"],
        text: longFinalReport,
        timestamp: BASE_TIME + 20_000,
        replyToId: "post-2",
        workStatus: "completed",
        workOwnerHandle: "verifier",
        workEvidence: "vitest: 24/24 passing",
        postId: "post-3",
        source: "board_post",
      },
      {
        id: "board-4",
        seq: 5,
        kind: "lifecycle",
        fromOwnerId: "owner-parser",
        fromHandle: "parser",
        toOwnerIds: [],
        toHandles: [],
        text: "Quiet heartbeat lifecycle notice",
        timestamp: BASE_TIME + 25_000,
        source: "lifecycle",
      },
    ],
    progress: null,
    counts: {
      ownersTotal: 3,
      ownersActive: 2,
      issuesTotal: 3,
      issuesOpen: 1,
      issuesInProgress: 1,
      issuesBlocked: 0,
      issuesCompleted: 1,
      issuesFailed: 0,
      boardTotal: 5,
      attentionCount: 0,
    },
  };
}

function makeAttentionSnapshot(): SwarmSnapshot {
  return {
    threadId: "thread-attention",
    title: "Release Migration",
    isLive: false,
    hasSwarmData: true,
    mode: "team",
    channels: ["ops"],
    owners: [
      {
        id: "owner-lead",
        handle: "coordinator",
        name: "Coordinator",
        role: "coordinator",
        roleLabel: "Team lead",
        status: "idle",
        source: "team",
        updatedAt: BASE_TIME,
        issueCount: 0,
        activeIssueCount: 0,
      },
      {
        id: "owner-deploy",
        handle: "deployer",
        name: "Deploy Worker",
        role: "worker",
        roleLabel: "Teammate",
        status: "waiting_for_approval",
        source: "team",
        parentOwnerId: "owner-lead",
        latestActivity: "Waiting for approval to run migration command",
        updatedAt: BASE_TIME + 5_000,
        issueCount: 1,
        activeIssueCount: 1,
      },
      {
        id: "owner-audit",
        handle: "auditor",
        name: "Audit Worker",
        role: "worker",
        roleLabel: "Teammate",
        status: "failed",
        source: "team",
        parentOwnerId: "owner-lead",
        errorSummary: "Sandbox permission denied while reading lockfile",
        updatedAt: BASE_TIME + 6_000,
        issueCount: 1,
        activeIssueCount: 0,
      },
    ],
    issues: [
      {
        id: "iss-failed",
        key: "#2",
        title: "Audit production lockfile",
        status: "failed",
        source: "team_task",
        ownerId: "owner-audit",
        ownerHandle: "auditor",
        ownerName: "Audit Worker",
        updatedAt: BASE_TIME + 6_000,
      },
      {
        id: "iss-blocked",
        key: "#1",
        title: "Apply schema migration",
        description: "Requires user approval for database push",
        status: "blocked",
        source: "board_work",
        ownerId: "owner-deploy",
        ownerHandle: "deployer",
        ownerName: "Deploy Worker",
        channel: "ops",
        updatedAt: BASE_TIME + 5_000,
      },
    ],
    board: [
      {
        id: "b-1",
        seq: 1,
        kind: "handoff",
        channel: "ops",
        fromOwnerId: "owner-deploy",
        fromHandle: "deployer",
        toOwnerIds: ["owner-lead"],
        toHandles: ["coordinator"],
        text: "Blocked waiting for migration approval.",
        timestamp: BASE_TIME + 5_000,
        source: "team_mailbox",
      },
    ],
    progress: null,
    counts: {
      ownersTotal: 3,
      ownersActive: 1,
      issuesTotal: 2,
      issuesOpen: 0,
      issuesInProgress: 0,
      issuesBlocked: 1,
      issuesCompleted: 0,
      issuesFailed: 1,
      boardTotal: 1,
      attentionCount: 4,
    },
  };
}

function makeFanoutOrchestratorSnapshot(): SwarmSnapshot {
  return {
    threadId: "thread-fanout",
    title: "Parallel Repo Audit",
    subtitle: "6 fanout shards",
    isLive: true,
    hasSwarmData: true,
    mode: "fanout",
    channels: [],
    owners: [
      {
        id: "orch-coord",
        handle: "coordinator",
        name: "Coordinator",
        role: "coordinator",
        roleLabel: "Orchestrator",
        status: "running",
        source: "orchestrator",
        updatedAt: BASE_TIME,
        issueCount: 0,
        activeIssueCount: 0,
      },
      {
        id: "orch-w1",
        handle: "worker-1",
        name: "Security Reviewer",
        role: "worker",
        roleLabel: "research",
        status: "completed",
        source: "orchestrator",
        parentOwnerId: "orch-coord",
        model: "gemini-2.5-pro",
        elapsedMs: 3200,
        updatedAt: BASE_TIME + 3_200,
        issueCount: 1,
        activeIssueCount: 0,
        trace: {
          traceId: "orchestrator:call-1",
          parent: { threadId: "thread-fanout", turnId: "turn-1" },
          childThreadId: "",
          childTurnId: "",
          title: "Security Reviewer",
          role: "research",
          status: "completed",
          elapsedMs: 3200,
          createdAt: BASE_TIME,
          updatedAt: BASE_TIME + 3_200,
          source: "orchestrator",
          prompt: "Audit IPC handlers for validation gaps.",
          output: "All IPC handlers validate incoming schemas.",
        },
      },
    ],
    issues: [
      {
        id: "fanout-1",
        key: "#1",
        title: "Audit IPC handlers",
        status: "completed",
        source: "agent_swarm",
        ownerId: "orch-w1",
        ownerHandle: "worker-1",
        ownerName: "Security Reviewer",
        updatedAt: BASE_TIME + 3_200,
      },
      {
        id: "fanout-2",
        key: "#2",
        title: "Verify preload bridge types",
        status: "in_progress",
        source: "delegation",
        ownerId: "orch-coord",
        ownerHandle: "coordinator",
        ownerName: "Coordinator",
        updatedAt: BASE_TIME + 4_000,
      },
    ],
    board: [
      {
        id: "fanout-b1",
        seq: 1,
        kind: "task",
        fromOwnerId: "orch-coord",
        fromHandle: "coordinator",
        toOwnerIds: ["orch-w1"],
        toHandles: ["worker-1"],
        text: "Inspect every IPC route under electron/roder/.",
        timestamp: BASE_TIME,
        source: "tool_dispatch",
      },
    ],
    progress: {
      toolId: "tool-fanout-1",
      threadId: "thread-fanout",
      turnId: "turn-1",
      total: 6,
      completed: 4,
      failed: 1,
      aborted: 0,
      active: true,
      updatedAt: BASE_TIME + 4_000,
    },
    counts: {
      ownersTotal: 2,
      ownersActive: 1,
      issuesTotal: 2,
      issuesOpen: 0,
      issuesInProgress: 1,
      issuesBlocked: 0,
      issuesCompleted: 1,
      issuesFailed: 0,
      boardTotal: 1,
      attentionCount: 0,
    },
  };
}

test("SwarmPanel renders calm empty states across all four tabs when hasSwarmData is false", () => {
  const snapshot = makeEmptySnapshot();

  const overviewHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, {
      threadId: snapshot.threadId,
      initialTab: "overview",
      snapshotOverride: snapshot,
    }),
  );
  expect(overviewHtml).toContain("Swarm");
  expect(overviewHtml).toContain("Idle");
  expect(overviewHtml).toContain("Overview");
  expect(overviewHtml).toContain("Board");
  expect(overviewHtml).toContain("Issues");
  expect(overviewHtml).toContain("Owners");
  expect(overviewHtml).toContain("No swarm activity yet");

  const boardHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "board", snapshotOverride: snapshot }),
  );
  expect(boardHtml).toContain("No board activity yet");

  const issuesHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "issues", snapshotOverride: snapshot }),
  );
  expect(issuesHtml).toContain("No tracked issues yet");

  const ownersHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "owners", snapshotOverride: snapshot }),
  );
  expect(ownersHtml).toContain("No owners yet");
});

test("SwarmPanel renders live native team, topology, board feed, claimable work, issues, and owners across all 4 tabs", () => {
  const snapshot = makeLiveTeamSnapshot();

  // 1. Overview tab
  const overviewHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, {
      threadId: snapshot.threadId,
      initialTab: "overview",
      snapshotOverride: snapshot,
    }),
  );
  expect(overviewHtml).toContain("Swarm UI Delivery");
  expect(overviewHtml).toContain("Live");
  expect(overviewHtml).toContain('aria-label="Refresh swarm"');
  expect(overviewHtml).toContain('aria-label="Swarm topology"');
  expect(overviewHtml).toContain("<svg");
  expect(overviewHtml).toContain("<path");
  expect(overviewHtml).toContain('aria-label="Workers under Coordinator"');
  expect(overviewHtml).toContain('aria-label="Workers under Parser Worker"');
  expect(overviewHtml).toContain("Parser Worker");
  expect(overviewHtml).toContain("@parser");
  expect(overviewHtml).toContain("Test Verifier");
  expect(overviewHtml).toContain("@verifier");
  expect(overviewHtml).toContain("Normalize board work items");
  expect(overviewHtml).toContain("Latest board activity");

  // 2. Board tab
  const boardHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "board", snapshotOverride: snapshot }),
  );
  expect(boardHtml).toContain('aria-label="Filter board by owner"');
  expect(boardHtml).toContain("Filters");
  expect(boardHtml).toContain("#main");
  expect(boardHtml).toContain("#parser");
  expect(boardHtml).toContain("Task");
  expect(boardHtml).toContain("Claim");
  // Quiet lifecycle entry is folded by default
  expect(boardHtml).not.toContain("Quiet heartbeat lifecycle notice");
  // Structured feed entries: sender -> recipient, reply indicator, claimable work bar + evidence, long-post truncation
  expect(boardHtml).toContain("@coordinator");
  expect(boardHtml).toContain("→");
  expect(boardHtml).toContain("@parser");
  expect(boardHtml).toContain("Reply to #2");
  expect(boardHtml).toContain("Claimable work item");
  expect(boardHtml).toContain("@all");
  expect(boardHtml).toContain("Claimed");
  expect(boardHtml).toContain("Completed");
  expect(boardHtml).toContain("vitest: 24/24 passing");
  expect(boardHtml).toContain("Final answer");
  expect(boardHtml).toContain("Show more");
  expect(boardHtml).not.toContain("border-l-2");

  // 3. Issues tab
  const issuesHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "issues", snapshotOverride: snapshot }),
  );
  expect(issuesHtml).toContain("Status");
  expect(issuesHtml).toContain("Owner");
  expect(issuesHtml).toContain("Kanban");
  expect(issuesHtml).toContain('aria-label="In progress issues"');
  expect(issuesHtml).toContain('aria-label="Open issues"');
  expect(issuesHtml).toContain('aria-label="Completed issues"');
  // Active issues exist -> Completed group is collapsed by default
  expect(issuesHtml).toContain('aria-expanded="false"');
  expect(issuesHtml).toMatch(/<ul id="[^"]*-completed" hidden=""/);
  expect(issuesHtml).toContain("Normalize board work items");
  expect(issuesHtml).toContain("Audit empty channel fallback");
  expect(issuesHtml).toContain("Parser Worker");
  expect(issuesHtml).toContain("@parser");
  expect(issuesHtml).toContain("Unassigned");
  expect(issuesHtml).toContain("#parser");
  expect(issuesHtml).not.toContain("text-destructive");
  expect(issuesHtml).not.toContain("bg-destructive");

  // 4. Owners tab
  const ownersHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "owners", snapshotOverride: snapshot }),
  );
  expect(ownersHtml).toContain('aria-label="Swarm owners roster"');
  expect(ownersHtml).toContain("gpt-5.4");
  expect(ownersHtml).toContain("lane: default");
  expect(ownersHtml).toContain("Local worktree");
  expect(ownersHtml).toContain("14s");
  expect(ownersHtml).toContain("5.2k tok");
  expect(ownersHtml).toContain('href="/threads/thread-parser"');
  expect(ownersHtml).toContain("Open thread");
  expect(ownersHtml).toContain("Owned issues (1)");
  expect(ownersHtml).toContain("Message");
  expect(ownersHtml).toContain("Stop");
});

test("SwarmPanel surfaces blocked and failed attention callouts in Overview and prioritized groups in Issues", () => {
  const snapshot = makeAttentionSnapshot();

  const overviewHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, {
      threadId: snapshot.threadId,
      initialTab: "overview",
      snapshotOverride: snapshot,
    }),
  );
  expect(overviewHtml).toContain("Needs attention");
  expect(overviewHtml).toContain('aria-label="2 issues, 2 need attention"');
  expect(overviewHtml).toContain('aria-label="Needs attention"');
  expect(overviewHtml).not.toContain("border-l-2");
  expect(overviewHtml).not.toContain("border-l-destructive");
  expect(overviewHtml).not.toContain("text-destructive");
  expect(overviewHtml).not.toContain("bg-destructive");
  expect(overviewHtml).toContain("Sandbox permission denied while reading lockfile");
  expect(overviewHtml).toContain("Apply schema migration");
  expect(overviewHtml).toContain("Inspect");
  expect(overviewHtml).toContain("Open");

  const issuesHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "issues", snapshotOverride: snapshot }),
  );
  const blockedIndex = issuesHtml.indexOf('aria-label="Blocked issues"');
  const failedIndex = issuesHtml.indexOf('aria-label="Failed issues"');
  expect(blockedIndex).toBeGreaterThan(-1);
  expect(failedIndex).toBeGreaterThan(blockedIndex);
  expect(issuesHtml).toContain("Apply schema migration");
  expect(issuesHtml).toContain("@deployer");
  expect(issuesHtml).toContain("Audit production lockfile");
  expect(issuesHtml).toContain("@auditor");
});

test("SwarmIssuesTab renders detail view with owner card, evidence, thread link, and related board entries, plus owner filters", () => {
  const snapshot = makeLiveTeamSnapshot();

  // In-place issue detail view
  const detailHtml = renderToStaticMarkup(
    React.createElement(SwarmIssuesTab, {
      snapshot,
      ownerFilter: null,
      selectedIssueId: "issue-1",
      onOwnerFilterChange: () => {},
      onSelectIssue: () => {},
      onInspectOwner: () => {},
    }),
  );
  expect(detailHtml).toContain("All issues");
  expect(detailHtml).toContain("Normalize board work items");
  expect(detailHtml).toContain("Board work");
  expect(detailHtml).toContain('aria-label="Issue owner"');
  expect(detailHtml).toContain("Parser Worker");
  expect(detailHtml).toContain("@parser");
  expect(detailHtml).toContain('href="/threads/thread-parser"');
  expect(detailHtml).toContain("Open worker thread");
  expect(detailHtml).toContain("Deduplicate");
  expect(detailHtml).toContain('aria-label="Related board entries"');
  expect(detailHtml).toContain("Claimed board work normalization in #parser.");

  // Completed issue detail includes evidence block
  const completedDetailHtml = renderToStaticMarkup(
    React.createElement(SwarmIssuesTab, {
      snapshot,
      ownerFilter: null,
      selectedIssueId: "issue-3",
      onOwnerFilterChange: () => {},
      onSelectIssue: () => {},
      onInspectOwner: () => {},
    }),
  );
  expect(completedDetailHtml).toContain('aria-label="Completion evidence"');
  expect(completedDetailHtml).toContain("vitest: 24/24 passing");

  // Unassigned owner filter isolates unassigned issues
  const unassignedHtml = renderToStaticMarkup(
    React.createElement(SwarmIssuesTab, {
      snapshot,
      ownerFilter: "unassigned",
      selectedIssueId: null,
      onOwnerFilterChange: () => {},
      onSelectIssue: () => {},
      onInspectOwner: () => {},
    }),
  );
  expect(unassignedHtml).toContain("Audit empty channel fallback");
  expect(unassignedHtml).not.toContain("Normalize board work items");

  // When all issues are completed, Completed group expands by default
  const allCompletedSnapshot: SwarmSnapshot = {
    ...snapshot,
    issues: snapshot.issues.filter((issue) => issue.status === "completed"),
  };
  const allCompletedHtml = renderToStaticMarkup(
    React.createElement(SwarmIssuesTab, {
      snapshot: allCompletedSnapshot,
      ownerFilter: null,
      selectedIssueId: null,
      onOwnerFilterChange: () => {},
      onSelectIssue: () => {},
      onInspectOwner: () => {},
    }),
  );
  expect(allCompletedHtml).toContain('aria-label="Completed issues"');
  expect(allCompletedHtml).toContain('aria-expanded="true"');
  expect(allCompletedHtml).toMatch(/<ul id="[^"]*-completed" class="/);
});

test("SwarmBoardTab filters by ownerFilter and shows Clear filters when no entries match", () => {
  const snapshot = makeLiveTeamSnapshot();

  const filteredHtml = renderToStaticMarkup(
    React.createElement(SwarmBoardTab, {
      snapshot,
      ownerFilter: "verifier",
      onOwnerFilterChange: () => {},
      onInspectOwner: () => {},
    }),
  );
  expect(filteredHtml).toContain("vitest: 24/24 passing");
  expect(filteredHtml).not.toContain("Audit empty channel fallback behavior.");

  const emptyFilteredHtml = renderToStaticMarkup(
    React.createElement(SwarmBoardTab, {
      snapshot,
      ownerFilter: "nonexistent-worker",
      onOwnerFilterChange: () => {},
      onInspectOwner: () => {},
    }),
  );
  expect(emptyFilteredHtml).toContain("No matching board entries");
  expect(emptyFilteredHtml).toContain("Clear filters");
});

test("SwarmBoardTab resolves each recipient handle independently of sparse toOwnerIds and deduplicates recipients", () => {
  const base = makeLiveTeamSnapshot();
  const snapshot: SwarmSnapshot = {
    ...base,
    board: [
      {
        id: "board-sparse",
        seq: 1,
        kind: "handoff",
        channel: "main",
        fromOwnerId: "owner-coord",
        fromHandle: "coordinator",
        // Sparse toOwnerIds omits @all and @ghost-helper — must not misalign onto earlier handles
        toOwnerIds: ["owner-parser"],
        toHandles: ["all", "ghost-helper", "parser", "parser"],
        text: "Handing off parser verification.",
        timestamp: BASE_TIME,
        source: "board_post",
      },
    ],
  };

  const html = renderToStaticMarkup(
    React.createElement(SwarmBoardTab, {
      snapshot,
      ownerFilter: null,
      onOwnerFilterChange: () => {},
      onInspectOwner: () => {},
    }),
  );

  expect(html).toContain(">@all</span>");
  expect(html).toContain('title="Filter by @ghost-helper"');
  expect(html).not.toContain('title="Inspect @ghost-helper"');
  expect(html).toContain('title="Inspect @parser"');
  // Deduplicated @parser recipient inside the feed entry header (1 recipient button)
  expect(html.match(/>@parser<\/button>/g)).toHaveLength(1);
});

test("SwarmIssuesTab does not offer inspect action for dangling ownerId missing from snapshot.owners", () => {
  const base = makeLiveTeamSnapshot();
  const snapshot: SwarmSnapshot = {
    ...base,
    issues: [
      {
        id: "issue-dangling",
        key: "#9",
        title: "Verify archived worker cleanup",
        status: "open",
        source: "board_work",
        ownerId: "owner-removed",
        ownerHandle: "ghost-worker",
        ownerName: "Ghost Worker",
        channel: "very-long-channel-name",
        updatedAt: BASE_TIME + 5_000,
      },
    ],
  };

  const listHtml = renderToStaticMarkup(
    React.createElement(SwarmIssuesTab, {
      snapshot,
      ownerFilter: null,
      selectedIssueId: null,
      onOwnerFilterChange: () => {},
      onSelectIssue: () => {},
      onInspectOwner: () => {},
    }),
  );
  expect(listHtml).toContain('title="Filter by @ghost-worker"');
  expect(listHtml).not.toContain('title="Inspect owner @ghost-worker"');
  expect(listHtml).toContain("max-w-44");
  expect(listHtml).toContain("max-w-24");

  const detailHtml = renderToStaticMarkup(
    React.createElement(SwarmIssuesTab, {
      snapshot,
      ownerFilter: null,
      selectedIssueId: "issue-dangling",
      onOwnerFilterChange: () => {},
      onSelectIssue: () => {},
      onInspectOwner: () => {},
    }),
  );
  const ownerSectionMatch = /<section aria-label="Issue owner"[\s\S]*?<\/section>/u.exec(detailHtml);
  expect(ownerSectionMatch).not.toBeNull();
  expect(ownerSectionMatch?.[0]).toContain("Ghost Worker");
  expect(ownerSectionMatch?.[0]).toContain("@ghost-worker");
  expect(ownerSectionMatch?.[0]).not.toContain("<button");
});

test("SwarmPanel renders orchestrator / fanout snapshots cleanly across tabs", () => {
  const snapshot = makeFanoutOrchestratorSnapshot();

  const overviewHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, {
      threadId: snapshot.threadId,
      initialTab: "overview",
      snapshotOverride: snapshot,
    }),
  );
  expect(overviewHtml).toContain("Parallel Repo Audit");
  expect(overviewHtml).toContain("Fanout progress");
  expect(overviewHtml).toContain("4/6 done · 1 failed");
  expect(overviewHtml).toContain("Security Reviewer");

  const boardHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "board", snapshotOverride: snapshot }),
  );
  expect(boardHtml).not.toContain("All channels");
  expect(boardHtml).toContain("Inspect every IPC route under electron/roder/.");

  const issuesHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "issues", snapshotOverride: snapshot }),
  );
  expect(issuesHtml).toContain("Swarm fanout");
  expect(issuesHtml).toContain("Verify preload bridge types");
  expect(issuesHtml).not.toContain(">Delegation<");

  const ownersHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, { threadId: snapshot.threadId, initialTab: "owners", snapshotOverride: snapshot }),
  );
  expect(ownersHtml).toContain("Security Reviewer");
  expect(ownersHtml).toContain("gemini-2.5-pro");
  expect(ownersHtml).toContain("Trace");
});

test("SwarmOwnerBadge skips symbol-only tokens and Overview deduplicates repeated issue title prefixes", () => {
  const snapshot = makeLiveTeamSnapshot();
  const symbolOwner = {
    ...snapshot.owners[1]!,
    id: "owner-bi",
    handle: "board-ui",
    name: "Board & Issues UI",
    status: "failed" as const,
  };
  const dedupeSnapshot: SwarmSnapshot = {
    ...snapshot,
    owners: [snapshot.owners[0]!, symbolOwner],
    issues: [
      {
        id: "issue-dup",
        key: "#9",
        title: "Implement model picker switching…",
        description: "Implement model picker switching across backends. Preserve keyboard navigation.",
        status: "failed",
        source: "delegation",
        ownerId: symbolOwner.id,
        ownerHandle: symbolOwner.handle,
        ownerName: symbolOwner.name,
        updatedAt: BASE_TIME + 9_000,
      },
      {
        id: "issue-midword",
        key: "#10",
        title: "Implement transcript card baselin…",
        description: "Implement transcript card baseline cf7778a, read AGENTS.md.",
        status: "failed",
        source: "delegation",
        ownerId: symbolOwner.id,
        ownerHandle: symbolOwner.handle,
        ownerName: symbolOwner.name,
        updatedAt: BASE_TIME + 9_500,
      },
    ],
  };

  const overviewHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, {
      threadId: dedupeSnapshot.threadId,
      initialTab: "overview",
      snapshotOverride: dedupeSnapshot,
    }),
  );
  expect(overviewHtml).toContain(">BI<");
  expect(overviewHtml).not.toContain(">B&amp;<");
  expect(overviewHtml).toContain("@board-ui");
  expect(overviewHtml).toContain("across backends. Preserve keyboard navigation.");
  expect(overviewHtml).not.toContain("across backends. Preserve keyboard navigation. —");
  expect(overviewHtml).toContain("baseline cf7778a, read AGENTS.md.");
  expect(overviewHtml).not.toContain(">e cf7778a");
});

test("SwarmIssuesTab renders Kanban board columns and firstLineTitle keeps titles concise", () => {
  const snapshot = makeLiveTeamSnapshot();
  const kanbanHtml = renderToStaticMarkup(
    React.createElement(SwarmIssuesTab, {
      snapshot,
      ownerFilter: null,
      selectedIssueId: null,
      initialGroupMode: "board",
      onOwnerFilterChange: () => {},
      onSelectIssue: () => {},
      onInspectOwner: () => {},
    }),
  );
  expect(kanbanHtml).toContain('aria-label="Kanban board"');
  expect(kanbanHtml).toContain('aria-label="In progress column"');
  expect(kanbanHtml).toContain('aria-label="Open column"');
  expect(kanbanHtml).toContain('aria-label="Completed column"');
  expect(kanbanHtml).toContain("Normalize board work items");

  expect(
    firstLineTitle(
      "Implement backend-selector-into-model-picker request. Workspace /Users/pz/w/roder-desktop, clean cf7778a as previously checked.",
      "Fallback",
    ),
  ).toBe("Implement backend-selector-into-model-picker request");
});

test("SwarmPanel syncs header status badge with active thread running state", () => {
  const snapshot = makeEmptySnapshot();
  const workingHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, {
      threadId: snapshot.threadId,
      initialTab: "overview",
      snapshotOverride: snapshot,
      threadRunningOverride: true,
    }),
  );
  expect(workingHtml).toContain("Working");
  expect(workingHtml).not.toContain(">Idle<");

  const idleHtml = renderToStaticMarkup(
    React.createElement(SwarmPanel, {
      threadId: snapshot.threadId,
      initialTab: "overview",
      snapshotOverride: snapshot,
      threadRunningOverride: false,
    }),
  );
  expect(idleHtml).toContain("Idle");
  expect(idleHtml).not.toContain("Working");
});

test("Connected SwarmPanel renders hydrator and content with distinct keys and zero console errors", () => {
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const html = renderToStaticMarkup(
      React.createElement(SwarmPanel, {
        threadId: "thread-connected-keys",
        initialTab: "overview",
      }),
    );
    expect(html).toContain("Swarm");
    expect(errorSpy).not.toHaveBeenCalled();
  } finally {
    errorSpy.mockRestore();
  }
});
