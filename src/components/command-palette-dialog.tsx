import {
  Bot,
  CirclePlus,
  Cog,
  Computer,
  Cpu,
  FileSearch,
  Files,
  FolderPlus,
  GitCompareArrows,
  Globe2,
  LayoutTemplate,
  ListTodo,
  MessageSquare,
  MessagesSquare,
  Minimize2,
  Network,
  Paintbrush,
  PanelLeft,
  PanelRight,
  Puzzle,
  Sparkles,
  Store,
  TerminalSquare,
} from "lucide-react";
import * as React from "react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { currentPlatform, shortcutLabel } from "@/lib/platform-shortcuts";
import { providerName, visibleModelIdsFor } from "@/lib/roder-models";
import type { RouteWorkspacePanel } from "@/lib/route-search";
import { useRoderStore } from "@/stores/roder-store";
import type { SettingsSection } from "@/stores/theme-store";
import type { AgentBackendId, RoderThread } from "@/types/roder";

export type CommandPaletteRouteTarget = "/threads" | "/issues" | "/roders" | "/computers" | "/plugins/explore";

export type CommandPaletteDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeThreadId: string;
  threads: RoderThread[];
  sidebarOpen: boolean;
  workspacePanelOpen: boolean;
  onNewThread: () => void;
  onNewProject: () => void;
  onOpenFileSearch: () => void;
  onToggleSidebar: () => void;
  onToggleWorkspacePanel: () => void;
  onCompactContext: () => void;
  onOpenWorkspacePanel: (panel: RouteWorkspacePanel) => void;
  onNavigateRoute: (to: CommandPaletteRouteTarget) => void;
  onSelectThread: (threadId: string) => void;
  onOpenSettings: (section: SettingsSection) => void;
  platform?: string;
};

export const COMMAND_PALETTE_SETTINGS_SECTIONS: ReadonlyArray<{ id: SettingsSection; label: string }> = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "providers", label: "Providers" },
  { id: "cloud-machines", label: "Cloud Machines" },
  { id: "models", label: "Models" },
  { id: "skills", label: "Skills" },
  { id: "extensions", label: "Extensions" },
  { id: "browser", label: "Browser" },
  { id: "computer-use", label: "Computer use" },
  { id: "terminal", label: "Terminal" },
  { id: "mcp", label: "MCP servers" },
  { id: "usage", label: "Usage" },
];

const PANEL_ITEMS: ReadonlyArray<{
  id: RouteWorkspacePanel;
  label: string;
  shortcut?: { key: string; shift?: boolean };
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "files", label: "Files", shortcut: { key: "E", shift: true }, Icon: Files },
  { id: "review", label: "Review", shortcut: { key: "G", shift: true }, Icon: GitCompareArrows },
  { id: "terminal", label: "Terminal", shortcut: { key: "J" }, Icon: TerminalSquare },
  { id: "browser", label: "Browser", Icon: Globe2 },
  { id: "subagents", label: "Swarm", shortcut: { key: "S", shift: true }, Icon: Network },
  { id: "canvas", label: "Canvas", Icon: Paintbrush },
  { id: "design", label: "Design", Icon: LayoutTemplate },
  { id: "extensions", label: "Extensions", Icon: Puzzle },
];

const ROUTE_ITEMS: ReadonlyArray<{
  to: CommandPaletteRouteTarget;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { to: "/threads", label: "Threads", Icon: MessagesSquare },
  { to: "/issues", label: "Issues", Icon: ListTodo },
  { to: "/roders", label: "Roders", Icon: Sparkles },
  { to: "/computers", label: "Computers", Icon: Computer },
  { to: "/plugins/explore", label: "Plugins", Icon: Store },
];

const BACKEND_ITEMS: ReadonlyArray<{ id: AgentBackendId; label: string }> = [
  { id: "roder", label: "Roder" },
  { id: "codex", label: "Codex" },
  { id: "claude-code", label: "Claude Code" },
  { id: "antigravity", label: "Antigravity" },
  { id: "pi", label: "Pi" },
];

export function CommandPaletteDialog({
  open,
  onOpenChange,
  activeThreadId,
  threads,
  sidebarOpen,
  workspacePanelOpen,
  onNewThread,
  onNewProject,
  onOpenFileSearch,
  onToggleSidebar,
  onToggleWorkspacePanel,
  onCompactContext,
  onOpenWorkspacePanel,
  onNavigateRoute,
  onSelectThread,
  onOpenSettings,
  platform = currentPlatform(),
}: CommandPaletteDialogProps): React.JSX.Element {
  const models = useRoderStore((state) => state.models);
  const hiddenModelIds = useRoderStore((state) => state.hiddenModelIds);
  const selectedModel = useRoderStore((state) => state.selectedModel);
  const selectedModelProvider = useRoderStore((state) => state.selectedModelProvider);
  const setSelectedModel = useRoderStore((state) => state.setSelectedModel);
  const activeBackend = useRoderStore((state) => state.activeBackend);
  const agentBackends = useRoderStore((state) => state.agentBackends);
  const selectAgentBackend = useRoderStore((state) => state.selectAgentBackend);

  const visibleIdSet = new Set(visibleModelIdsFor(models, hiddenModelIds));
  const paletteModels = models.filter((model) => visibleIdSet.has(`${model.modelProvider}:${model.id}`)).slice(0, 30);
  const recentThreads = threads.slice(0, 10);

  function runAndClose(action: () => void): void {
    onOpenChange(false);
    action();
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command Palette"
      description="Search actions, panels, routes, models, backends, threads, and settings."
      className="max-w-xl"
    >
      <Command>
        <CommandInput placeholder="Type a command or search..." />
        <CommandList className="max-h-96">
          <CommandEmpty>No matching commands.</CommandEmpty>

          <CommandGroup heading="Actions">
            <CommandItem value="New Agent new thread chat" onSelect={() => runAndClose(onNewThread)}>
              <CirclePlus />
              <span>New Agent</span>
              <CommandShortcut>{shortcutLabel(platform, "N")}</CommandShortcut>
            </CommandItem>
            <CommandItem value="Open Project add folder workspace" onSelect={() => runAndClose(onNewProject)}>
              <FolderPlus />
              <span>Open Project</span>
              <CommandShortcut>{shortcutLabel(platform, "O")}</CommandShortcut>
            </CommandItem>
            <CommandItem value="Find File search files" onSelect={() => runAndClose(onOpenFileSearch)}>
              <FileSearch />
              <span>Find File</span>
              <CommandShortcut>{shortcutLabel(platform, "P")}</CommandShortcut>
            </CommandItem>
            <CommandItem value="Toggle Sidebar show hide sidebar" onSelect={() => runAndClose(onToggleSidebar)}>
              <PanelLeft />
              <span>{sidebarOpen ? "Hide Sidebar" : "Show Sidebar"}</span>
              <CommandShortcut>{shortcutLabel(platform, "B")}</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="Toggle Workspace Panel right panel"
              onSelect={() => runAndClose(onToggleWorkspacePanel)}
            >
              <PanelRight />
              <span>{workspacePanelOpen ? "Hide Workspace Panel" : "Show Workspace Panel"}</span>
              <CommandShortcut>{shortcutLabel(platform, "B", { mod: true, shift: true })}</CommandShortcut>
            </CommandItem>
            {activeThreadId ? (
              <CommandItem
                value="Compact Context thread compact summarize"
                onSelect={() => runAndClose(onCompactContext)}
              >
                <Minimize2 />
                <span>Compact Context</span>
              </CommandItem>
            ) : null}
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="Workspace Panels">
            {PANEL_ITEMS.map(({ id, label, shortcut, Icon }) => (
              <CommandItem
                key={id}
                value={`panel ${label} ${id}`}
                onSelect={() => runAndClose(() => onOpenWorkspacePanel(id))}
              >
                <Icon />
                <span>{label}</span>
                {shortcut ? (
                  <CommandShortcut>
                    {shortcutLabel(platform, shortcut.key, { mod: true, shift: shortcut.shift })}
                  </CommandShortcut>
                ) : null}
              </CommandItem>
            ))}
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="Routes">
            {ROUTE_ITEMS.map(({ to, label, Icon }) => (
              <CommandItem
                key={to}
                value={`route ${label} ${to}`}
                onSelect={() => runAndClose(() => onNavigateRoute(to))}
              >
                <Icon />
                <span>{label}</span>
              </CommandItem>
            ))}
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="Backends">
            {BACKEND_ITEMS.map(({ id, label }) => {
              const status = agentBackends[id];
              const isCurrent = activeBackend === id;
              const disabled = id !== "roder" && !status?.connected;
              return (
                <CommandItem
                  key={id}
                  value={`backend ${label} ${id}`}
                  disabled={disabled}
                  data-checked={isCurrent ? "true" : undefined}
                  onSelect={() => runAndClose(() => void selectAgentBackend(id))}
                >
                  <Cpu />
                  <span>Use {label} backend</span>
                  {disabled ? (
                    <CommandShortcut>Not connected</CommandShortcut>
                  ) : isCurrent ? (
                    <CommandShortcut>Active</CommandShortcut>
                  ) : null}
                </CommandItem>
              );
            })}
          </CommandGroup>

          {paletteModels.length > 0 ? (
            <>
              <CommandSeparator />
              <CommandGroup heading="Models">
                {paletteModels.map((model) => {
                  const isCurrent = model.id === selectedModel && model.modelProvider === selectedModelProvider;
                  const label = model.displayName || model.name || model.id;
                  const provider = providerName(model.modelProvider);
                  return (
                    <CommandItem
                      key={`${model.modelProvider}:${model.id}`}
                      value={`model ${label} ${model.id} ${provider} ${model.modelProvider}`}
                      data-checked={isCurrent ? "true" : undefined}
                      onSelect={() => runAndClose(() => void setSelectedModel(model.id, model.modelProvider))}
                    >
                      <Bot />
                      <span className="truncate">{label}</span>
                      <CommandShortcut>{provider}</CommandShortcut>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </>
          ) : null}

          {recentThreads.length > 0 ? (
            <>
              <CommandSeparator />
              <CommandGroup heading="Recent Threads">
                {recentThreads.map((thread) => {
                  const title = thread.name ?? (thread.preview || "Untitled agent");
                  return (
                    <CommandItem
                      key={thread.id}
                      value={`thread ${title} ${thread.cwd}`}
                      onSelect={() => runAndClose(() => onSelectThread(thread.id))}
                    >
                      <MessageSquare />
                      <span className="truncate">{title}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </>
          ) : null}

          <CommandSeparator />

          <CommandGroup heading="Settings">
            {COMMAND_PALETTE_SETTINGS_SECTIONS.map(({ id, label }) => (
              <CommandItem
                key={id}
                value={`settings ${label} ${id}`}
                onSelect={() => runAndClose(() => onOpenSettings(id))}
              >
                <Cog />
                <span>Settings: {label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
