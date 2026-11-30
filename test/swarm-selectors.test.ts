import { describe, expect, test } from "vitest";
import { selectThreadSwarmSnapshot } from "@/lib/swarm-selectors";
import type { RoderThread, SubagentLifecycleEvent, SubagentTraceView } from "@/types/roder";
import type { SwarmProgressState, TeamDescriptor, TeamMailboxMessage } from "@/types/swarm";

function makeThread(overrides: Partial<RoderThread> = {}): RoderThread {
  return {
    id: "thread-main",
    preview: "Coordinate feature build",
    modelProvider: "anthropic",
    model: "claude-sonnet-4",
    createdAt: 1_764_363_600_000,
    updatedAt: 1_764_363_700_000,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    cwd: "/workspace",
    turns: [],
    ...overrides,
  };
}

describe("selectThreadSwarmSnapshot", () => {
  test("returns an empty non-swarm snapshot when thread has no swarm or subagent activity", () => {
    const snapshot = selectThreadSwarmSnapshot({
      threadId: "thread-plain",
      thread: makeThread({ id: "thread-plain", name: "Quick question" }),
    });

    expect(snapshot.hasSwarmData).toBe(false);
    expect(snapshot.isLive).toBe(false);
    expect(snapshot.mode).toBe("none");
    expect(snapshot.owners).toEqual([]);
    expect(snapshot.issues).toEqual([]);
    expect(snapshot.board).toEqual([]);
    expect(snapshot.counts).toEqual({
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
    });
  });

  test("unifies native team topology, controls, mailbox messages, and deduplicates SubagentMessage deliveries", () => {
    const team: TeamDescriptor = {
      id: "team-1",
      leadThreadId: "thread-lead",
      displayMode: "in_process",
      updatedAt: 1_764_363_700_000,
      members: [
        {
          id: "lead",
          role: "lead",
          name: "Lead",
          taskName: "root",
          agentPath: "/root",
          threadId: "thread-lead",
          parentThreadId: null,
          model: "claude-opus-4",
          status: "running",
          updatedAt: 1_764_363_700_000,
        },
        {
          id: "member-1",
          role: "teammate",
          name: "scout:explorer",
          taskName: "scout",
          agentPath: "/root/scout",
          threadId: "thread-scout",
          parentThreadId: "thread-lead",
          model: "claude-sonnet-4",
          status: "running",
          latestDeltaText: "Scanning API routes",
          updatedAt: 1_764_363_690_000,
        },
        {
          id: "member-2",
          role: "teammate",
          name: "parser:coder",
          taskName: "parser",
          agentPath: "/root/scout/parser",
          threadId: "thread-parser",
          parentThreadId: null, // tests fallback to /root/scout via agentPath!
          model: "claude-sonnet-4",
          status: "blocked",
          updatedAt: 1_764_363_695_000,
        },
        {
          id: "member-3",
          role: "teammate",
          name: "verifier:reviewer",
          taskName: "verifier",
          agentPath: "/root/verifier",
          threadId: "thread-verifier",
          parentThreadId: "thread-lead",
          status: "closed",
          finalMessage: "Checks green",
          updatedAt: 1_764_363_650_000,
        },
      ],
      tasks: [{ id: "t-1", title: "Audit route guards", status: "in_progress", assigneeMemberId: "member-1" }],
    };

    const mailbox: TeamMailboxMessage[] = [
      {
        id: "m-1",
        teamId: "team-1",
        fromMemberId: "lead",
        toMemberId: "member-1",
        kind: "NEW_TASK",
        text: "Map all API routes",
        delivered: true,
        timestamp: "2026-11-28T21:00:05Z",
      },
      {
        id: "m-2",
        teamId: "team-1",
        fromMemberId: "member-3",
        toMemberId: "lead",
        kind: "FINAL_ANSWER",
        text: "Agent /root/verifier finished with status Completed.\n\nFinal result:\nChecks green",
        delivered: true,
        timestamp: "2026-11-28T21:00:50Z",
      },
    ];

    // Transcript contains both a duplicate delivery of m-2 AND a later unique delivery from member-2.
    const parentThread = makeThread({
      id: "thread-lead",
      turns: [
        {
          id: "turn-1",
          itemsView: "default",
          status: "completed",
          startedAt: Date.parse("2026-11-28T21:00:50Z"),
          items: [
            {
              id: "u-dup",
              type: "userMessage",
              text:
                "Message Type: FINAL_ANSWER\nTask name: /root\nSender: /root/verifier\nPayload:\n" +
                "Agent /root/verifier finished with status Completed.\n\nFinal result:\nChecks green",
            },
          ],
        },
        {
          id: "turn-2",
          itemsView: "default",
          status: "completed",
          startedAt: Date.parse("2026-11-28T21:00:55Z"),
          items: [
            {
              id: "u-unique",
              type: "userMessage",
              text:
                "Message Type: MESSAGE\nTask name: /root\nSender: /root/scout/parser\nPayload:\n" +
                "Waiting on schema confirmation from @coordinator",
            },
          ],
        },
      ],
    });

    const snapshot = selectThreadSwarmSnapshot({
      threadId: "thread-lead",
      thread: parentThread,
      swarmTeamsById: { "team-1": team },
      swarmTeamIdsByThread: { "thread-lead": ["team-1"] },
      swarmMailboxByTeamId: { "team-1": mailbox },
      supportsTeamControls: true,
    });

    expect(snapshot.hasSwarmData).toBe(true);
    expect(snapshot.isLive).toBe(true);
    expect(snapshot.mode).toBe("team");
    expect(snapshot.teamId).toBe("team-1");

    const coordinator = snapshot.owners.find((o) => o.role === "coordinator");
    const scout = snapshot.owners.find((o) => o.handle === "scout");
    const parser = snapshot.owners.find((o) => o.handle === "parser");
    const verifier = snapshot.owners.find((o) => o.handle === "verifier");

    expect(coordinator).toMatchObject({
      handle: "coordinator",
      parentOwnerId: null,
      canMessage: false,
      canInterrupt: false,
    });
    expect(scout).toMatchObject({
      parentOwnerId: coordinator?.id,
      roleLabel: "Explorer",
      childThreadId: "thread-scout",
      canMessage: true,
      canInterrupt: true,
      issueCount: 1,
      activeIssueCount: 1,
    });
    // Nested topology via `/root/scout/parser` -> parent is `scout`!
    expect(parser).toMatchObject({
      parentOwnerId: scout?.id,
      status: "blocked",
      canMessage: true,
      canInterrupt: true,
      issueCount: 1, // synthesized delegation issue
      activeIssueCount: 1,
    });
    expect(verifier).toMatchObject({
      parentOwnerId: coordinator?.id,
      status: "completed",
      canMessage: false, // closed member cannot be messaged
      canInterrupt: false,
    });

    // Duplicate FINAL_ANSWER from verifier was deduplicated; unique MESSAGE from parser kept.
    expect(snapshot.board.map((e) => ({ seq: e.seq, from: e.fromHandle, kind: e.kind, source: e.source }))).toEqual([
      { seq: 1, from: "coordinator", kind: "task", source: "team_mailbox" },
      { seq: 2, from: "verifier", kind: "final_answer", source: "team_mailbox" },
      { seq: 3, from: "parser", kind: "message", source: "subagent_message" },
    ]);

    // Blocked parser + its blocked delegation issue trigger attentionCount > 0.
    expect(snapshot.counts.issuesBlocked).toBe(1);
    expect(snapshot.counts.attentionCount).toBeGreaterThanOrEqual(2);
  });

  test("parses agent_message_board BoardPosts across lead and child threads and deduplicates work items by post.id", () => {
    const team: TeamDescriptor = {
      id: "team-board",
      leadThreadId: "thread-lead",
      members: [
        { id: "lead", role: "lead", name: "Lead", threadId: "thread-lead", status: "running" },
        {
          id: "member-1",
          role: "teammate",
          name: "parser",
          threadId: "thread-parser",
          parentThreadId: "thread-lead",
          status: "completed",
        },
        {
          id: "member-2",
          role: "teammate",
          name: "reviewer",
          threadId: "thread-reviewer",
          parentThreadId: "thread-lead",
          status: "running",
        },
      ],
      tasks: [],
    };

    const leadThread = makeThread({
      id: "thread-lead",
      turns: [
        {
          id: "turn-1",
          itemsView: "default",
          status: "completed",
          startedAt: Date.parse("2026-11-28T21:00:00Z"),
          completedAt: Date.parse("2026-11-28T21:00:10Z"),
          items: [
            {
              id: "tb-0",
              type: "toolExecution",
              toolCallId: "c-0",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "create_channel" },
              output: JSON.stringify({ channel: "parser", description: "Parser workstream" }),
            },
            {
              id: "tb-1",
              type: "toolExecution",
              toolCallId: "c-1",
              toolName: "agent_message_board",
              status: "completed",
              // Whitelist overwrite trap: input only has { action: "post" }
              input: { action: "post" },
              output: JSON.stringify({
                id: "post-1",
                channel: "parser",
                author: "lead",
                text: "Fix escaped quotes in lexer\nEnsure nested backslashes are handled.",
                reply_to: null,
                work: { status: "open" },
                created_at: "2026-11-28T21:00:05Z",
              }),
            },
            {
              id: "tb-2",
              type: "toolExecution",
              toolCallId: "c-2",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "post" },
              output: JSON.stringify({
                id: "post-note",
                channel: "main",
                author: "lead",
                text: "Status update for @parser and @reviewer",
                reply_to: null,
                work: null,
                created_at: "2026-11-28T21:00:08Z",
              }),
            },
            // Stale list_posts snapshot should NOT downgrade post-1 once completed in child thread.
            {
              id: "tb-list",
              type: "toolExecution",
              toolCallId: "c-list",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "list_posts" },
              output: JSON.stringify({
                posts: [
                  {
                    id: "post-1",
                    channel: "parser",
                    author: "lead",
                    reply_to: null,
                    work: { status: "open" },
                    text_preview: "Fix escaped quotes",
                  },
                ],
                next_before: null,
              }),
            },
          ],
        },
      ],
    });

    const parserChildThread = makeThread({
      id: "thread-parser",
      parentThreadId: "thread-lead",
      turns: [
        {
          id: "pt-1",
          itemsView: "default",
          status: "completed",
          startedAt: Date.parse("2026-11-28T21:01:00Z"),
          completedAt: Date.parse("2026-11-28T21:01:05Z"),
          items: [
            {
              id: "ptb-1",
              type: "toolExecution",
              toolCallId: "pc-1",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "claim" },
              output: JSON.stringify({
                id: "post-1",
                channel: "parser",
                author: "lead",
                text: "Fix escaped quotes in lexer\nEnsure nested backslashes are handled.",
                reply_to: null,
                work: { status: "claimed", owner: "member-1" },
                created_at: "2026-11-28T21:00:05Z",
              }),
            },
          ],
        },
        {
          id: "pt-2",
          itemsView: "default",
          status: "completed",
          startedAt: Date.parse("2026-11-28T21:02:00Z"),
          completedAt: Date.parse("2026-11-28T21:02:05Z"),
          items: [
            {
              id: "ptb-2",
              type: "toolExecution",
              toolCallId: "pc-2",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "complete" },
              output: JSON.stringify({
                id: "post-1",
                channel: "parser",
                author: "lead",
                text: "Fix escaped quotes in lexer\nEnsure nested backslashes are handled.",
                reply_to: null,
                work: { status: "completed", owner: "member-1", evidence: "Added 6 lexer unit tests" },
                created_at: "2026-11-28T21:00:05Z",
              }),
            },
            {
              id: "ptb-reply",
              type: "toolExecution",
              toolCallId: "pc-3",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "post" },
              output: JSON.stringify({
                id: "post-reply-1",
                channel: "parser",
                author: "member-1",
                text: "@reviewer ready for review",
                reply_to: "post-1",
                work: null,
                created_at: "2026-11-28T21:02:10Z",
              }),
            },
          ],
        },
      ],
    });

    const snapshot = selectThreadSwarmSnapshot({
      threadId: "thread-lead",
      thread: leadThread,
      childThreadsById: { "thread-parser": parserChildThread },
      swarmTeamsById: { "team-board": team },
      swarmTeamIdsByThread: { "thread-lead": ["team-board"] },
    });

    expect(snapshot.channels).toEqual(["main", "parser"]);

    // Exactly ONE board_work issue for post-1, in its final completed state with evidence.
    const boardWorkIssues = snapshot.issues.filter((i) => i.source === "board_work");
    expect(boardWorkIssues).toHaveLength(1);
    expect(boardWorkIssues[0]).toMatchObject({
      postId: "post-1",
      channel: "parser",
      title: "Fix escaped quotes in lexer",
      status: "completed",
      ownerHandle: "parser",
      evidence: "Added 6 lexer unit tests",
      childThreadId: "thread-parser",
    });

    // Non-work posts (`post-note`, `post-reply-1`) appear on board with mentions & replyToId, not as issues.
    const replyEntry = snapshot.board.find((e) => e.postId === "post-reply-1");
    expect(replyEntry).toMatchObject({
      fromHandle: "parser",
      toHandles: ["reviewer"],
      replyToId: "post-1",
      channel: "parser",
    });
    const claimEntry = snapshot.board.find((e) => e.postId === "post-1" && e.kind === "claim");
    expect(claimEntry?.workStatus).toBe("claimed");
    expect(claimEntry?.workOwnerHandle).toBe("parser");
    const completeEntry = snapshot.board.find((e) => e.postId === "post-1" && e.kind === "final_answer");
    expect(completeEntry?.workStatus).toBe("completed");
    expect(completeEntry?.workEvidence).toBe("Added 6 lexer unit tests");
  });

  test("parses native agent_swarm XML results, progress state, and links trace telemetry", () => {
    const progress: SwarmProgressState = {
      toolId: "call-fanout-1",
      threadId: "thread-fanout",
      turnId: "turn-1",
      total: 3,
      completed: 1,
      failed: 1,
      aborted: 1,
      active: false,
      updatedAt: 1_764_363_800_000,
    };

    const traces: SubagentTraceView[] = [
      {
        traceId: "trace-1",
        parent: { threadId: "thread-fanout", turnId: "turn-1" },
        childThreadId: "child-auth",
        childTurnId: "ct-1",
        title: "Security audit #1 (reviewer)",
        role: "reviewer",
        model: "claude-sonnet-4",
        lane: "reviewer",
        status: "completed",
        elapsedMs: 12_400,
        usage: { prompt_tokens: 1500, completion_tokens: 500, total_tokens: 2000, cached_prompt_tokens: 300 },
        destination: { kind: "local_worktree", label: "worktree/auth", path: "/tmp/wt-auth" },
        latestActivity: "No vulnerabilities found",
        createdAt: 1_764_363_700_000,
        updatedAt: 1_764_363_712_400,
      },
      {
        traceId: "trace-2",
        parent: { threadId: "thread-fanout", turnId: "turn-1" },
        childThreadId: "child-billing",
        childTurnId: "ct-2",
        title: "Security audit #2 (reviewer)",
        role: "reviewer",
        status: "failed",
        elapsedMs: 5_000,
        errorSummary: "Sandbox timeout",
        createdAt: 1_764_363_700_000,
        updatedAt: 1_764_363_705_000,
      },
    ];

    const lifecycle: SubagentLifecycleEvent[] = [
      {
        id: "lc-1",
        traceId: "trace-1",
        threadId: "thread-fanout",
        turnId: "turn-1",
        title: "Security audit #1 (reviewer)",
        role: "reviewer",
        verb: "finished",
        at: 1_764_363_712_400,
        afterMessageId: null,
      },
    ];

    const thread = makeThread({
      id: "thread-fanout",
      turns: [
        {
          id: "turn-1",
          itemsView: "default",
          status: "completed",
          startedAt: 1_764_363_700_000,
          completedAt: 1_764_363_800_000,
          items: [
            {
              id: "item-swarm",
              type: "toolExecution",
              toolCallId: "call-fanout-1",
              toolName: "agent_swarm",
              status: "completed",
              input: {
                description: "Security audit",
                subagent_type: "reviewer",
                items: ["Audit auth & tokens", "Audit billing", "Audit webhooks"],
              },
              output: [
                "<agent_swarm_result>",
                "<summary>completed: 1, failed: 1, aborted: 1</summary>",
                '<subagent agent_id="child-auth" item="Audit auth &amp; tokens" state="started" outcome="completed">All JWT checks passed &lt;ok&gt;</subagent>',
                '<subagent agent_id="child-billing" item="Audit billing" state="started" outcome="failed">Sandbox timeout</subagent>',
                '<subagent item="Audit webhooks" state="not_started" outcome="aborted" />',
                "</agent_swarm_result>",
              ].join("\n"),
            },
          ],
        },
      ],
    });

    const snapshot = selectThreadSwarmSnapshot({
      threadId: "thread-fanout",
      thread,
      nativeTraces: traces,
      lifecycleEvents: lifecycle,
      swarmProgress: [progress],
    });

    expect(snapshot.mode).toBe("fanout");
    expect(snapshot.title).toBe("Security audit");
    expect(snapshot.subtitle).toBe("completed: 1, failed: 1, aborted: 1");
    expect(snapshot.isLive).toBe(false);
    expect(snapshot.progress).toEqual(progress);

    // Synthetic coordinator + 2 trace workers
    expect(snapshot.owners).toHaveLength(3);
    const authOwner = snapshot.owners.find((o) => o.childThreadId === "child-auth");
    expect(authOwner).toMatchObject({
      lane: "reviewer",
      elapsedMs: 12_400,
      destination: { kind: "local_worktree", label: "worktree/auth", path: "/tmp/wt-auth" },
      usage: { promptTokens: 1500, completionTokens: 500, totalTokens: 2000, cachedPromptTokens: 300 },
      issueCount: 1,
      activeIssueCount: 0,
    });

    const swarmIssues = snapshot.issues.filter((i) => i.source === "agent_swarm");
    expect(swarmIssues).toHaveLength(3);
    expect(swarmIssues[0]).toMatchObject({
      key: "#1",
      title: "Audit auth & tokens",
      status: "completed",
      evidence: "All JWT checks passed <ok>",
      ownerId: authOwner?.id,
      traceId: "trace-1",
    });
    expect(swarmIssues[1]).toMatchObject({
      key: "#2",
      title: "Audit billing",
      status: "failed",
      description: "Sandbox timeout",
      childThreadId: "child-billing",
    });
    expect(swarmIssues[2]).toMatchObject({
      key: "#3",
      title: "Audit webhooks",
      status: "open",
      ownerId: null,
    });
    expect(snapshot.board.some((e) => e.kind === "lifecycle")).toBe(true);
  });

  test("extracts latest task_ledger snapshot and orchestrator swarm title, shards, model, kill, post_message, and read_board", () => {
    const thread = makeThread({
      id: "thread-orch",
      turns: [
        {
          id: "turn-1",
          itemsView: "default",
          status: "completed",
          startedAt: 1_764_364_000_000,
          completedAt: 1_764_364_050_000,
          items: [
            {
              id: "t-title",
              type: "toolExecution",
              toolCallId: "c-title",
              toolName: "swarm",
              status: "completed",
              input: { action: "title", title: "Desktop Swarm Panel" },
              output: "ok",
            },
            {
              id: "t-add-shards",
              type: "toolExecution",
              toolCallId: "c-shards",
              toolName: "swarm",
              status: "completed",
              input: {
                action: "add",
                name: "ui-worker",
                brief: "Implement assigned Swarm tab",
                workspace: "share",
                tasks: ["Build Board tab", "Build Issues tab"],
              },
              output: "spawned ui-worker-1, ui-worker-2",
            },
            {
              id: "t-model",
              type: "toolExecution",
              toolCallId: "c-model",
              toolName: "swarm",
              status: "completed",
              input: { action: "model", name: "ui-worker-1", model: "gemini-2.5-pro" },
              output: "switched",
            },
            {
              id: "t-kill",
              type: "toolExecution",
              toolCallId: "c-kill",
              toolName: "swarm",
              status: "completed",
              input: { action: "kill", name: "ui-worker-2" },
              output: "killed",
            },
            {
              id: "t-post",
              type: "toolExecution",
              toolCallId: "c-post",
              toolName: "post_message",
              status: "completed",
              input: { text: "@ui-worker-1 ship Board tab first" },
              output: '{"status":"posted","seq":10}',
            },
            {
              id: "t-send",
              type: "toolExecution",
              toolCallId: "c-send",
              toolName: "send_message",
              status: "completed",
              input: { Recipient: "ui-worker-1", Message: "Check filter pills" },
              output: "sent",
            },
            {
              id: "t-read-1",
              type: "toolExecution",
              toolCallId: "c-read-1",
              toolName: "read_board",
              status: "completed",
              input: { since: 0 },
              output: JSON.stringify({
                messages: [
                  {
                    seq: 11,
                    agent: "ui-worker-1",
                    text: "@coordinator [done] Board tab complete",
                    time: "2026-11-28 21:45:00",
                  },
                ],
              }),
            },
            // Repeated read_board with same message must NOT duplicate!
            {
              id: "t-read-2",
              type: "toolExecution",
              toolCallId: "c-read-2",
              toolName: "read_board",
              status: "completed",
              input: { since: 0 },
              output: JSON.stringify({
                messages: [
                  {
                    seq: 11,
                    agent: "ui-worker-1",
                    text: "@coordinator [done] Board tab complete",
                    time: "2026-11-28 21:45:00",
                  },
                ],
              }),
            },
            // Task ledger snapshot #1 (superseded by #2)
            {
              id: "t-ledger-1",
              type: "toolExecution",
              toolCallId: "c-ledger-1",
              toolName: "task_ledger.update",
              status: "completed",
              input: {
                tasks: [
                  { id: "l-1", content: "Wire store", status: "pending" },
                  { id: "l-2", content: "Run typecheck", status: "pending" },
                ],
              },
            },
            // Task ledger snapshot #2 (wins!)
            {
              id: "t-ledger-2",
              type: "toolExecution",
              toolCallId: "c-ledger-2",
              toolName: "task_ledger.update",
              status: "completed",
              input: {
                tasks: [
                  { id: "l-1", content: "Wire store", status: "completed", evidence: "Tests green" },
                  { id: "l-2", content: "Run typecheck", status: "in_progress" },
                ],
              },
            },
          ],
        },
      ],
    });

    const snapshot = selectThreadSwarmSnapshot({
      threadId: "thread-orch",
      thread,
    });

    expect(snapshot.title).toBe("Desktop Swarm Panel");
    expect(snapshot.mode).toBe("orchestrator");

    // Coordinator + 2 sharded workers ONLY (no duplicate unsharded "ui-worker" owner!).
    expect(snapshot.owners.map((o) => o.handle).toSorted()).toEqual(["coordinator", "ui-worker-1", "ui-worker-2"]);
    const coordinator = snapshot.owners.find((o) => o.role === "coordinator");
    const w1 = snapshot.owners.find((o) => o.handle === "ui-worker-1");
    const w2 = snapshot.owners.find((o) => o.handle === "ui-worker-2");
    expect(w1).toMatchObject({
      model: "gemini-2.5-pro",
      destination: { kind: "local_worktree", label: "share" },
    });
    expect(w2?.status).toBe("cancelled");

    // Sharded delegation issues + latest task_ledger snapshot (2 + 2 = 4 issues, not 6).
    expect(snapshot.issues).toHaveLength(4);
    expect(snapshot.issues.find((i) => i.title === "Build Board tab")?.ownerHandle).toBe("ui-worker-1");
    expect(snapshot.issues.find((i) => i.title === "Build Issues tab")?.status).toBe("failed");
    expect(snapshot.issues.find((i) => i.title === "Wire store")).toMatchObject({
      source: "task_ledger",
      status: "completed",
      evidence: "Tests green",
      ownerId: coordinator?.id,
      ownerHandle: "coordinator",
      ownerName: "Coordinator",
    });
    expect(snapshot.issues.find((i) => i.title === "Run typecheck")).toMatchObject({
      source: "task_ledger",
      status: "in_progress",
      ownerId: coordinator?.id,
      ownerHandle: "coordinator",
    });
    expect(coordinator?.issueCount).toBe(2);
    expect(coordinator?.activeIssueCount).toBe(1);

    // read_board message deduplicated across two reads.
    const donePosts = snapshot.board.filter((e) => e.text.includes("Board tab complete"));
    expect(donePosts).toHaveLength(1);
    expect(donePosts[0]).toMatchObject({
      fromHandle: "ui-worker-1",
      toHandles: ["coordinator"],
      kind: "final_answer",
    });

    // post_message mention resolved to ownerId.
    const postEntry = snapshot.board.find((e) => e.text.includes("ship Board tab first"));
    expect(postEntry?.toHandles).toEqual(["ui-worker-1"]);
    expect(postEntry?.toOwnerIds).toEqual([w1?.id]);
  });

  test("marks mode as mixed when native team and fanout traces coexist", () => {
    const team: TeamDescriptor = {
      id: "team-mix",
      leadThreadId: "thread-mix",
      members: [
        { id: "lead", role: "lead", name: "Lead", threadId: "thread-mix", status: "idle" },
        {
          id: "member-1",
          role: "teammate",
          name: "alpha",
          threadId: "thread-alpha",
          parentThreadId: "thread-mix",
          status: "completed",
        },
      ],
      tasks: [],
    };
    const fanoutTrace: SubagentTraceView = {
      traceId: "trace-fanout-1",
      parent: { threadId: "thread-mix", turnId: "turn-1" },
      childThreadId: "thread-fanout-child",
      childTurnId: "ct-1",
      title: "Quick search",
      role: "scout",
      status: "completed",
      elapsedMs: 1200,
      createdAt: 1000,
      updatedAt: 2200,
    };

    const snapshot = selectThreadSwarmSnapshot({
      threadId: "thread-mix",
      thread: makeThread({ id: "thread-mix" }),
      swarmTeamsById: { "team-mix": team },
      swarmTeamIdsByThread: { "thread-mix": ["team-mix"] },
      nativeTraces: [fanoutTrace],
    });

    expect(snapshot.mode).toBe("mixed");
    expect(snapshot.owners).toHaveLength(3);
    expect(snapshot.counts.ownersTotal).toBe(3);
    expect(snapshot.counts.ownersActive).toBe(0);
    expect(snapshot.isLive).toBe(false);
  });

  test("handles agent_message_board release and handoff transitions and native spawn_agent/followup_task dispatches", () => {
    const leadThread = makeThread({
      id: "thread-dispatch",
      turns: [
        {
          id: "turn-1",
          itemsView: "default",
          status: "completed",
          startedAt: Date.parse("2026-11-28T21:00:00Z"),
          completedAt: Date.parse("2026-11-28T21:00:10Z"),
          items: [
            {
              id: "s-1",
              type: "toolExecution",
              toolCallId: "cs-1",
              toolName: "spawn_agent",
              status: "completed",
              input: {
                task_name: "alpha",
                agent_type: "coder",
                model: "claude-sonnet-4",
                message: "Implement tokenizer",
              },
              output: "spawned subagent /root/alpha (thread thread-alpha)",
            },
            {
              id: "s-2",
              type: "toolExecution",
              toolCallId: "cs-2",
              toolName: "followup_task",
              status: "completed",
              input: { target: "/root/alpha", message: "Also support UTF-8 escapes" },
              output: "assigned follow-up to agent /root/alpha",
            },
            {
              id: "b-1",
              type: "toolExecution",
              toolCallId: "cb-1",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "post" },
              output: JSON.stringify({
                id: "post-handoff",
                channel: "core",
                author: "lead",
                text: "Verify UTF-8 escape table",
                reply_to: null,
                work: { status: "open" },
                created_at: "2026-11-28T21:00:05Z",
              }),
            },
          ],
        },
        {
          id: "turn-2",
          itemsView: "default",
          status: "completed",
          startedAt: Date.parse("2026-11-28T21:01:00Z"),
          completedAt: Date.parse("2026-11-28T21:01:10Z"),
          items: [
            {
              id: "b-2",
              type: "toolExecution",
              toolCallId: "cb-2",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "claim" },
              output: JSON.stringify({
                id: "post-handoff",
                channel: "core",
                author: "lead",
                text: "Verify UTF-8 escape table",
                reply_to: null,
                work: { status: "claimed", owner: "alpha" },
                created_at: "2026-11-28T21:00:05Z",
              }),
            },
            {
              id: "b-3",
              type: "toolExecution",
              toolCallId: "cb-3",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "release" },
              output: JSON.stringify({
                id: "post-handoff",
                channel: "core",
                author: "lead",
                text: "Verify UTF-8 escape table",
                reply_to: null,
                work: { status: "open" },
                created_at: "2026-11-28T21:00:05Z",
              }),
            },
            {
              id: "b-4",
              type: "toolExecution",
              toolCallId: "cb-4",
              toolName: "agent_message_board",
              status: "completed",
              input: { action: "handoff" },
              output: JSON.stringify({
                id: "post-handoff",
                channel: "core",
                author: "lead",
                text: "Verify UTF-8 escape table",
                reply_to: null,
                work: { status: "claimed", owner: "alpha" },
                created_at: "2026-11-28T21:00:05Z",
              }),
            },
          ],
        },
      ],
    });

    const snapshot = selectThreadSwarmSnapshot({
      threadId: "thread-dispatch",
      thread: leadThread,
    });

    expect(snapshot.mode).toBe("team");
    const alpha = snapshot.owners.find((o) => o.handle === "alpha");
    expect(alpha).toMatchObject({
      childThreadId: "thread-alpha",
      agentPath: "/root/alpha",
      roleLabel: "Coder",
      model: "claude-sonnet-4",
    });

    const handoffIssue = snapshot.issues.find((i) => i.postId === "post-handoff");
    expect(handoffIssue).toMatchObject({
      status: "in_progress",
      ownerHandle: "alpha",
      channel: "core",
    });
    expect(snapshot.board.some((e) => e.kind === "handoff" && e.toHandles.includes("alpha"))).toBe(true);
    expect(snapshot.board.some((e) => e.text === "Also support UTF-8 escapes" && e.toHandles.includes("alpha"))).toBe(
      true,
    );
  });

  test("assigns standalone lead-thread task_ledger.update issues to the synthetic coordinator", () => {
    const thread = makeThread({
      id: "thread-ledger-only",
      turns: [
        {
          id: "turn-1",
          itemsView: "default",
          status: "completed",
          startedAt: 1_764_364_100_000,
          completedAt: 1_764_364_120_000,
          items: [
            {
              id: "ledger-1",
              type: "toolExecution",
              toolCallId: "cl-1",
              toolName: "task_ledger.update",
              status: "completed",
              input: {
                tasks: [
                  { id: "a", content: "Prepare migration", status: "in_progress" },
                  { id: "b", content: "Verify rollback", status: "blocked" },
                ],
              },
            },
          ],
        },
      ],
    });

    const snapshot = selectThreadSwarmSnapshot({ threadId: "thread-ledger-only", thread });
    expect(snapshot.hasSwarmData).toBe(true);
    expect(snapshot.owners).toHaveLength(1);
    const coordinator = snapshot.owners[0];
    expect(coordinator).toMatchObject({
      role: "coordinator",
      handle: "coordinator",
      issueCount: 2,
      activeIssueCount: 2,
    });
    expect(snapshot.issues).toHaveLength(2);
    expect(snapshot.issues[0]).toMatchObject({
      source: "task_ledger",
      title: "Prepare migration",
      status: "in_progress",
      ownerId: coordinator.id,
      ownerHandle: "coordinator",
      ownerName: "Coordinator",
    });
    expect(snapshot.issues[1]).toMatchObject({
      source: "task_ledger",
      title: "Verify rollback",
      status: "blocked",
      ownerId: coordinator.id,
      ownerHandle: "coordinator",
    });
  });
});
