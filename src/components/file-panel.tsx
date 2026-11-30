import { RefreshCw } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FilePanelSidebar, filePanelSidebarState } from "@/components/file-panel/file-panel-sidebar";
import { OpenFileTabs } from "@/components/file-panel/file-panel-tabs";
import { FileViewer, type FileViewerLineHighlight } from "@/components/file-panel/file-viewer";
import { useFilePanelSearch } from "@/components/file-panel/use-file-panel-search";
import { useOpenFileTabs } from "@/components/file-panel/use-open-file-tabs";
import {
  consumePendingOpenFileIntent,
  peekPendingOpenFileIntent,
  RODER_OPEN_FILE_PANEL_EVENT,
  type OpenFilePanelEventDetail,
} from "@/components/markdown-link";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { useFilePanelTree } from "@/hooks/use-file-panel-tree";
import { isRemoteWorkspaceId } from "@/lib/cloud-machines";
import {
  filePanelDirectoryChain,
  filePanelRootItems,
  filePanelSelectionKey,
  filePanelTreePathForIndexedPath,
  filePanelWorkspaceFilesAvailable,
  filePanelWorkspaceKey,
  isWithinRoot,
  normalizeRelativePath,
  type FilePanelIndexedPath,
  type FilePanelSelectionIntent,
} from "@/lib/file-panel";
import { cn } from "@/lib/utils";
import type { WorkspaceRoot } from "@/types/roder";

export { FileMarkdownPreview } from "@/components/file-panel/file-viewer";

export type FilePanelLineSelectionIntent = FilePanelSelectionIntent;

export type FilePanelProps = {
  workspaceId: string;
  roots: WorkspaceRoot[];
  selectedRootId: string;
  appServerMethods: string[];
  selectionIntent?: FilePanelLineSelectionIntent | null;
};

type CachedOpenFileEvent = OpenFilePanelEventDetail & { id: number };

let cachedOpenFileEventSeq = 0;
let cachedOpenFileEvent: CachedOpenFileEvent | null = null;
let moduleOpenFileListenerTarget: EventTarget | null = null;

export function ensureModuleOpenFileListener(): void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return;
  }
  if (moduleOpenFileListenerTarget === window) {
    return;
  }
  moduleOpenFileListenerTarget = window;
  window.addEventListener(RODER_OPEN_FILE_PANEL_EVENT, (event: Event) => {
    const detail = (event as CustomEvent<OpenFilePanelEventDetail | undefined>).detail;
    if (!detail || typeof detail.path !== "string" || !detail.path.trim()) {
      return;
    }
    cachedOpenFileEvent = {
      id: (cachedOpenFileEventSeq += 1),
      path: detail.path,
      ...(detail.line !== undefined ? { line: detail.line } : {}),
      ...(detail.endLine !== undefined ? { endLine: detail.endLine } : {}),
    };
  });
}

ensureModuleOpenFileListener();

export function cachePendingOpenFilePanelEvent(detail: OpenFilePanelEventDetail): void {
  cachedOpenFileEvent = {
    id: (cachedOpenFileEventSeq += 1),
    path: detail.path,
    ...(detail.line !== undefined ? { line: detail.line } : {}),
    ...(detail.endLine !== undefined ? { endLine: detail.endLine } : {}),
  };
}

export function peekCachedOpenFilePanelEvent(): CachedOpenFileEvent | null {
  return cachedOpenFileEvent;
}

export function clearCachedOpenFilePanelEvent(): void {
  cachedOpenFileEvent = null;
}

export type ResolvedOpenFileIntent = {
  indexedPath: FilePanelIndexedPath;
  line?: number;
  endLine?: number;
};

export function consumePendingOpenFileForRoots(roots: readonly WorkspaceRoot[]): ResolvedOpenFileIntent | null {
  if (roots.length === 0) {
    return null;
  }
  const pending = peekPendingOpenFileIntent() ?? peekCachedOpenFilePanelEvent();
  if (!pending) {
    return null;
  }
  consumePendingOpenFileIntent();
  clearCachedOpenFilePanelEvent();
  const indexedPath = resolveWorkspaceFilePath(pending.path, roots);
  if (!indexedPath) {
    return null;
  }
  return {
    indexedPath,
    ...(pending.line !== undefined ? { line: pending.line } : {}),
    ...(pending.endLine !== undefined ? { endLine: pending.endLine } : {}),
  };
}

export function resolveWorkspaceFilePath(
  rawPath: string,
  roots: readonly WorkspaceRoot[],
): FilePanelIndexedPath | null {
  if (!rawPath.trim() || roots.length === 0) {
    return null;
  }
  let candidate = rawPath.trim();
  if (/^file:/iu.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      candidate = decodeURIComponent(parsed.pathname);
    } catch {
      return null;
    }
  }
  candidate = candidate.replaceAll("\\", "/");
  if (/^\/[a-zA-Z]:\//u.test(candidate)) {
    candidate = candidate.slice(1);
  }

  const isAbsolute = candidate.startsWith("/") || /^[a-zA-Z]:\//u.test(candidate);
  if (isAbsolute) {
    const normalizedAbsolute = candidate.replace(/\/+$/u, "");
    const matchingRoots = roots
      .map((root) => ({ root, normalizedRootPath: root.path.replaceAll("\\", "/").replace(/\/+$/u, "") }))
      .filter(({ normalizedRootPath }) => isWithinRoot(normalizedRootPath, normalizedAbsolute))
      .toSorted((left, right) => right.normalizedRootPath.length - left.normalizedRootPath.length);
    const match = matchingRoots[0];
    if (!match) {
      return null;
    }
    const relativePath = normalizeRelativePath(normalizedAbsolute.slice(match.normalizedRootPath.length));
    if (!relativePath || relativePath === ".." || relativePath.startsWith("../")) {
      return null;
    }
    return { rootId: match.root.id, relativePath, kind: "file" };
  }

  const normalized = normalizeRelativePath(candidate);
  if (!normalized || normalized === ".." || normalized.startsWith("../")) {
    return null;
  }

  if (roots.length > 1) {
    const slashIndex = normalized.indexOf("/");
    if (slashIndex > 0) {
      const prefix = normalized.slice(0, slashIndex);
      const matchedByName = roots.find((root) => root.name === prefix);
      if (matchedByName) {
        const relativePath = normalizeRelativePath(normalized.slice(slashIndex + 1));
        if (relativePath && relativePath !== ".." && !relativePath.startsWith("../")) {
          return { rootId: matchedByName.id, relativePath, kind: "file" };
        }
      }
    }
  }

  return { rootId: roots[0].id, relativePath: normalized, kind: "file" };
}

export function FilePanel({
  workspaceId,
  roots,
  selectedRootId,
  appServerMethods,
  selectionIntent = null,
}: FilePanelProps): React.JSX.Element {
  const filesystemAvailable = isRemoteWorkspaceId(workspaceId) || filePanelWorkspaceFilesAvailable(appServerMethods);
  const orderedRoots = orderWorkspaceRoots(roots, selectedRootId);
  const workspaceKey = filePanelWorkspaceKey(workspaceId, orderedRoots, selectedRootId, filesystemAvailable);
  const scopedSelectionIntent = selectionIntent?.workspaceId === workspaceId ? selectionIntent : null;

  return (
    <FilePanelSession
      key={workspaceKey}
      workspaceId={workspaceId}
      roots={orderedRoots}
      filesystemAvailable={filesystemAvailable}
      selectionIntent={scopedSelectionIntent}
    />
  );
}

type LineHighlightTarget = FileViewerLineHighlight & {
  tabKey: string;
};

function FilePanelSession({
  workspaceId,
  roots,
  filesystemAvailable,
  selectionIntent,
}: {
  workspaceId: string;
  roots: WorkspaceRoot[];
  filesystemAvailable: boolean;
  selectionIntent: FilePanelLineSelectionIntent | null;
}): React.JSX.Element {
  const { state, refresh, loadDirectory } = useFilePanelTree({ workspaceId, roots, available: filesystemAvailable });
  const rootItems = filePanelRootItems(roots);
  const [expandedTreePaths, setExpandedTreePaths] = useState<string[]>([]);
  const [lineHighlightTarget, setLineHighlightTarget] = useState<LineHighlightTarget | null>(null);
  const lineHighlightSeqRef = useRef(0);
  const fileSearch = useFilePanelSearch({ workspaceId, filesystemAvailable });
  const fileTabs = useOpenFileTabs({ workspaceId, rootItems });
  const visibleIndexedPaths = fileSearch.searching ? fileSearch.searchState.indexedPaths : state.indexedPaths;
  const sidebarState = filePanelSidebarState(state.status, fileSearch.searchState.status, fileSearch.searching);
  const directoryErrorCount = state.status === "ready" ? state.directoryErrors.length : 0;

  function openDirectory(indexedPath: FilePanelIndexedPath): void {
    const directoryChain = filePanelDirectoryChain(indexedPath);
    const treePaths = directoryChain.flatMap(
      (directoryPath) => filePanelTreePathForIndexedPath(roots, directoryPath) ?? [],
    );
    if (treePaths.length > 0) {
      setExpandedTreePaths((currentPaths) => [...new Set([...currentPaths, ...treePaths])]);
    }
    void loadDirectoryChain(directoryChain, loadDirectory);
  }

  function openFileWithOptionalLine(indexedPath: FilePanelIndexedPath, line?: number, endLine?: number): void {
    fileTabs.openFile(indexedPath);
    const tabKey = filePanelSelectionKey({ rootId: indexedPath.rootId, relativePath: indexedPath.relativePath });
    if (line !== undefined && Number.isSafeInteger(line) && line >= 1) {
      lineHighlightSeqRef.current += 1;
      setLineHighlightTarget({
        tabKey,
        line,
        ...(endLine !== undefined && endLine >= line ? { endLine } : {}),
        requestId: lineHighlightSeqRef.current,
      });
    } else {
      setLineHighlightTarget((current) => (current?.tabKey === tabKey ? null : current));
    }
  }

  const handleOpenFileDetail = useEffectEvent((detail: OpenFilePanelEventDetail): boolean => {
    if (roots.length === 0) {
      return false;
    }
    const resolved = resolveWorkspaceFilePath(detail.path, roots);
    if (resolved) {
      openFileWithOptionalLine(resolved, detail.line, detail.endLine);
    }
    return true;
  });

  const consumePendingForRoots = useEffectEvent((): void => {
    const resolved = consumePendingOpenFileForRoots(roots);
    if (!resolved) {
      return;
    }
    openFileWithOptionalLine(resolved.indexedPath, resolved.line, resolved.endLine);
  });

  useEffect(() => {
    ensureModuleOpenFileListener();
    if (roots.length === 0) {
      return;
    }
    consumePendingForRoots();
  }, [roots]);

  useEffect(() => {
    ensureModuleOpenFileListener();
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
      return;
    }

    function onOpenFilePanelEvent(event: Event): void {
      const detail = (event as CustomEvent<OpenFilePanelEventDetail | undefined>).detail;
      if (!detail || typeof detail.path !== "string" || !detail.path.trim()) {
        return;
      }
      if (handleOpenFileDetail(detail)) {
        consumePendingOpenFileIntent();
        clearCachedOpenFilePanelEvent();
      } else {
        cachePendingOpenFilePanelEvent(detail);
      }
    }

    window.addEventListener(RODER_OPEN_FILE_PANEL_EVENT, onOpenFilePanelEvent);
    return () => {
      window.removeEventListener(RODER_OPEN_FILE_PANEL_EVENT, onOpenFilePanelEvent);
    };
  }, []);

  const activeLineHighlight: FileViewerLineHighlight | null =
    lineHighlightTarget && lineHighlightTarget.tabKey === fileTabs.activeTabKey
      ? {
          line: lineHighlightTarget.line,
          endLine: lineHighlightTarget.endLine,
          requestId: lineHighlightTarget.requestId,
        }
      : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      {selectionIntent && (
        <FilePanelSelectionIntentConsumer
          key={selectionIntent.id}
          intent={selectionIntent}
          onOpenFile={openFileWithOptionalLine}
          onOpenDirectory={openDirectory}
        />
      )}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
        <OpenFileTabs
          tabs={fileTabs.openTabs}
          activeKey={fileTabs.activeTabKey}
          onSelect={fileTabs.setActiveTabKey}
          onClose={fileTabs.closeFileTab}
        />
        <Button
          variant="ghost"
          size="icon-xs"
          className="shrink-0 rounded-md"
          aria-label="Refresh files"
          title="Refresh files"
          disabled={state.status === "loading" || state.status === "unavailable" || state.status === "empty"}
          onClick={refresh}
        >
          <RefreshCw className={cn("size-3.5", state.status === "loading" && "animate-spin")} />
        </Button>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(190px,240px)_minmax(0,1fr)]">
        <aside className="flex min-h-0 min-w-0 flex-col border-r border-border bg-background">
          <div className="px-3 py-2">
            <input
              value={fileSearch.search}
              type="search"
              placeholder="Search files"
              className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-base font-medium outline-none transition-shadow placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
              aria-label="Search files"
              disabled={state.status === "unavailable" || state.status === "empty"}
              onChange={(event) => fileSearch.searchWorkspaceFiles(event.currentTarget.value)}
            />
            {fileSearch.searchResultLimitSummary && (
              <div className="mt-1.5 px-0.5 text-sm font-medium text-muted-foreground">
                {fileSearch.searchResultLimitSummary}
              </div>
            )}
          </div>
          <FilePanelSidebar
            roots={roots}
            indexedPaths={visibleIndexedPaths}
            search={fileSearch.search}
            state={sidebarState}
            directoryErrorCount={directoryErrorCount}
            onOpenFile={(indexedPath) => openFileWithOptionalLine(indexedPath)}
            onOpenDirectory={openDirectory}
            expandedTreePaths={expandedTreePaths}
          />
        </aside>
        <FileViewer
          state={fileTabs.viewState}
          lineHighlight={activeLineHighlight}
          onClearLineHighlight={() => setLineHighlightTarget(null)}
          onMarkdownViewModeChange={fileTabs.setActiveFileMarkdownViewMode}
        />
      </div>
    </div>
  );
}

function FilePanelSelectionIntentConsumer({
  intent,
  onOpenFile,
  onOpenDirectory,
}: {
  intent: FilePanelLineSelectionIntent;
  onOpenFile: (indexedPath: FilePanelIndexedPath, line?: number, endLine?: number) => void;
  onOpenDirectory: (indexedPath: FilePanelIndexedPath) => void;
}): null {
  useMountEffect(() => {
    if (intent.indexedPath.kind === "directory") {
      onOpenDirectory(intent.indexedPath);
      return;
    }
    consumePendingOpenFileIntent();
    clearCachedOpenFilePanelEvent();
    onOpenFile(intent.indexedPath, intent.line, intent.endLine);
  });
  return null;
}

function loadDirectoryChain(
  directoryChain: readonly FilePanelIndexedPath[],
  loadDirectory: (indexedPath: FilePanelIndexedPath) => Promise<void>,
): Promise<void> {
  return directoryChain.reduce<Promise<void>>(
    (chain, directoryPath) => chain.then(() => loadDirectory(directoryPath)),
    Promise.resolve(),
  );
}

function orderWorkspaceRoots(roots: WorkspaceRoot[], selectedRootId: string): WorkspaceRoot[] {
  if (!selectedRootId) {
    return roots;
  }
  return roots.toSorted((left, right) => {
    if (left.id === selectedRootId) {
      return -1;
    }
    if (right.id === selectedRootId) {
      return 1;
    }
    return 0;
  });
}
