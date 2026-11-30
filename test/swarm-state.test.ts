import { describe, expect, test } from "vitest";
import {
  emptySwarmStoreSlice,
  hydrateSwarmTeamRead,
  hydrateSwarmTeams,
  reduceSwarmNotification,
} from "@/lib/swarm-state";
import type { SwarmStoreSlice, TeamDescriptor, TeamMailboxMessage } from "@/types/swarm";

function applyPatch(slice: SwarmStoreSlice, patch: Partial<SwarmStoreSlice> | null): SwarmStoreSlice {
  return patch ? { ...slice, ...patch } : slice;
}

describe("swarm-state reducer", () => {
  test("emptySwarmStoreSlice initializes empty collections", () => {
    expect(emptySwarmStoreSlice()).toEqual({
      swarmTeamsById: {},
      swarmTeamIdsByThread: {},
      swarmMailboxByTeamId: {},
      swarmProgressByThread: {},
    });
  });

  test("reduces team/started preserving lead, members, tasks, displayMode, and thread indexes", () => {
    const initial = emptySwarmStoreSlice();
    const patch = reduceSwarmNotification(initial, "team/started", {
      timestamp: "2026-11-28T21:00:00Z",
      team: {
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
            currentTurnId: "turn-1",
            modelProvider: "anthropic",
            model: "claude-sonnet-4",
            policyMode: "default",
            status: "running",
            paneId: null,
          },
          {
            id: "member-1",
            role: "teammate",
            name: "parser:coder",
            taskName: "parser",
            agentPath: "/root/parser",
            threadId: "thread-parser",
            parentThreadId: "thread-lead",
            currentTurnId: "turn-2",
            modelProvider: "anthropic",
            model: "claude-sonnet-4",
            policyMode: "default",
            status: "running",
            paneId: null,
          },
        ],
        tasks: [
          {
            id: "task-1",
            title: "Audit parser edge cases",
            status: "in_progress",
            assigneeMemberId: "member-1",
          },
        ],
      },
    });

    const next = applyPatch(initial, patch);
    const team = next.swarmTeamsById["team-1"];
    expect(team).toBeDefined();
    expect(team.displayMode).toBe("in_process");
    expect(team.members.map((m) => m.id)).toEqual(["lead", "member-1"]);
    expect(team.members[0]?.role).toBe("lead");
    expect(team.members[1]?.agentPath).toBe("/root/parser");
    expect(team.tasks).toEqual([
      {
        id: "task-1",
        title: "Audit parser edge cases",
        status: "in_progress",
        assigneeMemberId: "member-1",
      },
    ]);
    expect(next.swarmTeamIdsByThread["thread-lead"]).toEqual(["team-1"]);
    expect(next.swarmTeamIdsByThread["thread-parser"]).toEqual(["team-1"]);
  });

  test("reduces team/member lifecycle notifications and team/cleanupCompleted", () => {
    let slice = emptySwarmStoreSlice();
    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "team/started", {
        timestamp: "2026-11-28T21:00:00Z",
        team: {
          id: "team-1",
          leadThreadId: "thread-lead",
          members: [{ id: "lead", role: "lead", name: "Lead", threadId: "thread-lead", status: "running" }],
          tasks: [],
        },
      }),
    );

    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "team/member/started", {
        teamId: "team-1",
        timestamp: "2026-11-28T21:00:05Z",
        member: {
          id: "member-1",
          role: "teammate",
          name: "scout",
          agentPath: "/root/scout",
          threadId: "thread-scout",
          parentThreadId: "thread-lead",
          status: "idle",
        },
      }),
    );

    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "team/member/messageDelta", {
        teamId: "team-1",
        memberId: "member-1",
        turnId: "turn-a",
        delta: "Inspecting ",
        timestamp: "2026-11-28T21:00:10Z",
      }),
    );
    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "team/member/messageDelta", {
        teamId: "team-1",
        memberId: "member-1",
        turnId: "turn-a",
        delta: "src/parser.ts",
        timestamp: "2026-11-28T21:00:11Z",
      }),
    );

    let scout = slice.swarmTeamsById["team-1"].members.find((m) => m.id === "member-1");
    expect(scout?.status).toBe("running");
    expect(scout?.latestDeltaText).toBe("Inspecting src/parser.ts");

    // New turn resets rolling delta text.
    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "team/member/messageDelta", {
        teamId: "team-1",
        memberId: "member-1",
        turnId: "turn-b",
        delta: "Writing fix",
        timestamp: "2026-11-28T21:00:15Z",
      }),
    );
    scout = slice.swarmTeamsById["team-1"].members.find((m) => m.id === "member-1");
    expect(scout?.latestDeltaText).toBe("Writing fix");

    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "team/member/statusChanged", {
        teamId: "team-1",
        memberId: "member-1",
        status: "blocked",
        timestamp: "2026-11-28T21:00:20Z",
      }),
    );
    expect(slice.swarmTeamsById["team-1"].members.find((m) => m.id === "member-1")?.status).toBe("blocked");

    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "team/member/completed", {
        teamId: "team-1",
        memberId: "member-1",
        turnId: "turn-b",
        status: "completed",
        finalMessage: "All parser tests pass",
        timestamp: "2026-11-28T21:00:30Z",
      }),
    );
    scout = slice.swarmTeamsById["team-1"].members.find((m) => m.id === "member-1");
    expect(scout?.status).toBe("completed");
    expect(scout?.finalMessage).toBe("All parser tests pass");
    expect(scout?.currentTurnId).toBeNull();

    // Add a second still-running member, then clean up team.
    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "team/member/started", {
        teamId: "team-1",
        member: {
          id: "member-2",
          role: "teammate",
          name: "verifier",
          threadId: "thread-verifier",
          parentThreadId: "thread-lead",
          status: "running",
        },
        timestamp: "2026-11-28T21:00:31Z",
      }),
    );

    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "team/cleanupCompleted", {
        teamId: "team-1",
        forced: false,
        timestamp: "2026-11-28T21:00:40Z",
      }),
    );

    const team = slice.swarmTeamsById["team-1"];
    expect(team.cleanedUp).toBe(true);
    expect(team.members.find((m) => m.id === "member-1")?.status).toBe("completed");
    expect(team.members.find((m) => m.id === "member-2")?.status).toBe("closed");
    expect(team.members.find((m) => m.id === "lead")?.status).toBe("closed");
  });

  test("reduces agentSwarm/* notifications with snake_case and camelCase wire payloads", () => {
    let slice = emptySwarmStoreSlice();

    // Wire snake_case payload matching backend-scout #5
    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "agentSwarm/started", {
        thread_id: "thread-1",
        turn_id: "turn-1",
        tool_id: "call-swarm-1",
        child_count: 3,
        timestamp: "2026-11-28T21:10:00Z",
      }),
    );
    expect(slice.swarmProgressByThread["thread-1"]).toEqual([
      {
        toolId: "call-swarm-1",
        threadId: "thread-1",
        turnId: "turn-1",
        total: 3,
        completed: 0,
        failed: 0,
        aborted: 0,
        active: true,
        updatedAt: Date.parse("2026-11-28T21:10:00Z"),
      },
    ]);

    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "agentSwarm/progress", {
        thread_id: "thread-1",
        turn_id: "turn-1",
        tool_id: "call-swarm-1",
        snapshot: { total: 3, completed: 1, failed: 1, aborted: 0 },
        timestamp: "2026-11-28T21:10:05Z",
      }),
    );
    expect(slice.swarmProgressByThread["thread-1"]?.[0]).toMatchObject({
      total: 3,
      completed: 1,
      failed: 1,
      aborted: 0,
      active: true,
    });

    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "agentSwarm/completed", {
        thread_id: "thread-1",
        turn_id: "turn-1",
        tool_id: "call-swarm-1",
        completed: 2,
        failed: 1,
        aborted: 0,
        timestamp: "2026-11-28T21:10:10Z",
      }),
    );
    expect(slice.swarmProgressByThread["thread-1"]?.[0]).toMatchObject({
      total: 3,
      completed: 2,
      failed: 1,
      aborted: 0,
      active: false,
    });

    // Defensive camelCase payload without prior started notification
    slice = applyPatch(
      slice,
      reduceSwarmNotification(slice, "agentSwarm/completed", {
        threadId: "thread-2",
        turnId: "turn-9",
        toolId: "call-swarm-2",
        completed: 4,
        failed: 0,
        aborted: 1,
        timestamp: "2026-11-28T21:11:00Z",
      }),
    );
    expect(slice.swarmProgressByThread["thread-2"]?.[0]).toMatchObject({
      toolId: "call-swarm-2",
      total: 5,
      completed: 4,
      failed: 0,
      aborted: 1,
      active: false,
    });
  });

  test("hydrates teams and team/read mailbox while deduplicating and sorting messages", () => {
    let slice = emptySwarmStoreSlice();
    slice = applyPatch(
      slice,
      reduceSwarmNotification(
        slice,
        "team/member/messageDelta",
        {
          teamId: "team-1",
          memberId: "member-1",
          turnId: "turn-1",
          delta: "Streaming output",
          timestamp: "2026-11-28T21:00:05Z",
        },
        { fallbackThreadId: "thread-lead" },
      ),
    );

    const hydratedTeam: TeamDescriptor = {
      id: "team-1",
      leadThreadId: "thread-lead",
      displayMode: "in_process",
      members: [
        { id: "lead", role: "lead", name: "Lead", threadId: "thread-lead", status: "idle" },
        {
          id: "member-1",
          role: "teammate",
          name: "alpha",
          threadId: "thread-alpha",
          parentThreadId: "thread-lead",
          status: "running",
        },
      ],
      tasks: [],
    };

    slice = applyPatch(slice, hydrateSwarmTeams(slice, [hydratedTeam]));
    // Live delta text preserved across hydration merge.
    expect(slice.swarmTeamsById["team-1"].members.find((m) => m.id === "member-1")?.latestDeltaText).toBe(
      "Streaming output",
    );
    expect(slice.swarmTeamIdsByThread["thread-lead"]).toEqual(["team-1"]);
    expect(slice.swarmTeamIdsByThread["thread-alpha"]).toEqual(["team-1"]);

    const messages: TeamMailboxMessage[] = [
      {
        id: "msg-2",
        teamId: "team-1",
        fromMemberId: "member-1",
        toMemberId: "lead",
        kind: "FINAL_ANSWER",
        text: "Finished analysis",
        delivered: true,
        timestamp: "2026-11-28T21:02:00Z",
      },
      {
        id: "msg-1",
        teamId: "team-1",
        fromMemberId: "lead",
        toMemberId: "member-1",
        kind: "NEW_TASK",
        text: "Analyze parser",
        delivered: true,
        timestamp: "2026-11-28T21:01:00Z",
      },
      // Duplicate ID should deduplicate cleanly.
      {
        id: "msg-1",
        teamId: "team-1",
        fromMemberId: "lead",
        toMemberId: "member-1",
        kind: "NEW_TASK",
        text: "Analyze parser",
        delivered: true,
        timestamp: "2026-11-28T21:01:00Z",
      },
    ];

    slice = applyPatch(slice, hydrateSwarmTeamRead(slice, hydratedTeam, messages));
    expect(slice.swarmMailboxByTeamId["team-1"].map((m) => m.id)).toEqual(["msg-1", "msg-2"]);

    // Null team with empty messages returns an empty patch without mutating existing teams.
    expect(hydrateSwarmTeamRead(slice, null, [])).toEqual({});
    expect(reduceSwarmNotification(slice, "thread/updated", {})).toBeNull();
  });
});
