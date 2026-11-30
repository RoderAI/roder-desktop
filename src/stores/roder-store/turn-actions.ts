import { commandInvocationText } from "@/lib/roder-commands";
import { roderIpc } from "@/lib/roder-ipc";
import {
  effectiveSelectedModel,
  resolveReasoningEffort,
  selectedModelProvider,
  selectedModelRecord,
} from "@/lib/roder-models";
import { activeTurnIdForThread, ensureTurnUserMessage, isThreadRunning, markThreadStatus } from "@/lib/roder-thread";
import { openingMessagePreviews } from "@/lib/roder-thread-titles";
import { resolveUtilityModel } from "@/lib/utility-model";
import type { AgentBackendId, QueuedPrompt, RoderThread } from "@/types/roder";
import {
  isUntitledThread,
  markThreadDetailStatus,
  modelsForBackend,
  optimisticThreadPreview,
  patchThreadPreviewFromPrompt,
  queueKeyForThread,
  removeQueuedPrompt,
  threadBackendFor,
  threadForState,
} from "./helpers";
import { configuredAutoOptionId } from "./model-helpers";
import { createThreadForPrompt } from "./thread-creation";
import { pruneThreadDetailsCache, upsertThreadDetailCache } from "./thread-details-lru";
import type { RoderStore, RoderStoreGet, RoderStoreSet } from "./types";

type TurnActions = Pick<
  RoderStore,
  "runCommandInvocation" | "addQueuedPrompt" | "removeQueuedPrompt" | "sendPrompt" | "steerPrompt" | "stopTurn"
>;

export function createTurnActions(set: RoderStoreSet, get: RoderStoreGet): TurnActions {
  return {
    runCommandInvocation: async (invocation) => {
      const name = invocation.name.trim();
      if (!name) {
        return;
      }

      const initialState = get();
      let threadId = initialState.activeThreadId;
      const activeThread =
        initialState.threadDetails[threadId] ?? initialState.threads.find((thread) => thread.id === threadId);
      let markedTurnStarting = false;

      if (!threadId && initialState.busy) {
        return;
      }
      if (threadId !== "" && isThreadRunning(activeThread)) {
        throw new Error("Thread is still running");
      }

      set({ busy: true, error: null });

      try {
        const commandText = commandInvocationText({ name, arguments: invocation.arguments });
        if (!threadId) {
          threadId = await createThreadForPrompt(set, get, commandText);
        } else {
          set((state) => patchThreadPreviewFromPrompt(state, threadId, commandText));
        }

        markedTurnStarting = true;
        set((state) => ({
          threads: markThreadStatus(state.threads, threadId, {
            type: "running",
            activeTurnId: null,
            activeFlags: [],
          }),
          threadDetails: markThreadDetailStatus(state.threadDetails, threadId, {
            type: "running",
            activeTurnId: null,
            activeFlags: [],
          }),
        }));

        const commandState = get();
        const thread = threadForState(commandState, threadId);
        const workspace = thread?.cwd || commandState.selectedWorkspaceCwd || commandState.status.cwd || undefined;
        const started = await roderIpc.runCommand({
          threadId,
          name,
          arguments: invocation.arguments,
          workspace,
        });
        if (typeof started.turn_id !== "string" || !started.turn_id) {
          throw new Error("roder app-server did not return a command turn");
        }
        set((state) => ({
          threads: markThreadStatus(state.threads, threadId, {
            type: "running",
            activeTurnId: started.turn_id,
            activeFlags: [],
          }),
          threadDetails: markThreadDetailStatus(state.threadDetails, threadId, {
            type: "running",
            activeTurnId: started.turn_id,
            activeFlags: [],
          }),
        }));
      } catch (error) {
        set((state) => {
          const idleStatus: RoderThread["status"] = { type: "idle", activeTurnId: null, activeFlags: [] };
          const nextThreads = markedTurnStarting
            ? markThreadStatus(state.threads, threadId, idleStatus)
            : state.threads;
          const nextDetails = markedTurnStarting
            ? markThreadDetailStatus(state.threadDetails, threadId, idleStatus)
            : state.threadDetails;
          const cached = markedTurnStarting
            ? pruneThreadDetailsCache({ ...state, threads: nextThreads, threadDetails: nextDetails })
            : { threadDetails: nextDetails };
          return {
            busy: false,
            error: (error as Error).message,
            threads: nextThreads,
            ...cached,
          };
        });
        throw error;
      }
    },

    addQueuedPrompt: (threadId, prompt, attachments = []) => {
      const text = prompt.trim();
      const queueKey = queueKeyForThread(threadId);
      const queuedPrompt: QueuedPrompt = {
        id: crypto.randomUUID(),
        prompt: text,
        attachments,
        createdAt: Date.now(),
      };
      set((state) => ({
        queuedPromptsByThread: {
          ...state.queuedPromptsByThread,
          [queueKey]: [...(state.queuedPromptsByThread[queueKey] ?? []), queuedPrompt],
        },
      }));
      return queuedPrompt;
    },

    removeQueuedPrompt: (threadId, queuedPromptId) => {
      const queueKey = queueKeyForThread(threadId);
      set((state) => ({
        queuedPromptsByThread: removeQueuedPrompt(state.queuedPromptsByThread, queueKey, queuedPromptId),
      }));
    },

    sendPrompt: async (prompt, attachments = []) => {
      const text = prompt.trim();
      if (!text && attachments.length === 0) {
        return;
      }

      const initialState = get();
      let threadId = initialState.activeThreadId;
      if (!threadId && initialState.worktreeSetupStep) {
        throw new Error("A worktree checkout is already being prepared.");
      }
      const activeThread = threadForState(initialState, threadId);
      const backendModels = modelsForBackend(initialState, initialState.activeBackend);
      const plannedModel =
        initialState.activeBackend === "roder"
          ? effectiveSelectedModel(
              initialState.models,
              initialState.hiddenModelIds,
              initialState.selectedModel,
              initialState.selectedModelProvider,
            )
          : (selectedModelRecord(backendModels, initialState.selectedModel, initialState.selectedModelProvider) ??
            backendModels[0]);
      const plannedProvider =
        plannedModel?.modelProvider ??
        selectedModelProvider(backendModels, initialState.selectedModel, initialState.selectedModelProvider) ??
        initialState.selectedModelProvider;
      const targetBackend: AgentBackendId =
        initialState.activeBackend !== "roder"
          ? initialState.activeBackend
          : !configuredAutoOptionId(initialState.selectedSelectionMode) && plannedProvider === "antigravity"
            ? "antigravity"
            : "roder";
      const switchingBackend = Boolean(threadId && activeThread) && threadBackendFor(activeThread) !== targetBackend;
      const firstPrompt = !threadId || switchingBackend || (activeThread && isUntitledThread(activeThread));
      let markedTurnStarting = false;

      if (threadId !== "" && !switchingBackend && isThreadRunning(activeThread)) {
        throw new Error("Thread is still running");
      }

      set({ busy: true, error: null });

      try {
        if (!threadId || switchingBackend) {
          threadId = await createThreadForPrompt(set, get, text, {
            recordHistory: switchingBackend,
            agentBackend: targetBackend,
          });
        } else {
          set((state) => patchThreadPreviewFromPrompt(state, threadId, text));
        }

        markedTurnStarting = true;
        set((state) => ({
          threads: markThreadStatus(state.threads, threadId, {
            type: "running",
            activeTurnId: null,
            activeFlags: [],
          }),
          threadDetails: markThreadDetailStatus(state.threadDetails, threadId, {
            type: "running",
            activeTurnId: null,
            activeFlags: [],
          }),
        }));
        const turnState = initialState.activeThreadId === threadId ? initialState : get();
        const turnBackendModels = modelsForBackend(turnState, targetBackend);
        const turnModel =
          targetBackend === "roder"
            ? effectiveSelectedModel(
                turnState.models,
                turnState.hiddenModelIds,
                turnState.selectedModel,
                turnState.selectedModelProvider,
              )
            : (selectedModelRecord(turnBackendModels, turnState.selectedModel, turnState.selectedModelProvider) ??
              turnBackendModels[0]);
        const selectedTurnModel = turnModel?.id ?? turnState.selectedModel;
        const started = await roderIpc.startTurn(threadId, text, attachments, {
          ...(targetBackend === "roder" && configuredAutoOptionId(turnState.selectedSelectionMode)
            ? {}
            : {
                modelProvider:
                  turnModel?.modelProvider ??
                  selectedModelProvider(turnBackendModels, selectedTurnModel, turnState.selectedModelProvider) ??
                  (targetBackend === "roder" ? turnState.selectedModelProvider : targetBackend),
                model: selectedTurnModel,
                reasoning: resolveReasoningEffort(turnModel, turnState.selectedReasoning) ?? undefined,
              }),
          policyMode: turnState.selectedPolicyMode,
        });
        if (!started.turnId) {
          throw new Error("roder app-server did not return a turn");
        }
        if (firstPrompt && text) {
          const { models, utilityModel } = get();
          const utility = resolveUtilityModel(models, utilityModel, turnModel?.modelProvider);
          if (utility) {
            const titledThreadId = threadId;
            void roderIpc
              .generateSessionTitle({
                prompt: text.slice(0, 2_000),
                provider: utility.modelProvider,
                model: utility.id,
              })
              .then((title) => {
                if (!title) return;
                const generated = {
                  title,
                  openingPreviews: openingMessagePreviews(text, optimisticThreadPreview(text)),
                };
                set((state) =>
                  state.sessionTitles[titledThreadId]
                    ? state
                    : {
                        sessionTitles: { ...state.sessionTitles, [titledThreadId]: generated },
                      },
                );
              })
              .catch(() => {
                /* The conversation continues with its prompt preview. */
              });
          }
        }
        const userImages = attachments.flatMap((attachment) =>
          attachment.imageUrl ? [{ imageUrl: attachment.imageUrl }] : [],
        );
        set((state) => {
          const runningStatus: RoderThread["status"] = {
            type: "running",
            activeTurnId: started.turnId,
            activeFlags: [],
          };
          const existingDetail = threadForState(state, threadId);
          const ensuredDetail =
            targetBackend === "codex" || targetBackend === "antigravity"
              ? ensureTurnUserMessage(existingDetail, started.turnId, text, userImages)
              : existingDetail;
          const nextThreads = markThreadStatus(state.threads, threadId, runningStatus);
          const cached = ensuredDetail
            ? upsertThreadDetailCache(
                state,
                threadId,
                { ...ensuredDetail, status: runningStatus },
                { threads: nextThreads },
              )
            : { threadDetails: markThreadDetailStatus(state.threadDetails, threadId, runningStatus) };
          return {
            busy: state.activeThreadId === threadId ? true : state.busy,
            error: null,
            threads: nextThreads,
            ...cached,
          };
        });
      } catch (error) {
        set((state) => {
          const idleStatus: RoderThread["status"] = { type: "idle", activeTurnId: null, activeFlags: [] };
          const nextThreads = markedTurnStarting
            ? markThreadStatus(state.threads, threadId, idleStatus)
            : state.threads;
          const nextDetails = markedTurnStarting
            ? markThreadDetailStatus(state.threadDetails, threadId, idleStatus)
            : state.threadDetails;
          const cached = markedTurnStarting
            ? pruneThreadDetailsCache({ ...state, threads: nextThreads, threadDetails: nextDetails })
            : { threadDetails: nextDetails };
          return {
            busy: false,
            error: (error as Error).message,
            threads: nextThreads,
            ...cached,
          };
        });
        throw error;
      }
    },

    steerPrompt: async (prompt, attachments = []) => {
      const text = prompt.trim();
      if (!text && attachments.length === 0) {
        return;
      }
      const state = get();
      const threadId = state.activeThreadId;
      const activeThread = state.threadDetails[threadId] ?? state.threads.find((thread) => thread.id === threadId);
      const activeTurnId = activeTurnIdForThread(activeThread);
      const targetBackend = activeThread ? threadBackendFor(activeThread) : state.activeBackend;
      const clearSteering = (record: Record<string, true>): Record<string, true> => {
        if (!record[threadId]) return record;
        const next = { ...record };
        delete next[threadId];
        return next;
      };
      try {
        if (!threadId || !activeTurnId || !isThreadRunning(activeThread)) {
          throw new Error("No running turn to steer");
        }
        set((latest) => ({
          error: null,
          steeringThreadIds: { ...latest.steeringThreadIds, [threadId]: true },
        }));
        const steered = await roderIpc.steerTurn(threadId, activeTurnId, text, attachments);
        const nextTurnId = steered?.turnId || activeTurnId;
        const userImages = attachments.flatMap((attachment) =>
          attachment.imageUrl ? [{ imageUrl: attachment.imageUrl }] : [],
        );
        set((latest) => {
          const nextSteering = clearSteering(latest.steeringThreadIds);
          if (!nextTurnId || (nextTurnId === activeTurnId && targetBackend === "roder")) {
            return { steeringThreadIds: nextSteering };
          }
          const runningStatus: RoderThread["status"] = {
            type: "running",
            activeTurnId: nextTurnId,
            activeFlags: [],
          };
          const existingDetail = threadForState(latest, threadId);
          const ensuredDetail =
            targetBackend !== "claude-code" && (nextTurnId !== activeTurnId || targetBackend !== "roder")
              ? ensureTurnUserMessage(existingDetail, nextTurnId, text, userImages)
              : existingDetail;
          const nextThreads = markThreadStatus(latest.threads, threadId, runningStatus);
          const cached = ensuredDetail
            ? upsertThreadDetailCache(
                latest,
                threadId,
                { ...ensuredDetail, status: runningStatus },
                { threads: nextThreads, steeringThreadIds: nextSteering },
              )
            : { threadDetails: markThreadDetailStatus(latest.threadDetails, threadId, runningStatus) };
          return {
            steeringThreadIds: nextSteering,
            busy: latest.activeThreadId === threadId ? true : latest.busy,
            threads: nextThreads,
            ...cached,
          };
        });
      } catch (error) {
        const message = (error as Error).message;
        set((latest) => {
          const nextSteering = clearSteering(latest.steeringThreadIds);
          const thread = threadForState(latest, threadId);
          // A rejected steer can reveal a missed completion notification. Do not
          // clear a newer turn that started while the request was in flight.
          if (/no active turn to steer/i.test(message) && activeTurnIdForThread(thread) === activeTurnId) {
            const status: RoderThread["status"] = { type: "idle", activeTurnId: null, activeFlags: [] };
            const nextThreads = markThreadStatus(latest.threads, threadId, status);
            const nextDetails = markThreadDetailStatus(latest.threadDetails, threadId, status);
            const cached = pruneThreadDetailsCache({
              ...latest,
              threads: nextThreads,
              threadDetails: nextDetails,
              steeringThreadIds: nextSteering,
            });
            return {
              steeringThreadIds: nextSteering,
              error: message,
              threads: nextThreads,
              ...cached,
              busy: latest.activeThreadId === threadId ? false : latest.busy,
            };
          }
          return { steeringThreadIds: nextSteering, error: message };
        });
        throw error;
      }
    },

    stopTurn: async () => {
      const state = get();
      if (!state.activeThreadId) {
        return;
      }
      const activeThread = state.threads.find((thread) => thread.id === state.activeThreadId);
      try {
        await roderIpc.interruptTurn(state.activeThreadId, activeTurnIdForThread(activeThread) || undefined);
      } catch (error) {
        set({ error: (error as Error).message });
      }
    },
  };
}
