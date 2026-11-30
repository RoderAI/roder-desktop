import { roderIpc } from "@/lib/roder-ipc";
import { setWaitRequestResolving } from "@/lib/roder-wait-requests";
import { clearThreadUnreadFinished } from "@/lib/sidebar-thread-indicators";
import type { RoderStore, RoderStoreSet } from "./types";

type WaitAndAuthActions = Pick<
  RoderStore,
  | "setViewingThreadId"
  | "resolveApproval"
  | "resolveUserInput"
  | "exitPlan"
  | "mcpAuthRequested"
  | "mcpAuthSkip"
  | "mcpAuthApiKeySubmit"
  | "mcpOAuthComplete"
  | "applyAppearance"
  | "applyStderr"
>;

function markWaitRequestResolving(
  set: RoderStoreSet,
  threadId: string,
  requestId: string,
  resolving: boolean,
  error?: string,
): void {
  set((state) => ({
    pendingWaitRequestsByThread: setWaitRequestResolving(
      state.pendingWaitRequestsByThread,
      threadId,
      requestId,
      resolving,
      error,
    ),
  }));
}

export function createWaitAndAuthActions(set: RoderStoreSet): WaitAndAuthActions {
  return {
    setViewingThreadId: (threadId) =>
      set((state) => {
        const unreadFinishedThreads = threadId
          ? clearThreadUnreadFinished(state.unreadFinishedThreads, threadId)
          : state.unreadFinishedThreads;
        if (state.viewingThreadId === threadId && unreadFinishedThreads === state.unreadFinishedThreads) {
          return {};
        }
        return { viewingThreadId: threadId, unreadFinishedThreads };
      }),
    resolveApproval: async (request, approved) => {
      markWaitRequestResolving(set, request.threadId, request.id, true);
      try {
        await roderIpc.resolveApproval({ approvalId: request.approvalId, approved });
      } catch (error) {
        markWaitRequestResolving(set, request.threadId, request.id, false, (error as Error).message);
      }
    },
    resolveUserInput: async (request, answers) => {
      markWaitRequestResolving(set, request.threadId, request.id, true);
      try {
        await roderIpc.resolveUserInput({ requestId: request.requestId, answers });
      } catch (error) {
        markWaitRequestResolving(set, request.threadId, request.id, false, (error as Error).message);
      }
    },
    exitPlan: async (request, approved) => {
      markWaitRequestResolving(set, request.threadId, request.id, true);
      try {
        await roderIpc.exitPlan({ requestId: request.requestId, approved });
      } catch (error) {
        markWaitRequestResolving(set, request.threadId, request.id, false, (error as Error).message);
      }
    },
    mcpAuthRequested: (request) => {
      set((state) => ({
        pendingMcpAuthRequests: [...state.pendingMcpAuthRequests.filter((r) => r.id !== request.id), request],
      }));
    },
    mcpAuthSkip: async (id) => {
      set((state) => ({
        pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) =>
          r.id === id ? { ...r, status: "skipped" as const, resolving: true } : r,
        ),
      }));
      await window.roderDesktop.mcpAuthSkip(id);
      set((state) => ({
        pendingMcpAuthRequests: state.pendingMcpAuthRequests.filter((r) => r.id !== id),
      }));
    },
    mcpAuthApiKeySubmit: async (id, apiKey) => {
      set((state) => ({
        pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) => (r.id === id ? { ...r, resolving: true } : r)),
      }));
      try {
        await window.roderDesktop.mcpApiKeySubmit(id, apiKey);
        set((state) => ({
          pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) =>
            r.id === id ? { ...r, status: "complete" as const, resolving: false } : r,
          ),
        }));
        setTimeout(() => {
          set((state) => ({
            pendingMcpAuthRequests: state.pendingMcpAuthRequests.filter((r) => r.id !== id),
          }));
        }, 1500);
      } catch (error) {
        set((state) => ({
          pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) =>
            r.id === id ? { ...r, resolving: false, error: (error as Error).message } : r,
          ),
        }));
      }
    },
    mcpOAuthComplete: (id, status, error) => {
      set((state) => ({
        pendingMcpAuthRequests: state.pendingMcpAuthRequests.map((r) =>
          r.id === id ? { ...r, status, resolving: false, error } : r,
        ),
      }));
      if (status === "complete") {
        setTimeout(() => {
          set((state) => ({
            pendingMcpAuthRequests: state.pendingMcpAuthRequests.filter((r) => r.id !== id),
          }));
        }, 1500);
      }
    },
    applyAppearance: (appearance) => set({ appearance }),
    applyStderr: (message) => set((state) => ({ stderr: [message, ...state.stderr].slice(0, 8) })),
  };
}
