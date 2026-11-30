import { roderIpc } from "@/lib/roder-ipc";
import { messagesFromThread } from "@/lib/roder-thread";
import { mergeHydratedSubagentTraces, reduceSubagentTraceNotification } from "@/lib/subagent-traces";
import { hydrateSwarmTeamRead, hydrateSwarmTeams, reduceSwarmNotification } from "@/lib/swarm-state";
import type { RoderTurn } from "@/types/roder";
import type { SwarmStoreSlice } from "@/types/swarm";
import { isRecord, threadForState } from "./helpers";
import type { RoderStore, RoderStoreGet, RoderStoreSet } from "./types";

const SUBAGENT_TRACE_METHODS = new Set([
  "turn/subagentTraceCreated",
  "turn/subagentTraceDelta",
  "turn/subagentTraceStatusChanged",
  "turn/subagentTraceCompleted",
  "turn/subagentTraceFailed",
  "team/started",
  "team/member/started",
  "team/member/statusChanged",
  "team/member/messageDelta",
  "team/member/completed",
]);

const SWARM_NOTIFICATION_METHODS = new Set([
  "team/started",
  "team/member/started",
  "team/member/statusChanged",
  "team/member/messageDelta",
  "team/member/completed",
  "team/cleanupCompleted",
  "agentSwarm/started",
  "agentSwarm/progress",
  "agentSwarm/completed",
]);

function swarmStoreSliceFromState(state: RoderStore): SwarmStoreSlice {
  return {
    swarmTeamsById: state.swarmTeamsById,
    swarmTeamIdsByThread: state.swarmTeamIdsByThread,
    swarmMailboxByTeamId: state.swarmMailboxByTeamId,
    swarmProgressByThread: state.swarmProgressByThread,
  };
}

function lastMessageIdForThread(state: RoderStore, threadId: string): string | null {
  if (!threadId) {
    return null;
  }
  const messages = messagesFromThread(threadForState(state, threadId));
  return messages.at(-1)?.id ?? null;
}

function subagentNotificationThreadId(params: Record<string, unknown>): string | null {
  const summary = isRecord(params.summary) ? params.summary : null;
  const delta = isRecord(params.delta) ? params.delta : null;
  const parent =
    (summary && isRecord(summary.parent) ? summary.parent : null) ||
    (delta && isRecord(delta.parent) ? delta.parent : null) ||
    (isRecord(params.parent) ? params.parent : null);
  if (!parent) {
    return null;
  }
  const threadId = parent.threadId ?? parent.thread_id;
  return typeof threadId === "string" && threadId ? threadId : null;
}

function teamNotificationThreadId(
  params: Record<string, unknown>,
  teamLeadThreadByTeamId: Record<string, string>,
): string | null {
  const team = isRecord(params.team) ? params.team : null;
  if (team) {
    const leadThreadId = team.leadThreadId ?? team.lead_thread_id;
    if (typeof leadThreadId === "string" && leadThreadId) {
      return leadThreadId;
    }
  }
  const member = isRecord(params.member) ? params.member : null;
  if (member) {
    const parentThreadId = member.parentThreadId ?? member.parent_thread_id;
    if (typeof parentThreadId === "string" && parentThreadId) {
      return parentThreadId;
    }
  }
  const teamId = params.teamId ?? params.team_id;
  if (typeof teamId === "string" && teamId && teamLeadThreadByTeamId[teamId]) {
    return teamLeadThreadByTeamId[teamId];
  }
  return null;
}

export function reduceSubagentAndSwarmNotification(
  state: RoderStore,
  method: string,
  params: Record<string, unknown>,
): { handled: boolean; patch: Partial<RoderStore> | null } {
  const isSubagentTraceMethod = SUBAGENT_TRACE_METHODS.has(method);
  const isSwarmMethod = SWARM_NOTIFICATION_METHODS.has(method);
  if (!isSubagentTraceMethod && !isSwarmMethod) {
    return { handled: false, patch: null };
  }

  const fallbackThreadId = state.activeThreadId || null;
  const teamFallbackThreadId = teamNotificationThreadId(params, state.teamLeadThreadByTeamId) ?? fallbackThreadId;
  let subagentPatch: Partial<RoderStore> | null = null;
  if (isSubagentTraceMethod) {
    const threadIdForLifecycle = subagentNotificationThreadId(params) ?? teamFallbackThreadId ?? "";
    const afterMessageId = lastMessageIdForThread(state, threadIdForLifecycle);
    subagentPatch = reduceSubagentTraceNotification(
      {
        subagentTracesByThread: state.subagentTracesByThread,
        subagentLifecycleByThread: state.subagentLifecycleByThread,
        teamLeadThreadByTeamId: state.teamLeadThreadByTeamId,
        teamMemberTitlesByKey: state.teamMemberTitlesByKey,
      },
      method,
      params,
      afterMessageId,
      {
        fallbackThreadId,
        resolveThreadTitle: (threadId) =>
          state.threadDetails[threadId]?.preview ??
          state.threads.find((thread) => thread.id === threadId)?.preview ??
          null,
      },
    );
  }

  const swarmPatch = isSwarmMethod
    ? reduceSwarmNotification(swarmStoreSliceFromState(state), method, params, {
        fallbackThreadId: teamFallbackThreadId,
      })
    : null;

  if (!subagentPatch && !swarmPatch) {
    return { handled: true, patch: null };
  }
  return { handled: true, patch: { ...subagentPatch, ...swarmPatch } };
}

async function refreshSwarmTeam(teamId: string, set: RoderStoreSet): Promise<void> {
  try {
    const readResult = await roderIpc.readTeam(teamId);
    if (!readResult) {
      return;
    }
    set((state) =>
      hydrateSwarmTeamRead(swarmStoreSliceFromState(state), readResult.team ?? null, readResult.messages ?? []),
    );
  } catch {
    // Non-fatal: the member action already succeeded; live notifications will converge state.
  }
}

export async function hydrateSubagentTracesForThread(
  threadId: string,
  turns: RoderTurn[],
  get: RoderStoreGet,
  set: RoderStoreSet,
): Promise<void> {
  const methods = get().status.appServerMethods ?? [];
  if (methods.length > 0 && !methods.includes("turn/subagentTraces/list")) {
    return;
  }
  const turnIds = turns.map((turn) => turn.id).filter(Boolean);
  if (turnIds.length === 0) {
    return;
  }
  try {
    const pages = [];
    for (let offset = 0; offset < turnIds.length; offset += 4) {
      const batch = await Promise.all(
        turnIds.slice(offset, offset + 4).map(async (turnId) => {
          try {
            return await roderIpc.listSubagentTraces(threadId, turnId);
          } catch {
            // Older binaries or missing turns should not block thread selection.
            return { traces: [] };
          }
        }),
      );
      pages.push(...batch);
    }
    const summaries = pages.flatMap((page) => page.traces ?? []);
    if (summaries.length === 0) {
      return;
    }
    set((state) => {
      if (state.activeThreadId !== threadId && !state.threadDetails[threadId]) {
        return {};
      }
      return {
        subagentTracesByThread: {
          ...state.subagentTracesByThread,
          [threadId]: mergeHydratedSubagentTraces(state.subagentTracesByThread[threadId] ?? [], summaries),
        },
      };
    });
  } catch {
    // Tolerate absent methods (-32601) and transient list failures.
  }
}

export function createSwarmActions(
  set: RoderStoreSet,
  get: RoderStoreGet,
): Pick<RoderStore, "hydrateSwarmForThread" | "sendSwarmMemberMessage" | "interruptSwarmMember"> {
  return {
    hydrateSwarmForThread: async (threadId) => {
      if (!threadId) {
        return;
      }
      const methods = get().status.appServerMethods ?? [];
      if (!methods.includes("team/list") || !methods.includes("team/read")) {
        return;
      }
      try {
        const listed = await roderIpc.listTeams();
        const teams = Array.isArray(listed?.data) ? listed.data : [];
        const matched = teams.filter(
          (team) =>
            team.leadThreadId === threadId ||
            team.members.some((member) => member.threadId === threadId || member.parentThreadId === threadId),
        );
        if (matched.length === 0) {
          return;
        }
        set((state) => hydrateSwarmTeams(swarmStoreSliceFromState(state), matched));

        const reads = await Promise.all(
          matched.map(async (team) => {
            try {
              return await roderIpc.readTeam(team.id);
            } catch {
              return null;
            }
          }),
        );

        set((state) => {
          let slice = swarmStoreSliceFromState(state);
          let changed = false;
          for (const readResult of reads) {
            if (!readResult) {
              continue;
            }
            const patch = hydrateSwarmTeamRead(slice, readResult.team ?? null, readResult.messages ?? []);
            if (Object.keys(patch).length > 0) {
              slice = { ...slice, ...patch };
              changed = true;
            }
          }
          return changed ? slice : {};
        });
      } catch {
        // Tolerate absent team methods (-32601) and transient hydration failures.
      }
    },
    sendSwarmMemberMessage: async (teamId, memberId, text) => {
      const trimmed = text.trim();
      if (!teamId || !memberId || !trimmed) {
        return;
      }
      await roderIpc.messageTeamMember({ teamId, memberId, text: trimmed });
      await refreshSwarmTeam(teamId, set);
    },
    interruptSwarmMember: async (teamId, memberId, turnId) => {
      if (!teamId || !memberId) {
        return;
      }
      await roderIpc.interruptTeamMember({
        teamId,
        memberId,
        ...(turnId ? { turnId } : {}),
      });
      await refreshSwarmTeam(teamId, set);
    },
  };
}
