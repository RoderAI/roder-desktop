import { expect, test, vi } from "vitest";
import {
  activeWorkspaceContextForRoute,
  activeWorkspaceCwdForPathname,
  archiveRouteAfterThreadRemoval,
  defaultRouteForHydratedState,
  defaultPluginsRoute,
  isNewRoutePath,
  isPluginsRoutePath,
  normalizeSettingsSectionParam,
  pluginsRouteForSection,
  stageNewThreadAfterNavigation,
  threadSelectionForRoute,
} from "../src/lib/route-selection";

test("thread routes select the URL thread without pushing custom thread history", () => {
  expect(threadSelectionForRoute({ route: "thread", threadId: "thread-a", activeThreadId: "thread-b" })).toEqual({
    threadId: "thread-a",
    pushHistory: false,
  });
  expect(threadSelectionForRoute({ route: "thread", threadId: "thread-a", activeThreadId: "thread-a" })).toBeNull();
});

test("new route stages prompts in the selected folder instead of the previous active thread folder", () => {
  expect(
    activeWorkspaceCwdForPathname({
      pathname: "/new",
      activeThreadCwd: "/work/previous-project",
      selectedWorkspaceCwd: "/work/clicked-project",
      statusCwd: "/work/default",
    }),
  ).toBe("/work/clicked-project");
});

test("thread route still reflects the active thread folder", () => {
  expect(
    activeWorkspaceCwdForPathname({
      pathname: "/threads/thread-a",
      activeThreadCwd: "/work/active-project",
      selectedWorkspaceCwd: "/work/selected-project",
      statusCwd: "/work/default",
    }),
  ).toBe("/work/active-project");
});

test("thread route workspace context comes from the route thread instead of draft selection", () => {
  const context = activeWorkspaceContextForRoute({
    isNewRoute: false,
    routeThread: { cwd: "/work/project-b", workspaceId: "ws-b", rootId: "root-b" },
    selectedWorkspaceCwd: "/work/project-a",
    selectedWorkspaceId: "ws-a",
    selectedRootId: "root-a",
    workspaces: [workspace("ws-a", "root-a", "/work/project-a"), workspace("ws-b", "root-b", "/work/project-b")],
  });

  expect(context.cwd).toBe("/work/project-b");
  expect(context.ref).toEqual({ workspaceId: "ws-b", rootId: "root-b" });
  expect(context.roots).toEqual([{ id: "root-b", path: "/work/project-b", name: "project-b" }]);
});

test("new route workspace context comes from the draft workspace selection", () => {
  const context = activeWorkspaceContextForRoute({
    isNewRoute: true,
    routeThread: { cwd: "/work/project-b", workspaceId: "ws-b", rootId: "root-b" },
    selectedWorkspaceCwd: "/work/project-a",
    selectedWorkspaceId: "ws-a",
    selectedRootId: "root-a",
    statusCwd: "/work/default",
    workspaces: [workspace("ws-a", "root-a", "/work/project-a"), workspace("ws-b", "root-b", "/work/project-b")],
  });

  expect(context.cwd).toBe("/work/project-a");
  expect(context.ref).toEqual({ workspaceId: "ws-a", rootId: "root-a" });
  expect(context.roots).toEqual([{ id: "root-a", path: "/work/project-a", name: "project-a" }]);
});

test("new route clears active thread selection so prompt send starts a thread", () => {
  expect(threadSelectionForRoute({ route: "new", activeThreadId: "thread-a" })).toEqual({
    threadId: "",
    pushHistory: false,
  });
  expect(threadSelectionForRoute({ route: "new", activeThreadId: "" })).toBeNull();
});

test("project plus stages its folder only after the new route has loaded", async () => {
  let finishNavigation: (() => void) | undefined;
  const navigateToNew = vi.fn<() => Promise<void>>(
    () =>
      new Promise<void>((resolve) => {
        finishNavigation = resolve;
      }),
  );
  const stageNewThread = vi.fn<(path: string) => void>();

  const transition = stageNewThreadAfterNavigation(navigateToNew, stageNewThread, "/work/project-b");
  expect(navigateToNew).toHaveBeenCalledTimes(1);
  expect(stageNewThread).not.toHaveBeenCalled();

  finishNavigation?.();
  await transition;
  expect(stageNewThread).toHaveBeenCalledExactlyOnceWith("/work/project-b");
});

test("settings route accepts known sections and falls back to general", () => {
  expect(normalizeSettingsSectionParam("appearance")).toBe("appearance");
  expect(normalizeSettingsSectionParam("not-real")).toBe("general");
  expect(normalizeSettingsSectionParam(undefined)).toBe("general");
});

test("removed Components debug settings links resolve to General without changing supported settings", () => {
  expect(normalizeSettingsSectionParam("components")).toBe("general");
  for (const section of [
    "general",
    "appearance",
    "providers",
    "models",
    "skills",
    "extensions",
    "browser",
    "computer-use",
    "terminal",
    "configuration",
    "personalization",
    "mcp",
    "git",
    "usage",
  ]) {
    expect(normalizeSettingsSectionParam(section)).toBe(section);
  }
});

test("empty route redirects to the new agent route after hydration", () => {
  expect(defaultRouteForHydratedState()).toBe("/new");
});

test("plugins installed and explore views are route-owned pages", () => {
  expect(defaultPluginsRoute()).toBe("/plugins/installed");
  expect(pluginsRouteForSection("installed")).toBe("/plugins/installed");
  expect(pluginsRouteForSection("explore")).toBe("/plugins/explore");
  expect(isPluginsRoutePath("/plugins")).toBe(true);
  expect(isPluginsRoutePath("/plugins/installed")).toBe(true);
  expect(isPluginsRoutePath("/plugins/explore")).toBe(true);
  expect(isPluginsRoutePath("/threads/thread-a")).toBe(false);
  expect(isNewRoutePath("/new")).toBe(true);
  expect(isNewRoutePath("/new/")).toBe(true);
  expect(isNewRoutePath("/threads/thread-a")).toBe(false);
});

test("active archive navigates to the next thread or the new route", () => {
  expect(
    archiveRouteAfterThreadRemoval({
      activeThreadId: "thread-a",
      archivedThreadId: "thread-a",
      threads: [{ id: "thread-a" }, { id: "thread-b" }],
    }),
  ).toEqual({ route: "thread", threadId: "thread-b" });
  expect(
    archiveRouteAfterThreadRemoval({
      activeThreadId: "thread-a",
      archivedThreadId: "thread-a",
      threads: [{ id: "thread-a" }],
    }),
  ).toEqual({ route: "new" });
  expect(
    archiveRouteAfterThreadRemoval({
      activeThreadId: "thread-a",
      archivedThreadId: "thread-b",
      threads: [{ id: "thread-a" }, { id: "thread-b" }],
    }),
  ).toBeNull();
});

function workspace(id: string, rootId: string, path: string) {
  const name = path.split("/").at(-1) ?? id;
  return {
    id,
    name,
    roots: [{ id: rootId, path, name }],
    defaultRootId: rootId,
    updatedAt: 1770000000,
  };
}
