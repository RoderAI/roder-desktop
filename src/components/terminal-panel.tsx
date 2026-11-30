import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITerminalOptions } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { Check, Cloud, MessageSquarePlus, Plus, RotateCw, Search, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  dispatchComposerAppend,
  extractTerminalChatSnippet,
  findTerminalBufferMatches,
  stepTerminalMatchIndex,
  TerminalSearchBar,
  type TerminalSearchMatch,
} from "@/components/terminal/terminal-search-bar";
import { Button } from "@/components/ui/button";
import type { ActiveRemoteWorkspace } from "@/lib/cloud-machines";
import { terminalThemeForSettings } from "@/lib/terminal-theme";
import { cn } from "@/lib/utils";
import { useThemeStore, type TerminalThemeSettings } from "@/stores/theme-store";

export const TERMINAL_LINE_HEIGHT = 1.2;

export type TerminalConnectionState = "connecting" | "connected" | "error";

export type TerminalTab = {
  id: string;
  sessionId: string;
  label: string;
  reconnectGeneration: number;
};

export type WorkspaceTerminalTabs = {
  tabs: TerminalTab[];
  activeTabId: string;
  nextTabNumber: number;
};

type TerminalTabStatus = { connectionState: TerminalConnectionState; exitCode: number | null };
type TerminalSessionHandle = { extractChatSnippet: () => string; openSearch: () => void };
type TerminalAppearance = { codeFont: string; codeFontSize: number; terminalThemeSettings: TerminalThemeSettings };

export function createTerminalOptions({
  codeFont,
  codeFontSize,
  terminalThemeSettings,
}: TerminalAppearance): ITerminalOptions {
  return {
    cursorBlink: true,
    drawBoldTextInBrightColors: true,
    fontFamily: codeFont,
    fontSize: codeFontSize,
    lineHeight: TERMINAL_LINE_HEIGHT,
    minimumContrastRatio: 1,
    theme: terminalThemeForSettings(terminalThemeSettings),
  };
}

export function applyTerminalAppearanceOptions(
  terminal: { options: Pick<ITerminalOptions, "fontFamily" | "fontSize" | "theme"> },
  { codeFont, codeFontSize, terminalThemeSettings }: TerminalAppearance,
): void {
  terminal.options.fontFamily = codeFont;
  terminal.options.fontSize = codeFontSize;
  terminal.options.theme = terminalThemeForSettings(terminalThemeSettings);
}

export function createInitialWorkspaceTerminalTabs(baseSessionId: string): WorkspaceTerminalTabs {
  return {
    tabs: [{ id: "tab-1", sessionId: baseSessionId, label: "Shell 1", reconnectGeneration: 0 }],
    activeTabId: "tab-1",
    nextTabNumber: 2,
  };
}

export function addWorkspaceTerminalTab(state: WorkspaceTerminalTabs, baseSessionId: string): WorkspaceTerminalTabs {
  const number = state.nextTabNumber;
  const id = `tab-${number}`;
  return {
    tabs: [
      ...state.tabs,
      { id, sessionId: `${baseSessionId}:${id}`, label: `Shell ${number}`, reconnectGeneration: 0 },
    ],
    activeTabId: id,
    nextTabNumber: number + 1,
  };
}

export function closeWorkspaceTerminalTab(
  state: WorkspaceTerminalTabs,
  tabId: string,
): { nextState: WorkspaceTerminalTabs; closedSessionId: string | null } {
  if (state.tabs.length <= 1) return { nextState: state, closedSessionId: null };
  const index = state.tabs.findIndex((tab) => tab.id === tabId);
  if (index === -1) return { nextState: state, closedSessionId: null };
  const closedTab = state.tabs[index];
  const remainingTabs = state.tabs.filter((tab) => tab.id !== tabId);
  const nextActiveTabId =
    state.activeTabId === tabId
      ? (remainingTabs[Math.min(index, remainingTabs.length - 1)]?.id ?? remainingTabs[0].id)
      : state.activeTabId;
  return {
    nextState: { ...state, tabs: remainingTabs, activeTabId: nextActiveTabId },
    closedSessionId: closedTab.sessionId,
  };
}

export function restartWorkspaceTerminalTab(state: WorkspaceTerminalTabs, tabId: string): WorkspaceTerminalTabs {
  return {
    ...state,
    tabs: state.tabs.map((tab) =>
      tab.id === tabId ? { ...tab, reconnectGeneration: tab.reconnectGeneration + 1 } : tab,
    ),
  };
}

export function shouldShowTerminalRestartButton({
  remoteWorkspace,
  exitCode,
  connectionState,
}: {
  remoteWorkspace: ActiveRemoteWorkspace | null;
  exitCode: number | null;
  connectionState: TerminalConnectionState;
}): boolean {
  return Boolean(remoteWorkspace) || exitCode !== null || connectionState === "error";
}

type TerminalPanelProps = { active?: boolean; cwd: string; remoteWorkspace?: ActiveRemoteWorkspace | null };

export function TerminalPanel({ active = true, cwd, remoteWorkspace = null }: TerminalPanelProps): React.JSX.Element {
  const baseSessionId = remoteWorkspace ? remoteWorkspace.workspaceId : `local:${cwd || "primary"}`;
  const workspaceScopeKey = remoteWorkspace ? `remote:${remoteWorkspace.workspaceId}` : `local:${cwd || "primary"}`;
  const [tabsByWorkspace, setTabsByWorkspace] = useState<Record<string, WorkspaceTerminalTabs>>({});
  const [statusBySessionId, setStatusBySessionId] = useState<Record<string, TerminalTabStatus>>({});
  const [addedToChat, setAddedToChat] = useState(false);
  const addedTimerRef = useRef<number | null>(null);
  const sessionHandlesRef = useRef(new Map<string, TerminalSessionHandle>());

  const workspaceTabs = tabsByWorkspace[workspaceScopeKey] ?? createInitialWorkspaceTerminalTabs(baseSessionId);
  const activeTab = workspaceTabs.tabs.find((tab) => tab.id === workspaceTabs.activeTabId) ?? workspaceTabs.tabs[0];
  const activeStatus: TerminalTabStatus = statusBySessionId[activeTab.sessionId] ?? {
    connectionState: remoteWorkspace ? "connecting" : "connected",
    exitCode: null,
  };
  const showRestart = shouldShowTerminalRestartButton({
    remoteWorkspace,
    exitCode: activeStatus.exitCode,
    connectionState: activeStatus.connectionState,
  });

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) window.clearTimeout(addedTimerRef.current);
    };
  }, []);

  function updateWorkspaceTabs(updater: (current: WorkspaceTerminalTabs) => WorkspaceTerminalTabs): void {
    setTabsByWorkspace((current) => {
      const existing = current[workspaceScopeKey] ?? createInitialWorkspaceTerminalTabs(baseSessionId);
      return { ...current, [workspaceScopeKey]: updater(existing) };
    });
  }

  function handleCloseTab(tabId: string): void {
    const { nextState, closedSessionId } = closeWorkspaceTerminalTab(workspaceTabs, tabId);
    if (!closedSessionId) return;
    setTabsByWorkspace((current) => ({ ...current, [workspaceScopeKey]: nextState }));
    setStatusBySessionId((current) => {
      const next = { ...current };
      delete next[closedSessionId];
      return next;
    });
    sessionHandlesRef.current.delete(closedSessionId);
    void window.roderDesktop?.terminalStop?.(closedSessionId).catch(() => undefined);
  }

  function handleRestartActiveTab(): void {
    setStatusBySessionId((current) => ({
      ...current,
      [activeTab.sessionId]: { connectionState: remoteWorkspace ? "connecting" : "connected", exitCode: null },
    }));
    updateWorkspaceTabs((current) => restartWorkspaceTerminalTab(current, activeTab.id));
  }

  function handleStatusChange(sessionId: string, status: TerminalTabStatus): void {
    setStatusBySessionId((current) => {
      const existing = current[sessionId];
      if (existing && existing.connectionState === status.connectionState && existing.exitCode === status.exitCode) {
        return current;
      }
      return { ...current, [sessionId]: status };
    });
  }

  function handleAddToChat(): void {
    const snippet = sessionHandlesRef.current.get(activeTab.sessionId)?.extractChatSnippet() ?? "";
    if (!snippet || !dispatchComposerAppend(snippet)) return;
    setAddedToChat(true);
    if (addedTimerRef.current !== null) window.clearTimeout(addedTimerRef.current);
    addedTimerRef.current = window.setTimeout(() => {
      setAddedToChat(false);
      addedTimerRef.current = null;
    }, 1500);
  }

  const restartLabel = remoteWorkspace ? "Reconnect remote terminal" : "Restart terminal";

  return (
    <div className="flex h-full min-h-0 flex-col border-l border-border bg-[var(--terminal-background,#1e1e2e)]">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2.5 text-base text-muted-foreground">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <div role="tablist" aria-label="Terminal tabs" className="flex min-w-0 items-center gap-1 overflow-x-auto">
            {workspaceTabs.tabs.map((tab) => {
              const isSelected = tab.id === activeTab.id;
              const tabStatus = statusBySessionId[tab.sessionId];
              const isExited = tabStatus?.exitCode !== null && tabStatus?.exitCode !== undefined;
              return (
                <div
                  key={tab.id}
                  className={cn(
                    "flex h-7 shrink-0 items-center rounded-md transition-colors",
                    isSelected
                      ? "bg-accent/60 text-foreground"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className="flex h-full items-center gap-1.5 px-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => updateWorkspaceTabs((current) => ({ ...current, activeTabId: tab.id }))}
                  >
                    <span>{tab.label}</span>
                    {isExited && <span className="text-xs text-muted-foreground">exited</span>}
                  </button>
                  {workspaceTabs.tabs.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Close ${tab.label}`}
                      title={`Close ${tab.label}`}
                      className="mr-1 grid size-4 place-items-center rounded-sm text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => handleCloseTab(tab.id)}
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0 rounded-md text-muted-foreground hover:text-foreground"
            aria-label="New terminal tab"
            title="New terminal tab"
            onClick={() => updateWorkspaceTabs((current) => addWorkspaceTerminalTab(current, baseSessionId))}
          >
            <Plus className="size-3.5" />
          </Button>
          {remoteWorkspace && (
            <span
              className="flex min-w-0 items-center gap-1.5 rounded-md bg-muted/40 px-2 py-0.5 text-sm text-muted-foreground"
              title={`${remoteWorkspace.providerId} · ${remoteWorkspace.targetName}:${remoteWorkspace.workspacePath}`}
            >
              <Cloud className="size-3.5 shrink-0" />
              <span className="truncate font-mono">
                {remoteWorkspace.label}:{remoteWorkspace.workspacePath}
              </span>
              {activeStatus.connectionState === "connecting" && <span className="shrink-0 text-xs">Connecting…</span>}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0 rounded-md text-muted-foreground hover:text-foreground"
            aria-label="Find in terminal"
            title="Find in terminal (Cmd/Ctrl+F)"
            onClick={() => sessionHandlesRef.current.get(activeTab.sessionId)?.openSearch()}
          >
            <Search className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="compact"
            className="h-6 shrink-0 gap-1 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground [&_svg]:size-3.5"
            aria-label="Add terminal output to chat"
            title="Add selection or recent terminal output to chat"
            onClick={handleAddToChat}
          >
            {addedToChat ? <Check aria-hidden="true" /> : <MessageSquarePlus aria-hidden="true" />}
            <span>{addedToChat ? "Added" : "Add to chat"}</span>
          </Button>
          {showRestart && (
            <Button
              type="button"
              variant="ghost"
              size={remoteWorkspace ? "icon-xs" : "compact"}
              className={cn(
                "shrink-0 rounded-md text-muted-foreground hover:text-foreground",
                !remoteWorkspace && "h-6 gap-1 px-2 text-sm [&_svg]:size-3.5",
              )}
              aria-label={restartLabel}
              title={restartLabel}
              onClick={handleRestartActiveTab}
            >
              <RotateCw className="size-3.5" />
              {!remoteWorkspace && <span>Restart</span>}
            </Button>
          )}
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {workspaceTabs.tabs.map((tab) => {
          const isTabActive = tab.id === activeTab.id;
          return (
            <TerminalPanelSession
              key={`${tab.sessionId}:${tab.reconnectGeneration}`}
              active={active && isTabActive}
              visible={isTabActive}
              sessionId={tab.sessionId}
              cwd={cwd}
              remoteWorkspace={remoteWorkspace}
              forceRestart={tab.reconnectGeneration > 0}
              onStatusChange={(status) => handleStatusChange(tab.sessionId, status)}
              onRegisterHandle={(handle) => {
                if (handle) sessionHandlesRef.current.set(tab.sessionId, handle);
                else sessionHandlesRef.current.delete(tab.sessionId);
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

function TerminalPanelSession({
  active,
  visible,
  sessionId,
  cwd,
  remoteWorkspace,
  forceRestart,
  onStatusChange,
  onRegisterHandle,
}: {
  active: boolean;
  visible: boolean;
  sessionId: string;
  cwd: string;
  remoteWorkspace: ActiveRemoteWorkspace | null;
  forceRestart: boolean;
  onStatusChange: (status: TerminalTabStatus) => void;
  onRegisterHandle: (handle: TerminalSessionHandle | null) => void;
}): React.JSX.Element {
  const terminalThemeSettings = useThemeStore((state) => state.settings.terminalTheme);
  const codeFont = useThemeStore((state) => state.settings.dark.codeFont);
  const codeFontSize = useThemeStore((state) => state.settings.codeFontSize);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const activeRef = useRef(active);
  const startedRef = useRef(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMatches, setSearchMatches] = useState<TerminalSearchMatch[]>([]);
  const [activeMatchIndex, setActiveMatchIndex] = useState(-1);

  const readInitialTerminalOptions = useEffectEvent(() =>
    createTerminalOptions({ codeFont, codeFontSize, terminalThemeSettings }),
  );
  const reportStatus = useEffectEvent((status: TerminalTabStatus) => onStatusChange(status));
  const registerHandle = useEffectEvent((handle: TerminalSessionHandle | null) => onRegisterHandle(handle));

  const selectTerminalMatch = useEffectEvent((match: TerminalSearchMatch | undefined) => {
    const terminal = terminalRef.current;
    if (!terminal) return;
    if (!match) {
      terminal.clearSelection();
      return;
    }
    terminal.select(match.col, match.row, match.length);
    terminal.scrollToLine(match.row);
  });

  const openSearchBar = useEffectEvent(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  });

  const fitAndResize = useEffectEvent((focus = false): void => {
    if (!activeRef.current) return;
    const terminal = terminalRef.current;
    const fit = fitRef.current;
    if (!terminal || !fit) return;
    fit.fit();
    if (startedRef.current) {
      void window.roderDesktop.terminalResize(terminal.cols, terminal.rows, sessionId);
    } else {
      startedRef.current = true;
      if (remoteWorkspace) reportStatus({ connectionState: "connecting", exitCode: null });
      void window.roderDesktop
        .terminalStart({
          id: sessionId,
          cols: terminal.cols,
          rows: terminal.rows,
          cwd,
          remoteWorkspaceId: remoteWorkspace?.workspaceId,
          forceRestart,
        })
        .then(() => reportStatus({ connectionState: "connected", exitCode: null }))
        .catch((error: unknown) => {
          reportStatus({ connectionState: "error", exitCode: null });
          const message = error instanceof Error ? error.message : "Could not start terminal session.";
          terminal.writeln(`\r\n\x1b[31m${message}\x1b[0m`);
        });
    }
    if (focus) terminal.focus();
  });

  useEffect(() => {
    activeRef.current = active;
    if (active) requestAnimationFrame(() => fitAndResize(true));
  }, [active]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const terminal = new Terminal(readInitialTerminalOptions());
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(host);
    terminalRef.current = terminal;
    fitRef.current = fit;

    registerHandle({
      extractChatSnippet: () => extractTerminalChatSnippet(terminal),
      openSearch: () => openSearchBar(),
    });

    const offData = window.roderDesktop.onTerminalData((payload) => {
      if (payload.id === sessionId) terminal.write(payload.data);
    });
    const offExit = window.roderDesktop.onTerminalExit((payload) => {
      if (payload.id === sessionId) {
        terminal.writeln("");
        terminal.writeln(`[process exited: ${payload.exitCode}]`);
        reportStatus({ connectionState: "connected", exitCode: payload.exitCode });
      }
    });
    const inputDisposable = terminal.onData((data) => {
      void window.roderDesktop.terminalWrite(data, sessionId);
    });
    const resizeObserver = new ResizeObserver(() => fitAndResize());
    resizeObserver.observe(host);

    requestAnimationFrame(() => fitAndResize(true));

    return () => {
      registerHandle(null);
      resizeObserver.disconnect();
      inputDisposable.dispose();
      offData();
      offExit();
      terminal.dispose();
      terminalRef.current = null;
      fitRef.current = null;
      startedRef.current = false;
    };
  }, [sessionId]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) return;
    applyTerminalAppearanceOptions(terminal, { codeFont, codeFontSize, terminalThemeSettings });
    requestAnimationFrame(() => fitAndResize());
  }, [codeFont, codeFontSize, terminalThemeSettings]);

  useEffect(() => {
    if (!active) return;
    function handleWindowKeyDown(event: KeyboardEvent): void {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "f") return;
      const container = containerRef.current;
      if (!container) return;
      const target = event.target instanceof Element ? event.target : null;
      const activeElement = document.activeElement instanceof Element ? document.activeElement : null;
      const selector = ".xterm, [data-find-scope='terminal']";
      const focusInsideTerminal =
        (target !== null && container.contains(target) && Boolean(target.closest(selector))) ||
        (activeElement !== null && container.contains(activeElement) && Boolean(activeElement.closest(selector)));
      if (!focusInsideTerminal) return;
      event.preventDefault();
      event.stopPropagation();
      openSearchBar();
    }
    window.addEventListener("keydown", handleWindowKeyDown, true);
    return () => window.removeEventListener("keydown", handleWindowKeyDown, true);
  }, [active]);

  function handleSearchQueryChange(nextQuery: string): void {
    setSearchQuery(nextQuery);
    const terminal = terminalRef.current;
    if (!terminal || !nextQuery) {
      setSearchMatches([]);
      setActiveMatchIndex(-1);
      terminal?.clearSelection();
      return;
    }
    const matches = findTerminalBufferMatches(terminal.buffer.active, nextQuery);
    setSearchMatches(matches);
    const nextIndex = matches.length > 0 ? 0 : -1;
    setActiveMatchIndex(nextIndex);
    selectTerminalMatch(nextIndex >= 0 ? matches[nextIndex] : undefined);
  }

  function handleStepSearch(delta: 1 | -1): void {
    const terminal = terminalRef.current;
    if (!terminal || !searchQuery) return;
    const matches = findTerminalBufferMatches(terminal.buffer.active, searchQuery);
    setSearchMatches(matches);
    const nextIndex = stepTerminalMatchIndex(activeMatchIndex, matches.length, delta);
    setActiveMatchIndex(nextIndex);
    selectTerminalMatch(nextIndex >= 0 ? matches[nextIndex] : undefined);
  }

  return (
    <div ref={containerRef} className={cn("relative flex min-h-0 flex-1 flex-col", !visible && "hidden")}>
      <TerminalSearchBar
        open={searchOpen}
        query={searchQuery}
        matchCount={searchMatches.length}
        activeMatchIndex={activeMatchIndex}
        inputRef={searchInputRef}
        onQueryChange={handleSearchQueryChange}
        onNext={() => handleStepSearch(1)}
        onPrevious={() => handleStepSearch(-1)}
        onClose={() => {
          setSearchOpen(false);
          terminalRef.current?.focus();
        }}
      />
      <div ref={hostRef} className="terminal-host min-h-0 flex-1 p-2" />
    </div>
  );
}
