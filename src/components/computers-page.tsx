import { Link } from "@tanstack/react-router";
import { Cloud, Folder, Laptop, Network, Plus, RefreshCw, Server, Ship, TerminalSquare } from "lucide-react";
import { useState } from "react";
import { useAppShell } from "@/components/app-shell-context";
import { SettingsCloudMachinesPanel } from "@/components/settings-cloud-machines-panel";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMountEffect } from "@/hooks/use-mount-effect";
import {
  buildComputerInventory,
  unsavedSshHosts,
  type ComputerEntry,
  type ComputerProject,
  type CrossComputerProject,
} from "@/lib/computers";
import { relativeAge } from "@/lib/relative-age";
import { cn } from "@/lib/utils";
import { useCloudMachinesStore } from "@/stores/cloud-machines-store";
import { useRoderStore } from "@/stores/roder-store";
import type { RoderThread } from "@/types/roder";

type ComputersTab = "overview" | "manage";

export function ComputersPage(): React.JSX.Element {
  const { newThreadInFolder } = useAppShell();
  const threads = useRoderStore((state) => state.threads);
  const machines = useCloudMachinesStore((state) => state.machines);
  const localSsh = useCloudMachinesStore((state) => state.localSsh);
  const busy = useCloudMachinesStore((state) => state.busy);
  const error = useCloudMachinesStore((state) => state.error);
  const refresh = useCloudMachinesStore((state) => state.refresh);
  const [tab, setTab] = useState<ComputersTab>("overview");
  const localName =
    window.roderDesktop?.hostName?.replace(/\.local$/u, "") ||
    (window.roderDesktop?.platform === "darwin" ? "This Mac" : "This computer");
  const inventory = buildComputerInventory(threads, machines, { localName });
  const computersByKey = new Map(inventory.computers.map((computer) => [computer.key, computer]));
  const sharedProjects = inventory.projects.filter((project) => project.locations.length > 1);
  const sshHosts = unsavedSshHosts(localSsh?.hosts ?? [], machines);

  useMountEffect(() => {
    void refresh().catch(() => undefined);
  });

  const startAgent = (project: Pick<ComputerProject, "path">, computer: ComputerEntry<RoderThread>): void => {
    newThreadInFolder(project.path, computer.kind === "local" ? "" : computer.machineId);
  };

  return (
    <main className="flex h-full min-h-0 flex-col bg-background text-base font-medium">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-base font-semibold">Computers</h1>
          <p className="text-sm font-normal text-muted-foreground">
            {inventory.computers.length} {inventory.computers.length === 1 ? "computer" : "computers"} ·{" "}
            {inventory.projects.length} {inventory.projects.length === 1 ? "project" : "projects"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <nav aria-label="Computers views" className="flex items-center gap-1">
            {(["overview", "manage"] as const).map((item) => (
              <Button
                key={item}
                type="button"
                size="sm"
                variant="ghost"
                className={cn("rounded-lg", tab === item && "bg-accent/60")}
                aria-pressed={tab === item}
                onClick={() => setTab(item)}
              >
                {item === "overview" ? "Overview" : "Manage"}
              </Button>
            ))}
          </nav>
          <Button
            size="sm"
            variant="outline"
            className="rounded-lg"
            disabled={busy}
            onClick={() => void refresh().catch(() => undefined)}
          >
            <RefreshCw className={cn("size-4", busy && "animate-spin")} />
            {busy ? "Refreshing…" : "Refresh"}
          </Button>
          <Button size="sm" className="rounded-lg" onClick={() => setTab("manage")}>
            <Plus className="size-4" />
            Add computer
          </Button>
        </div>
      </div>

      {tab === "manage" ? (
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-border">
          <div className="@container mx-auto w-full max-w-[860px] py-4">
            <SettingsCloudMachinesPanel />
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-border">
          <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-8 px-4 py-5">
            {error ? (
              <p role="alert" className="rounded-xl border border-destructive/40 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            ) : null}

            <section aria-labelledby="computers-heading" className="flex flex-col gap-3">
              <SectionHeading id="computers-heading" title="Computers & sandboxes" />
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {inventory.computers.map((computer) => (
                  <ComputerCard
                    key={computer.key}
                    computer={computer}
                    onNewAgent={(project) => startAgent(project, computer)}
                    onManage={() => setTab("manage")}
                  />
                ))}
              </ul>
            </section>

            <section aria-labelledby="cross-projects-heading" className="flex flex-col gap-3">
              <SectionHeading
                id="cross-projects-heading"
                title="Cross-computer projects"
                detail={
                  sharedProjects.length > 0
                    ? `${sharedProjects.length} on more than one computer`
                    : "Projects appear here once they have agents on more than one computer."
                }
              />
              {inventory.projects.length === 0 ? (
                <EmptyNote>No projects yet. Start an agent on any computer to see it here.</EmptyNote>
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {inventory.projects.map((project) => (
                    <ProjectRow
                      key={project.projectKey}
                      project={project}
                      computersByKey={computersByKey}
                      onNewAgent={(location) => {
                        const computer = computersByKey.get(location.computerKey);
                        if (computer) startAgent(location, computer);
                      }}
                    />
                  ))}
                </ul>
              )}
            </section>

            {sshHosts.length > 0 ? (
              <section aria-labelledby="ssh-hosts-heading" className="flex flex-col gap-3">
                <SectionHeading
                  id="ssh-hosts-heading"
                  title="SSH hosts not yet added"
                  detail={localSsh?.configPath ? `From ${localSsh.configPath}` : undefined}
                />
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {sshHosts.map((host) => (
                    <li key={host.alias} className="flex items-center gap-3 px-3 py-2">
                      <TerminalSquare className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">
                        {host.alias}
                        <span className="ml-2 text-sm font-normal text-muted-foreground">
                          {host.user ? `${host.user}@` : ""}
                          {host.hostName}
                          {host.port !== 22 ? `:${host.port}` : ""}
                        </span>
                      </span>
                      <Button size="sm" variant="ghost" className="rounded-lg" onClick={() => setTab("manage")}>
                        Add
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        </div>
      )}
    </main>
  );
}

function SectionHeading({ id, title, detail }: { id: string; title: string; detail?: string }): React.JSX.Element {
  return (
    <div className="flex items-baseline gap-3">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {detail ? <p className="text-sm font-normal text-muted-foreground">{detail}</p> : null}
    </div>
  );
}

function EmptyNote({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <p className="rounded-xl border border-dashed border-border px-3 py-4 text-sm font-normal text-muted-foreground">
      {children}
    </p>
  );
}

export function ComputerIcon({
  computer,
  className,
}: {
  computer: Pick<ComputerEntry, "kind" | "providerId">;
  className?: string;
}): React.JSX.Element {
  const iconClass = cn("size-4 shrink-0", className);
  if (computer.kind === "local") return <Laptop className={iconClass} />;
  if (computer.providerId === "ssh") return <Server className={iconClass} />;
  if (computer.providerId === "tailscale") return <Network className={iconClass} />;
  if (computer.providerId === "boat") return <Ship className={iconClass} />;
  return <Cloud className={iconClass} />;
}

function providerLabel(computer: Pick<ComputerEntry, "kind" | "providerId">): string {
  if (computer.kind === "local") return "Local";
  if (computer.providerId === "ssh") return "SSH";
  if (computer.providerId === "tailscale") return "Tailscale";
  return computer.providerId ? computer.providerId[0]!.toUpperCase() + computer.providerId.slice(1) : "Remote";
}

function canStartAgents(computer: ComputerEntry): boolean {
  return computer.kind === "local" || Boolean(computer.machineId);
}

function ComputerCard({
  computer,
  onNewAgent,
  onManage,
}: {
  computer: ComputerEntry<RoderThread>;
  onNewAgent: (project: Pick<ComputerProject, "path">) => void;
  onManage: () => void;
}): React.JSX.Element {
  const startable = canStartAgents(computer);
  const defaultPath = computer.projects[0]?.path ?? computer.workspace;
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-xl border border-border p-3">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-accent/60">
          <ComputerIcon computer={computer} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold">{computer.name}</span>
            <span className="rounded-md border border-border px-1.5 text-xs font-normal text-muted-foreground">
              {providerLabel(computer)}
            </span>
            {computer.runningCount > 0 ? (
              <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
                <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                {computer.runningCount} running
              </span>
            ) : null}
          </div>
          <p className="truncate text-sm font-normal text-muted-foreground" title={computer.workspace}>
            {computer.workspace ||
              (computer.kind === "local" ? "Runs agents on this machine" : "No workspace path")}
          </p>
        </div>
      </div>

      {computer.projects.length > 0 ? (
        <ul className="flex flex-col gap-0.5">
          {computer.projects.slice(0, 4).map((project) => (
            <li key={project.key} className="group flex items-center gap-2 rounded-lg px-1 py-0.5 hover:bg-accent/40">
              <Folder className="size-3.5 shrink-0 text-muted-foreground" />
              <Link
                to="/threads/$threadId"
                params={{ threadId: project.threads[0]!.id }}
                className="min-w-0 flex-1 truncate text-sm focus-visible:ring-2 focus-visible:ring-ring"
                title={project.path}
              >
                {project.name}
              </Link>
              <span className="text-xs font-normal text-muted-foreground">
                {project.threads.length} · {relativeAge(project.updatedAt)}
              </span>
              {startable ? (
                <button
                  type="button"
                  aria-label={`New agent in ${project.name} on ${computer.name}`}
                  className="grid size-5 place-items-center rounded-md text-muted-foreground opacity-0 hover:bg-accent focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
                  onClick={() => onNewAgent(project)}
                >
                  <Plus className="size-3.5" />
                </button>
              ) : null}
            </li>
          ))}
          {computer.projects.length > 4 ? (
            <li className="px-1 text-xs font-normal text-muted-foreground">
              +{computer.projects.length - 4} more projects
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="text-sm font-normal text-muted-foreground">No agents yet.</p>
      )}

      <div className="mt-auto flex items-center gap-2">
        {startable ? (
          <Button size="sm" variant="outline" className="rounded-lg" onClick={() => onNewAgent({ path: defaultPath })}>
            <Plus className="size-4" />
            New agent
          </Button>
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button size="sm" variant="outline" className="rounded-lg" onClick={onManage}>
                  Save computer
                </Button>
              }
            />
            <TooltipContent>Save this computer as a machine profile to start new agents on it.</TooltipContent>
          </Tooltip>
        )}
        {computer.kind === "remote" && startable ? (
          <Button size="sm" variant="ghost" className="rounded-lg" onClick={onManage}>
            Manage
          </Button>
        ) : null}
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          {computer.threadCount} {computer.threadCount === 1 ? "thread" : "threads"}
          {computer.updatedAt ? ` · ${relativeAge(computer.updatedAt)}` : ""}
        </span>
      </div>
    </li>
  );
}

function ProjectRow({
  project,
  computersByKey,
  onNewAgent,
}: {
  project: CrossComputerProject<RoderThread>;
  computersByKey: Map<string, ComputerEntry<RoderThread>>;
  onNewAgent: (location: ComputerProject<RoderThread>) => void;
}): React.JSX.Element {
  return (
    <li className="flex flex-col gap-2 px-3 py-2.5 md:flex-row md:items-center">
      <div className="flex min-w-0 items-center gap-2 md:w-56">
        <Folder className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-semibold">{project.name}</span>
        {project.locations.length > 1 ? (
          <span className="rounded-md bg-accent/60 px-1.5 text-xs font-normal">{project.locations.length} computers</span>
        ) : null}
      </div>
      <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5">
        {project.locations.map((location) => {
          const computer = computersByKey.get(location.computerKey);
          if (!computer) return null;
          const startable = canStartAgents(computer);
          return (
            <li
              key={location.key}
              className="flex min-w-0 items-center gap-1.5 rounded-lg border border-border py-0.5 pl-2 pr-1 text-sm"
              title={location.path}
            >
              <ComputerIcon computer={computer} className="size-3.5 text-muted-foreground" />
              <Link
                to="/threads/$threadId"
                params={{ threadId: location.threads[0]!.id }}
                className="max-w-48 truncate focus-visible:ring-2 focus-visible:ring-ring"
              >
                {computer.name}
              </Link>
              {location.runningCount > 0 ? (
                <span className="size-1.5 rounded-full bg-emerald-500" aria-label="Running" />
              ) : null}
              <span className="text-xs font-normal text-muted-foreground">{relativeAge(location.updatedAt)}</span>
              {startable ? (
                <button
                  type="button"
                  aria-label={`New agent in ${project.name} on ${computer.name}`}
                  className="grid size-5 place-items-center rounded-md text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onNewAgent(location)}
                >
                  <Plus className="size-3.5" />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </li>
  );
}
