import type { PersistOptions, PersistStorage, StorageValue } from "zustand/middleware";
import type { PersistedRoderState, RoderStore } from "./types";

// The persist middleware calls setItem on every store set, including each
// streaming item delta. Defer serialization + the localStorage write to a
// trailing debounce so the hot path never touches storage, and flush on
// pagehide so the latest navigation state survives app shutdown.
export function debouncedLocalStorage<S>(delayMs: number): PersistStorage<S> {
  let pending: { name: string; value: StorageValue<S> } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) {
      return;
    }
    const { name, value } = pending;
    pending = null;
    try {
      localStorage.setItem(name, JSON.stringify(value));
    } catch {
      // Storage may be full or unavailable; persisting navigation is best-effort.
    }
  };

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", flush);
  }

  return {
    getItem: (name) => {
      if (pending?.name === name) {
        return pending.value;
      }
      const raw = localStorage.getItem(name);
      if (!raw) {
        return null;
      }
      try {
        return JSON.parse(raw) as StorageValue<S>;
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      pending = { name, value };
      timer ??= setTimeout(flush, delayMs);
    },
    removeItem: (name) => {
      if (pending?.name === name) {
        pending = null;
      }
      localStorage.removeItem(name);
    },
  };
}

export const roderStorePersistOptions: PersistOptions<RoderStore, PersistedRoderState> = {
  name: "roder-desktop-navigation",
  storage: debouncedLocalStorage<PersistedRoderState>(500),
  version: 1,
  migrate: (persistedState) => {
    const state = persistedState as PersistedRoderState & { visibleModelIds?: string[] };
    // Drop the stale allowlist so newly published provider models default to visible.
    const { visibleModelIds: _staleAllowlist, ...rest } = state;
    return {
      ...rest,
      hiddenModelIds: Array.isArray(state.hiddenModelIds) ? state.hiddenModelIds : [],
    };
  },
  partialize: (state) => ({
    threadControlsByThread: state.threadControlsByThread,
    draftComposerPreferences: state.draftComposerPreferences,
    activeThreadId: state.activeThreadId,
    backStack: state.backStack,
    forwardStack: state.forwardStack,
    hiddenModelIds: state.hiddenModelIds,
    utilityModel: state.utilityModel,
    sessionTitles: state.sessionTitles,
    workspaces: state.workspaces,
    selectedWorkspaceId: state.selectedWorkspaceId,
    selectedRootId: state.selectedRootId,
    selectedWorkspaceCwd: state.selectedWorkspaceCwd,
    workspaceRecents: state.workspaceRecents,
    queuedPromptsByThread: state.queuedPromptsByThread,
  }),
};
