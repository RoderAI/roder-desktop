import { expect, test, vi } from "vitest";
import {
  COMPOSER_DRAFTS_STORAGE_KEY,
  MAX_COMPOSER_DRAFTS,
  composerDraftKey,
  type ComposerAttachment,
} from "../src/stores/composer-drafts-store";
import {
  RODER_OPEN_FILE_PANEL_EVENT,
  registerOpenFilePanelListener,
  resolveWorkspacePanelToggle,
  type OpenFilePanelEventDetail,
} from "../src/hooks/use-app-shell-controller";
import { normalizeRouteSearch } from "../src/lib/route-search";

function createAttachment(id: string, name = `${id}.txt`): ComposerAttachment {
  return {
    id,
    name,
    path: `/workspace/${name}`,
    type: "text/plain",
    size: 42,
    source: "file",
  };
}

async function loadDraftsStore(initialStorage?: Map<string, string>) {
  vi.resetModules();
  const saved = initialStorage ?? new Map<string, string>();
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => {
      saved.set(key, value);
    },
    removeItem: (key: string) => {
      saved.delete(key);
    },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  const module = await import("../src/stores/composer-drafts-store");
  return { store: module.useComposerDraftsStore, saved };
}

test("composerDraftKey keys existing threads by threadId and new threads by projectPath or fallback", () => {
  expect(composerDraftKey("thread-123", "/workspace/app")).toBe("thread-123");
  expect(composerDraftKey("  thread-123  ", "/workspace/app")).toBe("thread-123");
  expect(composerDraftKey("", "/workspace/app")).toBe("new:/workspace/app");
  expect(composerDraftKey(undefined, "/workspace/app")).toBe("new:/workspace/app");
  expect(composerDraftKey("", "")).toBe("new-thread");
  expect(composerDraftKey(null, null)).toBe("new-thread");
});

test("persists independent drafts and attachments across thread switches and simulated app reloads", async () => {
  const { store, saved } = await loadDraftsStore();
  const fileA = createAttachment("att-a", "spec.md");
  const fileB = createAttachment("att-b", "diagram.png");

  store.getState().setPrompt("thread-a", "Draft for thread A");
  store.getState().setAttachments("thread-a", [fileA]);
  store.getState().setDraft("thread-b", { prompt: "Draft for thread B", attachments: [fileB] });
  store.getState().setPrompt(composerDraftKey("", "/repo/one"), "New thread prompt");

  // Updating prompt for thread A keeps its attachments intact, and vice versa.
  store.getState().setPrompt("thread-a", "Updated draft for thread A");
  expect(store.getState().getDraft("thread-a")).toMatchObject({
    prompt: "Updated draft for thread A",
    attachments: [fileA],
  });
  expect(store.getState().getDraft("thread-b")).toMatchObject({
    prompt: "Draft for thread B",
    attachments: [fileB],
  });

  // Simulated reload from localStorage restores exact per-thread drafts & attachments.
  const reloaded = await loadDraftsStore(saved);
  expect(reloaded.store.getState().getDraft("thread-a")).toMatchObject({
    prompt: "Updated draft for thread A",
    attachments: [fileA],
  });
  expect(reloaded.store.getState().getDraft("thread-b")).toMatchObject({
    prompt: "Draft for thread B",
    attachments: [fileB],
  });
  expect(reloaded.store.getState().getDraft("new:/repo/one")?.prompt).toBe("New thread prompt");
});

test("clears draft on submit or when both prompt and attachments become empty without affecting other threads", async () => {
  const { store, saved } = await loadDraftsStore();
  const fileA = createAttachment("att-a");

  store.getState().setDraft("thread-a", { prompt: "Submit me", attachments: [fileA] });
  store.getState().setDraft("thread-b", { prompt: "Keep me", attachments: [] });

  store.getState().clearDraft("thread-a");
  expect(store.getState().getDraft("thread-a")).toBeUndefined();
  expect(store.getState().getDraft("thread-b")?.prompt).toBe("Keep me");

  // Emptying prompt on thread-b removes its entry completely.
  store.getState().setPrompt("thread-b", "");
  expect(store.getState().getDraft("thread-b")).toBeUndefined();
  expect(Object.keys(store.getState().drafts)).toEqual([]);

  const persisted = JSON.parse(saved.get(COMPOSER_DRAFTS_STORAGE_KEY) ?? "{}") as {
    state?: { drafts?: Record<string, unknown> };
  };
  expect(persisted.state?.drafts).toEqual({});
});

test("enforces bounded 50-entry LRU eviction and promotes recently updated keys", async () => {
  const { store } = await loadDraftsStore();

  for (let index = 1; index <= MAX_COMPOSER_DRAFTS; index += 1) {
    store.getState().setPrompt(`thread-${index}`, `Prompt ${index}`);
  }
  expect(Object.keys(store.getState().drafts)).toHaveLength(MAX_COMPOSER_DRAFTS);

  // Touching the oldest entry promotes it above thread-2..thread-50.
  store.getState().setPrompt("thread-1", "Prompt 1 refreshed");

  // Adding 5 more entries evicts thread-2..thread-6, keeping thread-1 and the 5 new threads.
  for (let index = MAX_COMPOSER_DRAFTS + 1; index <= MAX_COMPOSER_DRAFTS + 5; index += 1) {
    store.getState().setPrompt(`thread-${index}`, `Prompt ${index}`);
  }

  const keys = Object.keys(store.getState().drafts);
  expect(keys).toHaveLength(MAX_COMPOSER_DRAFTS);
  expect(store.getState().getDraft("thread-1")?.prompt).toBe("Prompt 1 refreshed");
  expect(store.getState().getDraft("thread-2")).toBeUndefined();
  expect(store.getState().getDraft("thread-6")).toBeUndefined();
  expect(store.getState().getDraft("thread-7")?.prompt).toBe("Prompt 7");
  expect(store.getState().getDraft(`thread-${MAX_COMPOSER_DRAFTS + 5}`)?.prompt).toBe(
    `Prompt ${MAX_COMPOSER_DRAFTS + 5}`,
  );
});

test("sanitizes corrupted or oversized persisted drafts on rehydration and survives storage write errors", async () => {
  const oversizedDrafts: Record<string, unknown> = {
    broken: "not-an-object",
    empty: { prompt: "", attachments: [], updatedAt: 100 },
  };
  for (let index = 1; index <= MAX_COMPOSER_DRAFTS + 10; index += 1) {
    oversizedDrafts[`saved-${index}`] = {
      prompt: `Saved ${index}`,
      attachments: [],
      updatedAt: index,
    };
  }
  const initial = new Map<string, string>([
    [COMPOSER_DRAFTS_STORAGE_KEY, JSON.stringify({ state: { drafts: oversizedDrafts }, version: 0 })],
  ]);

  const { store } = await loadDraftsStore(initial);
  expect(Object.keys(store.getState().drafts)).toHaveLength(MAX_COMPOSER_DRAFTS);
  expect(store.getState().getDraft("broken")).toBeUndefined();
  expect(store.getState().getDraft("empty")).toBeUndefined();
  expect(store.getState().getDraft("saved-1")).toBeUndefined();
  expect(store.getState().getDraft("saved-11")?.prompt).toBe("Saved 11");

  // Simulate quota exceeded on localStorage.setItem; in-memory state still updates cleanly.
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => undefined,
    },
  });
  expect(() => store.getState().setPrompt("thread-quota", "Still works in memory")).not.toThrow();
  expect(store.getState().getDraft("thread-quota")?.prompt).toBe("Still works in memory");
});

test("resolveWorkspacePanelToggle seeds last-used tab(s) or default files tab when opening an empty shell", () => {
  // Closing an open panel keeps its tabs intact.
  expect(
    resolveWorkspacePanelToggle(
      normalizeRouteSearch({ panelOpen: "true", panelTabs: "terminal,files", panelActive: "terminal" }),
      null,
    ),
  ).toEqual({
    panelTabs: ["terminal", "files"],
    panelActive: "terminal",
    panelOpen: false,
  });

  // Opening with empty tabs and no prior tabs defaults to ["files"].
  expect(resolveWorkspacePanelToggle(normalizeRouteSearch({ panelOpen: "false", panelTabs: "" }), null)).toEqual({
    panelTabs: ["files"],
    panelActive: "files",
    panelOpen: true,
  });

  // Opening with empty tabs restores last-used reusable tabs and active selection.
  expect(
    resolveWorkspacePanelToggle(normalizeRouteSearch({ panelOpen: "false", panelTabs: "" }), {
      panelTabs: ["review", "terminal"],
      panelActive: "terminal",
    }),
  ).toEqual({
    panelTabs: ["review", "terminal"],
    panelActive: "terminal",
    panelOpen: true,
  });

  // Thread-specific roderAgent tab is never seeded as a generic fallback.
  expect(
    resolveWorkspacePanelToggle(normalizeRouteSearch({ panelOpen: "false", panelTabs: "" }), {
      panelTabs: ["roderAgent"],
      panelActive: "roderAgent",
    }),
  ).toEqual({
    panelTabs: ["files"],
    panelActive: "files",
    panelOpen: true,
  });
});

test("registerOpenFilePanelListener handles roder:open-file-panel events and ignores invalid payloads", () => {
  const target = new EventTarget();
  const received: OpenFilePanelEventDetail[] = [];
  const dispose = registerOpenFilePanelListener(target, (detail) => {
    received.push(detail);
  });

  target.dispatchEvent(
    new CustomEvent(RODER_OPEN_FILE_PANEL_EVENT, {
      detail: { path: "src/components/composer.tsx", line: 42, endLine: 58 },
    }),
  );
  target.dispatchEvent(new CustomEvent(RODER_OPEN_FILE_PANEL_EVENT, { detail: { path: "   " } }));
  target.dispatchEvent(new CustomEvent(RODER_OPEN_FILE_PANEL_EVENT));

  expect(received).toEqual([{ path: "src/components/composer.tsx", line: 42, endLine: 58 }]);

  dispose();
  target.dispatchEvent(
    new CustomEvent(RODER_OPEN_FILE_PANEL_EVENT, {
      detail: { path: "src/after-dispose.ts" },
    }),
  );
  expect(received).toHaveLength(1);
});
