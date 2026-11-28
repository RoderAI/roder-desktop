import {
  effectiveRunnerProviderId,
  isRemoteRunner,
  remoteRunnerLabel,
  remoteRunnerTargetName,
  remoteWorkspaceGroupKey,
  type CloudMachine,
} from "@/lib/cloud-machines";
import type { RoderThread } from "@/types/roder";

export type SidebarThreadGroupRemote = {
  providerId: string;
  workspace: string;
  targetName: string;
  machineId?: string;
};

export type SidebarThreadGroup = {
  key: string;
  title: string;
  path: string;
  threads: RoderThread[];
  remote?: SidebarThreadGroupRemote;
};

/**
 * Folder to list a thread under instead of its own `cwd`, by thread id. A Roder's worker runs in
 * its own worktree but belongs to its Roder's project (roderWorkerProjectPaths).
 */
export type SidebarProjectPaths = ReadonlyMap<string, string>;

export function sidebarThreadGroupKey(
  thread: Pick<RoderThread, "id" | "cwd" | "runner">,
  projectPaths: SidebarProjectPaths = new Map(),
): string {
  if (isRemoteRunner(thread.runner)) {
    return remoteWorkspaceGroupKey(thread.runner);
  }
  return normalizeFolderKey(projectPaths.get(thread.id) ?? thread.cwd);
}

export function sidebarProjectOrder(
  threads: RoderThread[],
  currentOrder: string[],
  projectPaths: SidebarProjectPaths = new Map(),
): string[] {
  const latestByKey = new Map<string, number>();

  for (const thread of threads) {
    if (thread.id.startsWith("demo-")) {
      continue;
    }
    const key = sidebarThreadGroupKey(thread, projectPaths);
    latestByKey.set(key, Math.max(latestByKey.get(key) ?? -Infinity, thread.updatedAt));
  }

  const existingOrder = currentOrder.filter((key) => latestByKey.has(key));
  const knownKeys = new Set(existingOrder);
  const newKeys = [...latestByKey.keys()]
    .filter((key) => !knownKeys.has(key))
    .toSorted(
      (left, right) => (latestByKey.get(right) ?? 0) - (latestByKey.get(left) ?? 0) || left.localeCompare(right),
    );
  return [...newKeys, ...existingOrder];
}

export function moveSidebarProject(order: string[], source: string, target: string): string[] {
  if (source === target || !order.includes(source) || !order.includes(target)) {
    return order;
  }
  const next = order.filter((key) => key !== source);
  next.splice(next.indexOf(target), 0, source);
  return next;
}

export function groupThreadsByFolder(
  threads: RoderThread[],
  projectOrder: string[],
  machines: readonly CloudMachine[] = [],
  projectPaths: SidebarProjectPaths = new Map(),
): SidebarThreadGroup[] {
  const groups = new Map<string, SidebarThreadGroup>();

  for (const thread of threads) {
    if (thread.id.startsWith("demo-")) {
      continue;
    }
    const key = sidebarThreadGroupKey(thread, projectPaths);
    const existing = groups.get(key);
    let group: SidebarThreadGroup;
    if (existing) {
      group = existing;
    } else if (isRemoteRunner(thread.runner)) {
      const providerId = effectiveRunnerProviderId(thread.runner);
      const targetName = remoteRunnerTargetName(thread.runner);
      const matchingMachine = machines.find(
        (machine) =>
          machine.providerId === providerId &&
          machine.workspace === thread.runner!.workspace &&
          machine.name.toLowerCase() === targetName.toLowerCase(),
      );
      group = {
        key,
        title: remoteRunnerLabel(thread.runner, machines),
        path: thread.cwd || "",
        threads: [],
        remote: {
          providerId,
          workspace: thread.runner.workspace,
          targetName,
          ...(matchingMachine ? { machineId: matchingMachine.id } : {}),
        },
      };
    } else {
      const path = projectPaths.get(thread.id) ?? thread.cwd;
      group = {
        key,
        title: folderName(path),
        path: path || "",
        threads: [],
      };
    }
    group.threads.push(thread);
    groups.set(key, group);
  }

  const orderByKey = new Map(projectOrder.map((key, index) => [key, index]));
  for (const group of groups.values()) {
    group.threads.sort((left, right) => right.updatedAt - left.updatedAt);
  }
  return Array.from(groups.values()).toSorted((left, right) => {
    const leftIndex = orderByKey.get(left.key) ?? Number.MAX_SAFE_INTEGER;
    const rightIndex = orderByKey.get(right.key) ?? Number.MAX_SAFE_INTEGER;
    return leftIndex - rightIndex || left.title.localeCompare(right.title);
  });
}

function normalizeFolderKey(path: string): string {
  return path || "workspace";
}

function folderName(path: string): string {
  return path?.split(/[\\/]/).filter(Boolean).pop() || "workspace";
}
