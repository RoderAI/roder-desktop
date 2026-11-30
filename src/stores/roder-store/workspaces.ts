import { roderIpc } from "@/lib/roder-ipc";
import { normalizeCwd, requireAbsoluteCwd, upsertWorkspaceRecent } from "@/lib/roder-workspaces";
import type { RoderThread, Workspace, WorkspaceRoot } from "@/types/roder";
import type { RoderStore, RoderStoreSet, WorkspaceSelection } from "./types";

export async function listWorkspacesForBootstrap(): Promise<{ workspaces: Workspace[] }> {
  try {
    return await roderIpc.listWorkspaces();
  } catch {
    return { workspaces: [] };
  }
}

export function selectedThreadWorkspacePatch(state: RoderStore, thread: RoderThread | undefined): Partial<RoderStore> {
  if (!thread) {
    return {};
  }
  const workspaceSelection = resolveWorkspaceSelection(state.workspaces, {
    workspaceId: thread.workspaceId,
    rootId: thread.rootId,
    path: thread.cwd,
    baseCwd: state.status.cwd,
  });
  const selectedWorkspaceCwd = normalizeCwd(thread.cwd || workspaceSelection?.root.path || "", state.status.cwd);
  const selectedWorkspaceId = thread.workspaceId ?? workspaceSelection?.workspace.id ?? state.selectedWorkspaceId;
  const selectedRootId = thread.rootId ?? workspaceSelection?.root.id ?? state.selectedRootId;

  return {
    selectedWorkspaceCwd: selectedWorkspaceCwd || state.selectedWorkspaceCwd,
    selectedWorkspaceId,
    selectedRootId,
    ...(selectedWorkspaceCwd
      ? { workspaceRecents: upsertWorkspaceRecent(state.workspaceRecents, selectedWorkspaceCwd) }
      : {}),
  };
}

export function workspaceSelectionPatchForCwd(state: RoderStore, cwd: string): Partial<RoderStore> {
  const selectedWorkspaceCwd = normalizeCwd(cwd, state.status.cwd);
  const selection = resolveWorkspaceSelection(state.workspaces, {
    path: selectedWorkspaceCwd,
    baseCwd: state.status.cwd,
    preferPath: true,
  });
  return {
    selectedWorkspaceCwd,
    selectedWorkspaceId: selection?.workspace.id ?? "",
    selectedRootId: selection?.root.id ?? "",
    workspaceRecents: upsertWorkspaceRecent(state.workspaceRecents, selectedWorkspaceCwd),
  };
}

export async function ensureWorkspaceSelection(state: RoderStore, set: RoderStoreSet): Promise<WorkspaceSelection> {
  const existing = resolveWorkspaceSelection(state.workspaces, {
    workspaceId: state.selectedWorkspaceId,
    rootId: state.selectedRootId,
    path: state.selectedWorkspaceCwd || state.status.cwd || "",
    baseCwd: state.status.cwd,
    preferPath: Boolean(state.selectedWorkspaceCwd),
  });
  if (existing) {
    return existing;
  }

  const cwd = requireAbsoluteCwd(state.selectedWorkspaceCwd || state.status.cwd, state.status.cwd);
  const created = await roderIpc.createWorkspace({ roots: [{ path: cwd }], defaultRootPath: cwd });
  const root = selectedRootForWorkspace(created.workspace);
  if (!root) {
    throw new Error("roder app-server did not return a workspace root");
  }
  set((current) => ({
    workspaces: upsertWorkspace(current.workspaces, created.workspace),
    selectedWorkspaceId: created.workspace.id,
    selectedRootId: root.id,
    selectedWorkspaceCwd: root.path,
  }));
  return { workspace: created.workspace, root };
}

export function threadStartWorkspace(selection: WorkspaceSelection): {
  workspaceId: string;
  rootId: string;
  cwd?: string;
} {
  return {
    workspaceId: selection.workspace.id,
    rootId: selection.root.id,
    cwd: selection.root.path,
  };
}

export function resolveWorkspaceSelection(
  workspaces: Workspace[],
  params: {
    workspaceId?: string | null;
    rootId?: string | null;
    path?: string;
    baseCwd?: string;
    preferPath?: boolean;
  },
): WorkspaceSelection | null {
  const path = normalizeCwd(params.path || "", params.baseCwd).replace(/\/+$/, "");
  const rootByPath = path ? workspaceRootByPath(workspaces, path) : null;
  if (params.preferPath && rootByPath) {
    return rootByPath;
  }

  const workspaceById = params.workspaceId ? workspaces.find((workspace) => workspace.id === params.workspaceId) : null;
  const rootFromWorkspace = workspaceById ? rootForWorkspace(workspaceById, params.rootId || undefined) : null;
  if (workspaceById && rootFromWorkspace) {
    return { workspace: workspaceById, root: rootFromWorkspace };
  }

  if (rootByPath) {
    return rootByPath;
  }

  return null;
}

export function workspaceRootByPath(workspaces: Workspace[], path: string): WorkspaceSelection | null {
  for (const workspace of workspaces) {
    for (const root of workspace.roots) {
      if (root.path.replace(/\/+$/, "") === path) {
        return { workspace, root };
      }
    }
  }
  return null;
}

export function upsertWorkspace(workspaces: Workspace[], workspace: Workspace): Workspace[] {
  return [workspace, ...workspaces.filter((candidate) => candidate.id !== workspace.id)].sort(
    (left, right) => normalizedWorkspaceTimestamp(right.updatedAt) - normalizedWorkspaceTimestamp(left.updatedAt),
  );
}

export function selectedRootForWorkspace(workspace: Workspace): WorkspaceRoot | null {
  return rootForWorkspace(workspace, workspace.defaultRootId);
}

export function rootForWorkspace(workspace: Workspace, rootId?: string): WorkspaceRoot | null {
  if (rootId) {
    return workspace.roots.find((root) => root.id === rootId) ?? null;
  }
  return workspace.roots[0] ?? null;
}

export function normalizedWorkspaceTimestamp(timestamp: number): number {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return 0;
  }
  return timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp;
}
