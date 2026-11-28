import {
  effectiveRunnerProviderId,
  isRemoteRunner,
  remoteRunnerTargetName,
  type CloudMachine,
  type SshConfigHostEntry,
} from "@/lib/cloud-machines";
import type { RoderThread } from "@/types/roder";

export const LOCAL_COMPUTER_KEY = "local";

type InventoryThread = Pick<RoderThread, "id" | "cwd" | "runner" | "updatedAt" | "status">;

export type ComputerProject<T extends InventoryThread = InventoryThread> = {
  /** Stable key for this project on this computer. */
  key: string;
  /** Cross-computer identity (folder name, case-insensitive). */
  projectKey: string;
  name: string;
  path: string;
  computerKey: string;
  threads: T[];
  updatedAt: number;
  runningCount: number;
};

export type ComputerEntry<T extends InventoryThread = InventoryThread> = {
  key: string;
  name: string;
  /** Runner provider id; empty for the local machine. */
  providerId: string;
  kind: "local" | "remote";
  /** Saved machine profile id, when this computer can be targeted by new agents. */
  machineId?: string;
  workspace: string;
  projects: ComputerProject<T>[];
  threadCount: number;
  runningCount: number;
  updatedAt: number;
};

export type CrossComputerProject<T extends InventoryThread = InventoryThread> = {
  projectKey: string;
  name: string;
  locations: ComputerProject<T>[];
  updatedAt: number;
};

export type ComputerInventory<T extends InventoryThread = InventoryThread> = {
  computers: ComputerEntry<T>[];
  projects: CrossComputerProject<T>[];
};

export function projectNameForPath(path: string | null | undefined): string {
  return path?.split(/[\\/]/u).filter(Boolean).pop() || "workspace";
}

function machineKey(providerId: string, name: string): string {
  return `remote:${providerId}:${name.trim().toLowerCase()}`;
}

function findMachineForRunner(
  runner: NonNullable<RoderThread["runner"]>,
  machines: readonly CloudMachine[],
): CloudMachine | undefined {
  const providerId = effectiveRunnerProviderId(runner);
  const target = remoteRunnerTargetName(runner).toLowerCase();
  const sameTarget = machines.filter(
    (machine) => machine.providerId === providerId && machine.name.toLowerCase() === target,
  );
  return sameTarget.find((machine) => machine.workspace === runner.workspace) ?? sameTarget[0];
}

/**
 * Builds the Computers page model: every known computer (this machine, saved
 * machine profiles, and remote targets seen in threads) with its projects, and
 * a project index that shows where the same project lives across computers.
 */
export function buildComputerInventory<T extends InventoryThread>(
  threads: readonly T[],
  machines: readonly CloudMachine[],
  options: { localName?: string } = {},
): ComputerInventory<T> {
  const computers = new Map<string, ComputerEntry<T>>();
  const ensure = (key: string, create: () => ComputerEntry<T>): ComputerEntry<T> => {
    const existing = computers.get(key);
    if (existing) return existing;
    const entry = create();
    computers.set(key, entry);
    return entry;
  };
  const empty = (): Pick<ComputerEntry<T>, "projects" | "threadCount" | "runningCount" | "updatedAt"> => ({
    projects: [],
    threadCount: 0,
    runningCount: 0,
    updatedAt: 0,
  });

  ensure(LOCAL_COMPUTER_KEY, () => ({
    key: LOCAL_COMPUTER_KEY,
    name: options.localName || "This computer",
    providerId: "",
    kind: "local",
    workspace: "",
    ...empty(),
  }));
  for (const machine of machines) {
    ensure(machineKey(machine.providerId, machine.name), () => ({
      key: machineKey(machine.providerId, machine.name),
      name: machine.name,
      providerId: machine.providerId,
      kind: "remote",
      machineId: machine.id,
      workspace: machine.workspace,
      ...empty(),
    }));
  }

  const projectsByKey = new Map<string, ComputerProject<T>>();
  for (const thread of threads) {
    if (thread.id.startsWith("demo-")) continue;
    let computer: ComputerEntry<T>;
    let path: string;
    if (isRemoteRunner(thread.runner)) {
      const runner = thread.runner;
      const providerId = effectiveRunnerProviderId(runner);
      const machine = findMachineForRunner(runner, machines);
      const target = remoteRunnerTargetName(runner);
      const key = machine ? machineKey(machine.providerId, machine.name) : machineKey(providerId, target);
      computer = ensure(key, () => ({
        key,
        name: target,
        providerId,
        kind: "remote",
        workspace: runner.workspace,
        ...empty(),
      }));
      path = thread.cwd || runner.workspace;
    } else {
      computer = computers.get(LOCAL_COMPUTER_KEY)!;
      path = thread.cwd;
    }

    const projectKey = `${computer.key}::${path || "workspace"}`;
    let project = projectsByKey.get(projectKey);
    if (!project) {
      const name = projectNameForPath(path);
      project = {
        key: projectKey,
        projectKey: name.toLowerCase(),
        name,
        path: path || "",
        computerKey: computer.key,
        threads: [],
        updatedAt: 0,
        runningCount: 0,
      };
      projectsByKey.set(projectKey, project);
      computer.projects.push(project);
    }
    const running = thread.status?.type === "running" ? 1 : 0;
    project.threads.push(thread);
    project.updatedAt = Math.max(project.updatedAt, thread.updatedAt);
    project.runningCount += running;
    computer.threadCount += 1;
    computer.runningCount += running;
    computer.updatedAt = Math.max(computer.updatedAt, thread.updatedAt);
  }

  for (const computer of computers.values()) {
    computer.projects.sort((left, right) => right.updatedAt - left.updatedAt || left.name.localeCompare(right.name));
    for (const project of computer.projects) {
      project.threads.sort((left, right) => right.updatedAt - left.updatedAt);
    }
  }

  const sortedComputers = [...computers.values()].toSorted((left, right) => {
    if (left.kind !== right.kind) return left.kind === "local" ? -1 : 1;
    return right.updatedAt - left.updatedAt || left.name.localeCompare(right.name);
  });

  const crossProjects = new Map<string, CrossComputerProject<T>>();
  for (const computer of sortedComputers) {
    for (const project of computer.projects) {
      const existing = crossProjects.get(project.projectKey);
      if (existing) {
        existing.locations.push(project);
        existing.updatedAt = Math.max(existing.updatedAt, project.updatedAt);
      } else {
        crossProjects.set(project.projectKey, {
          projectKey: project.projectKey,
          name: project.name,
          locations: [project],
          updatedAt: project.updatedAt,
        });
      }
    }
  }
  const projects = [...crossProjects.values()].toSorted(
    (left, right) =>
      right.locations.length - left.locations.length ||
      right.updatedAt - left.updatedAt ||
      left.name.localeCompare(right.name),
  );

  return { computers: sortedComputers, projects };
}

/** SSH config hosts that are not yet saved as a machine profile. */
export function unsavedSshHosts(
  hosts: readonly SshConfigHostEntry[],
  machines: readonly CloudMachine[],
): SshConfigHostEntry[] {
  const saved = new Set(
    machines
      .filter((machine) => machine.providerId === "ssh")
      .map((machine) => machine.name.trim().toLowerCase()),
  );
  return hosts.filter(
    (host) =>
      !host.alias.includes("*") &&
      !saved.has(host.alias.trim().toLowerCase()) &&
      !saved.has(host.hostName.trim().toLowerCase()),
  );
}
