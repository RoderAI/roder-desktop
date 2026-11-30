import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import type { DesktopAttachment } from "@/types/roder";

export type ComposerAttachment = DesktopAttachment;

export type ComposerDraft = {
  prompt: string;
  attachments: ComposerAttachment[];
  updatedAt: number;
};

export const MAX_COMPOSER_DRAFTS = 50;
export const COMPOSER_DRAFTS_STORAGE_KEY = "roder-composer-drafts";

type ComposerDraftsState = {
  drafts: Record<string, ComposerDraft>;
  getDraft: (key: string) => ComposerDraft | undefined;
  setDraft: (key: string, draft: { prompt: string; attachments: ComposerAttachment[] }) => void;
  setPrompt: (key: string, prompt: string) => void;
  setAttachments: (key: string, attachments: ComposerAttachment[]) => void;
  clearDraft: (key: string) => void;
  clearAllDrafts: () => void;
};

export function composerDraftKey(threadId?: string | null, projectPath?: string | null): string {
  const normalizedThreadId = threadId?.trim();
  if (normalizedThreadId) return normalizedThreadId;
  const normalizedProjectPath = projectPath?.trim();
  return normalizedProjectPath ? `new:${normalizedProjectPath}` : "new-thread";
}

export function pruneComposerDrafts(
  drafts: Record<string, ComposerDraft>,
  maxEntries = MAX_COMPOSER_DRAFTS,
): Record<string, ComposerDraft> {
  const entries = Object.entries(drafts);
  if (entries.length <= maxEntries) return drafts;
  const kept = entries
    .map(([key, draft], index) => ({ key, draft, index }))
    .toSorted((left, right) => left.draft.updatedAt - right.draft.updatedAt || left.index - right.index)
    .slice(entries.length - maxEntries);
  return Object.fromEntries(kept.map((entry) => [entry.key, entry.draft]));
}

function nextDraftTimestamp(drafts: Record<string, ComposerDraft>): number {
  let latest = 0;
  for (const draft of Object.values(drafts)) {
    if (draft.updatedAt > latest) latest = draft.updatedAt;
  }
  return Math.max(Date.now(), latest + 1);
}

export function sameComposerAttachments(
  left: readonly ComposerAttachment[],
  right: readonly ComposerAttachment[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((item, index) => {
    const other = right[index];
    return (
      item.id === other.id &&
      item.path === other.path &&
      item.name === other.name &&
      item.type === other.type &&
      item.size === other.size &&
      item.imageUrl === other.imageUrl &&
      item.source === other.source
    );
  });
}

function upsertDraftMap(
  currentDrafts: Record<string, ComposerDraft>,
  key: string,
  prompt: string,
  attachments: ComposerAttachment[],
): Record<string, ComposerDraft> {
  const normalizedKey = key.trim();
  if (!normalizedKey) return currentDrafts;
  const existing = currentDrafts[normalizedKey];
  if (prompt.length === 0 && attachments.length === 0) {
    if (!existing) return currentDrafts;
    const nextDrafts = { ...currentDrafts };
    delete nextDrafts[normalizedKey];
    return nextDrafts;
  }
  if (existing && existing.prompt === prompt && sameComposerAttachments(existing.attachments, attachments)) {
    return currentDrafts;
  }
  const nextDrafts = { ...currentDrafts };
  delete nextDrafts[normalizedKey];
  nextDrafts[normalizedKey] = {
    prompt,
    attachments: [...attachments],
    updatedAt: nextDraftTimestamp(currentDrafts),
  };
  return pruneComposerDrafts(nextDrafts, MAX_COMPOSER_DRAFTS);
}

function isValidAttachment(item: unknown): item is ComposerAttachment {
  if (!item || typeof item !== "object") return false;
  const candidate = item as Partial<ComposerAttachment>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.name === "string" &&
    typeof candidate.path === "string" &&
    typeof candidate.type === "string" &&
    typeof candidate.size === "number"
  );
}

function sanitizePersistedDrafts(raw: unknown): Record<string, ComposerDraft> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const sanitized: Record<string, ComposerDraft> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!key.trim() || !value || typeof value !== "object") continue;
    const record = value as Partial<ComposerDraft>;
    const prompt = typeof record.prompt === "string" ? record.prompt : "";
    const attachments = Array.isArray(record.attachments) ? record.attachments.filter(isValidAttachment) : [];
    if (prompt.length === 0 && attachments.length === 0) continue;
    const updatedAt = typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt) ? record.updatedAt : 0;
    sanitized[key] = { prompt, attachments, updatedAt };
  }
  return pruneComposerDrafts(sanitized, MAX_COMPOSER_DRAFTS);
}

function resolveLocalStorage(): Storage | null {
  try {
    const candidate = globalThis.localStorage;
    if (
      candidate &&
      typeof candidate.getItem === "function" &&
      typeof candidate.setItem === "function" &&
      typeof candidate.removeItem === "function"
    ) {
      return candidate;
    }
  } catch {
    // Restricted storage environments fall back to in-memory drafts only.
  }
  return null;
}

const safeLocalStorage: StateStorage = {
  getItem(name) {
    try {
      return resolveLocalStorage()?.getItem(name) ?? null;
    } catch {
      return null;
    }
  },
  setItem(name, value) {
    try {
      resolveLocalStorage()?.setItem(name, value);
    } catch {
      // Ignore quota or storage errors so drafting never throws.
    }
  },
  removeItem(name) {
    try {
      resolveLocalStorage()?.removeItem(name);
    } catch {
      // Ignore storage errors.
    }
  },
};

export const useComposerDraftsStore = create<ComposerDraftsState>()(
  persist(
    (set, get) => ({
      drafts: {},
      getDraft: (key) => {
        const normalizedKey = key.trim();
        return normalizedKey ? get().drafts[normalizedKey] : undefined;
      },
      setDraft: (key, draft) =>
        set((state) => {
          const nextDrafts = upsertDraftMap(state.drafts, key, draft.prompt, draft.attachments);
          return nextDrafts === state.drafts ? state : { drafts: nextDrafts };
        }),
      setPrompt: (key, prompt) =>
        set((state) => {
          const existing = state.drafts[key.trim()];
          const nextDrafts = upsertDraftMap(state.drafts, key, prompt, existing?.attachments ?? []);
          return nextDrafts === state.drafts ? state : { drafts: nextDrafts };
        }),
      setAttachments: (key, attachments) =>
        set((state) => {
          const existing = state.drafts[key.trim()];
          const nextDrafts = upsertDraftMap(state.drafts, key, existing?.prompt ?? "", attachments);
          return nextDrafts === state.drafts ? state : { drafts: nextDrafts };
        }),
      clearDraft: (key) =>
        set((state) => {
          const normalizedKey = key.trim();
          if (!normalizedKey || !(normalizedKey in state.drafts)) return state;
          const nextDrafts = { ...state.drafts };
          delete nextDrafts[normalizedKey];
          return { drafts: nextDrafts };
        }),
      clearAllDrafts: () => set({ drafts: {} }),
    }),
    {
      name: COMPOSER_DRAFTS_STORAGE_KEY,
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (state) => ({ drafts: state.drafts }),
      merge: (persistedState, currentState) => ({
        ...currentState,
        drafts: sanitizePersistedDrafts((persistedState as { drafts?: unknown } | undefined)?.drafts),
      }),
    },
  ),
);
