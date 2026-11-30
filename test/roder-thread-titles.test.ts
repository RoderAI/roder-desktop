import { expect, test, vi } from "vitest";
import {
  RODER_THREAD_FALLBACK_TITLE,
  roderThreadTitles,
  roderWorkerProjectPaths,
  withRoderThreadTitle,
} from "../src/lib/roder-thread-titles";
import { groupThreadsByFolder, sidebarProjectOrder } from "../src/lib/sidebar-thread-groups";
import { wrapRoderTurn } from "../src/lib/roder-turn-message";
import type { Issue } from "../src/types/issues";
import type { RoderThread } from "../src/types/roder";
import type { RoderAgent, RoderWorker } from "../src/types/roder-agents";

// What the engine titles a thread: its first user message, whitespace folded, cut at 72.
const engineTitle = (text: string) => {
  const folded = text.split(/\s+/).filter(Boolean).join(" ");
  return folded.length <= 72 ? folded : `${folded.slice(0, 69)}...`;
};
const roderFirstMessage = engineTitle(
  wrapRoderTurn("You are a Roder: the coordinator for one project.", "Message from the user", "Add CONTRIBUTING.md"),
);
const workerFirstMessage = engineTitle(
  '[From the Roder "roders-e2e-scratch"]\n\nAdd a CONTRIBUTING.md at the repository root with one line.',
);

async function launchRenderer(request: (method: string, params?: unknown) => Promise<unknown>) {
  vi.resetModules();
  const storage = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  } as unknown as Storage;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorage });
  const status = async () => ({ state: "ready", binary: "test", cwd: "/projects" });
  globalThis.window = {
    localStorage,
    roderDesktop: {
      start: status,
      status,
      request,
      onNotification: () => () => undefined,
    },
  } as unknown as Window & typeof globalThis;
  const { useRoderStore } = await import("../src/stores/roder-store");
  const { useIssuesStore } = await import("../src/lib/issues-ipc");
  return { useRoderStore, useIssuesStore };
}

function thread(id: string, name: string | null, extra: Partial<RoderThread> = {}): RoderThread {
  return {
    id,
    name,
    preview: name ?? "Untitled thread",
    modelProvider: "codex",
    model: "m",
    createdAt: 1770000000,
    updatedAt: 1770000000,
    status: { type: "idle", activeTurnId: null, activeFlags: [] },
    workspaceId: "ws_scratch",
    rootId: "root_primary",
    cwd: "/projects/scratch",
    turns: [],
    ...extra,
  };
}

function worker(threadId: string, issueId: string | null, objective = "Add CONTRIBUTING.md"): RoderWorker {
  return {
    threadId,
    issueId,
    objective,
    worktreePath: `/managed/${threadId}`,
    branch: "roder/issue-1-abcdef12",
    base: "origin/main",
    state: "idle",
    queuePosition: null,
    followups: 0,
    hold: null,
    delegatedAt: 1,
    lastError: null,
  };
}

const roder = {
  name: "roders-e2e-scratch",
  threadId: "roder-now",
  previousThreadIds: ["roder-before"],
  workers: [worker("worker-live", "issue-1"), worker("worker-loose", null, "Tidy the README\n\nDetails follow.")],
} satisfies Pick<RoderAgent, "name" | "threadId" | "previousThreadIds" | "workers">;
const issues = [
  { id: "issue-1", number: 1, title: "Add CONTRIBUTING.md", threadIds: ["worker-live"] },
  { id: "issue-2", number: 2, title: "Fix the  README\nlink", threadIds: ["worker-released"] },
] satisfies Pick<Issue, "id" | "number" | "title" | "threadIds">[];

test("first send keeps the conversation model and updates the sidebar when the utility title arrives", async () => {
  const opening = "please can you redo the navigation sidebar";
  let finishTitle!: (title: string) => void;
  const titleResult = new Promise<string>((resolve) => { finishTitle = resolve; });
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "turn/start") return { turnId: "turn-1" };
    if (method === "desktop/thread/title/generate") return titleResult;
    return {};
  });
  const { useRoderStore } = await launchRenderer(request);
  const untitled = thread("ordinary", null);
  const models = [
    { id: "claude-opus", name: "Claude Opus", modelProvider: "anthropic" },
    { id: "claude-haiku", name: "Claude Haiku", modelProvider: "anthropic" },
  ];
  useRoderStore.setState({
    activeThreadId: untitled.id,
    threads: [untitled],
    threadDetails: { [untitled.id]: untitled },
    models,
    selectedModel: models[0].id,
    selectedModelProvider: models[0].modelProvider,
  });

  await useRoderStore.getState().sendPrompt(opening);
  expect(request).toHaveBeenCalledWith("turn/start", expect.objectContaining({ model: "claude-opus" }));
  expect(request).toHaveBeenCalledWith("desktop/thread/title/generate", {
    provider: "anthropic", model: "claude-haiku", prompt: opening,
  });
  expect(useRoderStore.getState().threads[0].name).toBe(opening);
  finishTitle("Redesign the navigation sidebar");
  await vi.waitFor(() => expect(useRoderStore.getState().threads[0].name).toBe("Redesign the navigation sidebar"));

  const refreshed = thread(untitled.id, opening);
  useRoderStore.setState({ threads: [refreshed], threadDetails: { [refreshed.id]: refreshed } });
  expect(useRoderStore.getState().threads[0].name).toBe("Redesign the navigation sidebar");
  await useRoderStore.getState().sendPrompt("Also update the filters");
  expect(request.mock.calls.filter(([method]) => method === "desktop/thread/title/generate")).toHaveLength(1);
});

test("the engine's titles for Roder threads start with the app's own text", () => {
  // The bug: these are what the sidebar showed after a restart.
  expect(roderFirstMessage).toMatch(/^\[Roder turn context: added by the app, not typed by the user\] You/);
  expect(workerFirstMessage).toMatch(/^\[From the Roder "roders-e2e-scratch"\] Add/);
});

test("Roder threads and workers take the app's titles from the registry and the issues", () => {
  const titles = roderThreadTitles([roder], issues);
  const titled = (id: string, name: string) => withRoderThreadTitle(thread(id, name), titles);

  expect(titled("roder-now", roderFirstMessage)).toMatchObject({
    name: "roders-e2e-scratch",
    preview: "roders-e2e-scratch",
    roderTitle: { role: "roder", engineName: roderFirstMessage },
  });
  expect(titled("roder-before", roderFirstMessage).name).toBe("roders-e2e-scratch · Conversation 1");
  expect(titled("worker-live", workerFirstMessage)).toMatchObject({
    name: "#1 Add CONTRIBUTING.md",
    roderTitle: { role: "worker" },
  });
  expect(titled("worker-loose", workerFirstMessage).name).toBe("Tidy the README");
  // Released by its Roder, still linked to its issue.
  expect(titled("worker-released", workerFirstMessage).name).toBe("#2 Fix the README link");
});

test("without the registry the app's text is still taken out of the engine's titles", () => {
  // Before the registry loads, or for a Roder deleted since.
  const loose = withRoderThreadTitle(thread("w", workerFirstMessage), null);
  expect(loose.name).toBe(workerFirstMessage.replace('[From the Roder "roders-e2e-scratch"] ', ""));
  expect(loose.name).toMatch(/^Add a CONTRIBUTING\.md at/);
  expect(loose.roderTitle?.role).toBe("worker");
  expect(withRoderThreadTitle(thread("r", roderFirstMessage), null)).toMatchObject({
    name: RODER_THREAD_FALLBACK_TITLE,
    roderTitle: { role: "roder" },
  });
  // The marker in the preview alone is enough.
  expect(
    withRoderThreadTitle({ ...thread("p", null), preview: "[Roder turn context: added by the app" }, null).name,
  ).toBe(RODER_THREAD_FALLBACK_TITLE);
});

test("other threads keep their own titles, and titling twice changes nothing", () => {
  const titles = roderThreadTitles([roder], issues);
  const ordinary = thread("ordinary", "Ship the release notes");
  expect(withRoderThreadTitle(ordinary, titles)).toBe(ordinary);

  const once = withRoderThreadTitle(thread("roder-now", roderFirstMessage), titles);
  expect(withRoderThreadTitle(once, titles)).toBe(once);

  // A rename of the Roder re-titles from the engine's title it kept, not from the old title.
  const renamed = roderThreadTitles([{ ...roder, name: "Scratch" }], issues);
  expect(withRoderThreadTitle(once, renamed).name).toBe("Scratch");
  // A thread no longer known as a Roder's goes back to what the engine called it, cleaned.
  const linkedLater = withRoderThreadTitle(thread("x", "Plain"), {
    threads: { x: { role: "roder", title: "Gone" } },
    issues: {},
  });
  expect(withRoderThreadTitle(linkedLater, { threads: {}, issues: {} })).toMatchObject({ name: "Plain" });
  expect(withRoderThreadTitle(linkedLater, { threads: {}, issues: {} }).roderTitle).toBeUndefined();
});

test("a fresh launch titles the threads it lists, then the sidebar lists workers under the Roder's project", async () => {
  // The sandbox profile and the engine's thread store, as a restart finds them.
  const roderRecord = { ...roder, id: "roder-1", workspaceId: "ws_scratch" };
  const workspaces = [
    {
      id: "ws_scratch",
      name: "scratch",
      defaultRootId: "root_primary",
      roots: [
        { id: "root_primary", path: "/projects/scratch", name: "scratch" },
        { id: "root_worktree", path: "/managed/worktree-1", name: "roder/issue-1-abcdef12" },
      ],
      updatedAt: 1,
    },
  ];
  const listed = [
    thread("roder-before", roderFirstMessage),
    thread("worker-live", workerFirstMessage, { rootId: "root_worktree", cwd: "/managed/worktree-1" }),
    thread("worker-released", workerFirstMessage, { rootId: "root_worktree", cwd: "/managed/worktree-1" }),
    thread("ordinary-worktree", "Try a refactor", { rootId: "root_worktree", cwd: "/managed/worktree-1" }),
    thread("ordinary", "Ship the release notes"),
  ];
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "thread/list") return { data: structuredClone(listed), nextCursor: null };
    if (method === "workspace/list") return { workspaces };
    if (method === "desktop/roders/list") return { roders: [roderRecord] };
    if (method === "desktop/issues/list") return { issues };
    if (method === "desktop/projects/list") return { projects: [] };
    return {};
  });

  // Each launch is a new renderer: fresh modules, nothing kept but what is on disk.
  for (const launch of [1, 2]) {
    const { useRoderStore, useIssuesStore } = await launchRenderer(request);
    // The sidebar loads the issue board when it mounts.
    await useIssuesStore.getState().refresh();
    await useRoderStore.getState().bootstrap();
    await vi.waitFor(() => expect(useRoderStore.getState().roderThreadTitles).not.toBeNull());

    const names = Object.fromEntries(useRoderStore.getState().threads.map((entry) => [entry.id, entry.name]));
    expect(names, `launch ${launch}`).toEqual({
      "roder-before": "roders-e2e-scratch · Conversation 1",
      "worker-live": "#1 Add CONTRIBUTING.md",
      "worker-released": "#2 Fix the README link",
      "ordinary-worktree": "Try a refactor",
      ordinary: "Ship the release notes",
    });
    for (const entry of useRoderStore.getState().threads) {
      expect(`${entry.name}\n${entry.preview}`).not.toMatch(/\[Roder turn context|\[From the Roder/);
    }

    // A thread read later (opening it) gets the same title.
    useRoderStore.getState().applyNotification({
      method: "thread/updated",
      params: { thread: thread("worker-live", workerFirstMessage, { cwd: "/managed/worktree-1" }) },
    });
    expect(useRoderStore.getState().threads.find((entry) => entry.id === "worker-live")?.name).toBe(
      "#1 Add CONTRIBUTING.md",
    );
    expect(useRoderStore.getState().threadDetails["worker-live"]?.name).toBe("#1 Add CONTRIBUTING.md");

    const state = useRoderStore.getState();
    const paths = roderWorkerProjectPaths(state.threads, state.workspaces);
    const groups = groupThreadsByFolder(state.threads, sidebarProjectOrder(state.threads, [], paths), [], paths);
    const listedGroups = groups.map((group) => [group.title, group.threads.map((entry) => entry.id).sort()]);
    expect(listedGroups.sort()).toEqual([
      ["scratch", ["ordinary", "roder-before", "worker-live", "worker-released"]],
      // Not a Roder's worker: it keeps the grouping it had.
      ["worktree-1", ["ordinary-worktree"]],
    ]);
  }
});

test("a renamed issue re-titles its worker", async () => {
  const request = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(async (method) => {
    if (method === "desktop/roders/list") return { roders: [roder] };
    if (method === "desktop/issues/list") return { issues };
    if (method === "desktop/projects/list") return { projects: [] };
    return {};
  });
  const { useRoderStore, useIssuesStore } = await launchRenderer(request);
  await useIssuesStore.getState().refresh();
  useRoderStore.setState({ threads: [thread("worker-live", workerFirstMessage)] });
  await useRoderStore.getState().refreshRoderThreadTitles();
  expect(useRoderStore.getState().threads[0].name).toBe("#1 Add CONTRIBUTING.md");

  useIssuesStore.setState({ issues: [{ ...issues[0], title: "Write CONTRIBUTING.md" } as Issue] });
  expect(useRoderStore.getState().threads[0].name).toBe("#1 Write CONTRIBUTING.md");
});

test("a worker on a remote runner, or in a workspace the app no longer has, keeps its own folder", () => {
  const titled = (extra: Partial<RoderThread>) =>
    withRoderThreadTitle(thread("w", workerFirstMessage, { cwd: "/managed/worktree-1", ...extra }), null);
  const workspaces = [
    { id: "ws_scratch", defaultRootId: "root_primary", roots: [{ id: "root_primary", path: "/projects/scratch" }] },
  ] as Parameters<typeof roderWorkerProjectPaths>[1];
  expect([...roderWorkerProjectPaths([titled({})], workspaces)]).toEqual([["w", "/projects/scratch"]]);
  expect(roderWorkerProjectPaths([titled({ workspaceId: "ws_gone" })], workspaces).size).toBe(0);
  expect(
    roderWorkerProjectPaths([titled({ runner: { providerId: "e2b", workspace: "/remote" } })], workspaces).size,
  ).toBe(0);
});
