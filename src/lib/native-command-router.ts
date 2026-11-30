import { nativeCommandInvocation, planNativeCommand } from "@/lib/native-commands";
import { errorMessage } from "@/lib/error-message";
import { collectOtherBackendModels } from "@/lib/model-picker";
import {
  errorOutput,
  formatAgentsOutput,
  formatBackendsOutput,
  formatProcessesOutput,
  formatTasksOutput,
  formatWorkflowsOutput,
  infoOutput,
  successOutput,
  warningOutput,
  type NativeCommandOutput,
} from "@/lib/native-command-formatters";
import type { CommandInvocation } from "@/lib/roder-commands";
import { visibleModelsFor } from "@/lib/roder-models";
import { useRoderStore } from "@/stores/roder-store";
import type {
  AgentBackendId,
  AgentBackendStatus,
  AgentsListResult,
  ConversationMessage,
  DesktopAttachment,
  ProcessesListResult,
  ProcessesStopAllResult,
  ProcessesStopResult,
  RoderModel,
  TasksListResult,
  ThreadCompactResult,
  ThreadForkOptions,
  ThreadForkResult,
  ThreadGoalClearResult,
  ThreadGoalSetParams,
  ThreadGoalSetResult,
  WorkflowsListResult,
} from "@/types/roder";

export type LocalTranscriptOffset = {
  threadId: string;
  hiddenMessageCount: number;
};

export type NativeCommandRouterState = {
  activeBackend?: AgentBackendId;
  activeThreadBusy: boolean;
  activeThreadId: string;
  agentBackends?: Partial<
    Record<AgentBackendId, Pick<AgentBackendStatus, "id" | "name" | "connected" | "state" | "modelCount">>
  >;
  allBackendModels?: RoderModel[];
  latestTurnId?: string;
  messages: ConversationMessage[];
  models: RoderModel[];
};

export type NativeCommandRouterActions = {
  closeModelPicker: () => void;
  openModelPicker: () => void;
  selectAgentBackend?: (backend: AgentBackendId) => Promise<unknown>;
  selectThread?: (threadId: string) => Promise<void>;
  sendPrompt: (prompt: string, attachments: DesktopAttachment[]) => Promise<void>;
  setCommandOutput: (output: NativeCommandOutput | null) => void;
  setLocalTranscriptOffset: (offset: LocalTranscriptOffset) => void;
  setSelectedModel: (modelId: string, modelProvider?: string) => void | Promise<void>;
};

export type NativeCommandRouterIpc = {
  clearThreadGoal?: (threadId: string) => Promise<ThreadGoalClearResult>;
  compactThread?: (threadId: string, turnId?: string, preserveHint?: string) => Promise<ThreadCompactResult>;
  createGoal?: (threadId: string, objective: string) => Promise<{ text: string; data: unknown; is_error: boolean }>;
  forkThread?: (threadId: string, options?: ThreadForkOptions) => Promise<ThreadForkResult>;
  listAgents: () => Promise<AgentsListResult>;
  listProcesses: (includeCompleted?: boolean) => Promise<ProcessesListResult>;
  listTasks: () => Promise<TasksListResult>;
  listWorkflows?: (options?: { threadId?: string; includeTerminal?: boolean }) => Promise<WorkflowsListResult>;
  setThreadGoal?: (threadId: string, params: ThreadGoalSetParams) => Promise<ThreadGoalSetResult>;
  stopAllProcesses: (reason?: string) => Promise<ProcessesStopAllResult>;
  stopProcess: (processId: string, reason?: string) => Promise<ProcessesStopResult>;
};

export async function runNativeCommandInvocation({
  actions,
  invocation,
  ipc,
  state,
}: {
  actions: NativeCommandRouterActions;
  invocation: CommandInvocation;
  ipc: NativeCommandRouterIpc;
  state: NativeCommandRouterState;
}): Promise<boolean> {
  const nativeInvocation = nativeCommandInvocation(invocation.name, invocation.arguments);
  if (!nativeInvocation) {
    return false;
  }

  try {
    const runtimeStore =
      typeof window !== "undefined" && typeof window.roderDesktop?.request === "function"
        ? useRoderStore.getState()
        : null;
    const activeBackend = state.activeBackend ?? runtimeStore?.activeBackend;
    const agentBackends = state.agentBackends ?? runtimeStore?.agentBackends;
    const allBackendModels =
      state.allBackendModels ??
      (runtimeStore && activeBackend
        ? collectOtherBackendModels({
            activeBackend,
            agentBackends: runtimeStore.agentBackends,
            roderModels: visibleModelsFor(runtimeStore.models, runtimeStore.hiddenModelIds),
            roderProviders: runtimeStore.providers,
          })
        : undefined);
    const latestTurnId =
      state.latestTurnId ??
      (state.activeThreadId ? runtimeStore?.threadDetails?.[state.activeThreadId]?.turns?.at(-1)?.id : undefined);
    const selectAgentBackend = actions.selectAgentBackend ?? runtimeStore?.selectAgentBackend;
    const selectThread =
      actions.selectThread ??
      (runtimeStore?.selectThread
        ? async (nextThreadId: string) => runtimeStore.selectThread(nextThreadId)
        : undefined);

    const result = planNativeCommand(nativeInvocation, state.models, {
      allBackendModels,
    });
    actions.closeModelPicker();

    switch (result.type) {
      case "output":
        actions.setCommandOutput(result.output);
        return true;
      case "openModelPicker":
        actions.setCommandOutput(null);
        actions.openModelPicker();
        return true;
      case "selectModel": {
        if (result.backend && activeBackend && result.backend !== activeBackend) {
          if (!selectAgentBackend) {
            actions.setCommandOutput(
              errorOutput("Backend switch unavailable", `Cannot switch to ${result.backend} from this view.`),
            );
            return true;
          }
          await selectAgentBackend(result.backend);
        }
        await actions.setSelectedModel(result.modelId, result.modelProvider);
        actions.setCommandOutput(null);
        return true;
      }
      case "backend": {
        const currentBackend = activeBackend ?? "roder";
        if (!result.backend) {
          actions.setCommandOutput(formatBackendsOutput(currentBackend, agentBackends ?? {}));
          return true;
        }
        if (result.backend === currentBackend) {
          actions.setCommandOutput(infoOutput("Backend unchanged", `Already using ${result.backend}.`));
          return true;
        }
        if (!selectAgentBackend) {
          actions.setCommandOutput(
            errorOutput("Backend switch unavailable", `Cannot switch to ${result.backend} from this view.`),
          );
          return true;
        }
        await selectAgentBackend(result.backend);
        actions.setCommandOutput(successOutput("Backend switched", `Active backend is now ${result.backend}.`));
        return true;
      }
      case "compact": {
        if (!state.activeThreadId) {
          actions.setCommandOutput(errorOutput("No active thread", "Start a thread before compacting context."));
          return true;
        }
        if (state.activeThreadBusy) {
          actions.setCommandOutput(errorOutput("Compaction unavailable", "Wait for the current run to finish first."));
          return true;
        }
        if (!ipc.compactThread) {
          actions.setCommandOutput(
            errorOutput("Compaction unavailable", "Compaction is not supported by this server."),
          );
          return true;
        }
        const compacted = await ipc.compactThread(state.activeThreadId, latestTurnId ?? "", result.preserveHint);
        actions.setCommandOutput(
          compacted.compacted
            ? successOutput(
                "Context compacted",
                `Estimated tokens: ${compacted.estimatedTokensBefore.toLocaleString()} -> ${compacted.estimatedTokensAfter.toLocaleString()}.`,
              )
            : warningOutput("Compaction skipped", compacted.reason || "No context was compacted."),
        );
        return true;
      }
      case "fork": {
        if (!state.activeThreadId) {
          actions.setCommandOutput(errorOutput("No active thread", "Start a thread before forking."));
          return true;
        }
        if (!ipc.forkThread) {
          actions.setCommandOutput(errorOutput("Fork unavailable", "Thread forking is not supported by this server."));
          return true;
        }
        const forked = await ipc.forkThread(state.activeThreadId, {
          name: result.name,
          fromTurnId: latestTurnId || undefined,
        });
        if (forked.thread?.id && selectThread) {
          await selectThread(forked.thread.id);
        }
        actions.setCommandOutput(
          successOutput("Thread forked", forked.thread?.name || forked.thread?.id || "Created a new forked thread."),
        );
        return true;
      }
      case "workflows": {
        if (!ipc.listWorkflows) {
          actions.setCommandOutput(errorOutput("Workflows unavailable", "Workflows are not supported by this server."));
          return true;
        }
        const listed = await ipc.listWorkflows({
          threadId: state.activeThreadId || undefined,
          includeTerminal: true,
        });
        actions.setCommandOutput(formatWorkflowsOutput(listed.runs));
        return true;
      }
      case "clear":
        actions.setCommandOutput(null);
        actions.setLocalTranscriptOffset({
          threadId: state.activeThreadId || "new-thread",
          hiddenMessageCount: state.messages.length,
        });
        return true;
      case "retry": {
        if (state.activeThreadBusy) {
          actions.setCommandOutput(errorOutput("Retry unavailable", "Wait for the current run to finish first."));
          return true;
        }
        const lastUserMessage = [...state.messages]
          .reverse()
          .find((message) => message.role === "user" && message.text.trim());
        if (!lastUserMessage) {
          actions.setCommandOutput(errorOutput("Nothing to retry yet."));
          return true;
        }
        actions.setCommandOutput(null);
        await actions.sendPrompt(lastUserMessage.text, []);
        return true;
      }
      case "agents":
        actions.setCommandOutput(formatAgentsOutput((await ipc.listAgents()).agents));
        return true;
      case "tasks":
        actions.setCommandOutput(formatTasksOutput((await ipc.listTasks()).tasks));
        return true;
      case "goal": {
        if (!state.activeThreadId) {
          actions.setCommandOutput(errorOutput("No active thread", "Start a thread before setting a goal."));
          return true;
        }
        if (ipc.setThreadGoal) {
          const updated = await ipc.setThreadGoal(state.activeThreadId, { objective: result.objective });
          actions.setCommandOutput(successOutput("Goal set", updated.goal?.objective || result.objective));
          return true;
        }
        if (ipc.createGoal) {
          const created = await ipc.createGoal(state.activeThreadId, result.objective);
          actions.setCommandOutput(
            created.is_error
              ? errorOutput("Goal not set", created.text || "The app-server rejected the goal update.")
              : successOutput("Goal set", result.objective),
          );
          return true;
        }
        actions.setCommandOutput(errorOutput("Goal unavailable", "Goal management is not supported by this server."));
        return true;
      }
      case "clearGoal": {
        if (!state.activeThreadId) {
          actions.setCommandOutput(errorOutput("No active thread", "Start a thread before clearing its goal."));
          return true;
        }
        if (!ipc.clearThreadGoal) {
          actions.setCommandOutput(errorOutput("Goal unavailable", "Clearing goals is not supported by this server."));
          return true;
        }
        const cleared = await ipc.clearThreadGoal(state.activeThreadId);
        actions.setCommandOutput(
          cleared.cleared
            ? successOutput("Goal cleared", "Removed the active goal for this thread.")
            : infoOutput("No active goal", "This thread does not have a goal set."),
        );
        return true;
      }
      case "processes":
        actions.setCommandOutput(formatProcessesOutput((await ipc.listProcesses(result.includeCompleted)).processes));
        return true;
      case "stopProcess": {
        const stopped = await ipc.stopProcess(result.processId, "Stopped from desktop slash command");
        actions.setCommandOutput(
          stopped.result.stopped
            ? successOutput("Process stopped", result.processId)
            : errorOutput("Process was not stopped", result.processId),
        );
        return true;
      }
      case "stopAllProcesses": {
        const stopped = await ipc.stopAllProcesses("Stopped from desktop slash command");
        const count = stopped.results.filter((item) => item.stopped).length;
        actions.setCommandOutput(
          count > 0
            ? successOutput("Processes stopped", `${count} stopped.`)
            : errorOutput("No processes stopped", "No running processes matched."),
        );
        return true;
      }
      default: {
        const exhaustive: never = result;
        return exhaustive;
      }
    }
  } catch (error) {
    actions.closeModelPicker();
    actions.setCommandOutput(errorOutput("Command failed", errorMessage(error)));
    return true;
  }
}
