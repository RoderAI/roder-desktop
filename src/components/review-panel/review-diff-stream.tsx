import { Virtualizer as DiffsVirtualizer } from "@pierre/diffs";
import { PatchDiff, VirtualizerContext } from "@pierre/diffs/react";
import { ChevronRight, FileDiff, RefreshCw, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { CenteredText, InlineText, PanelError } from "@/components/review-panel/review-dialogs";
import type { ReviewDiffOptions, ReviewDiffViewMode } from "@/components/review-panel/review-types";
import type { ReviewDiffState, ReviewFile } from "@/hooks/use-review-changes";
import { reviewFileTreeStatusLabel } from "@/lib/review-panel-ui";
import { normalizeUnifiedDiffPatch } from "@/lib/tool-preview";
import { cn } from "@/lib/utils";
import type { HunkRecord, VcsChangeStatus } from "@/types/roder";

export function DiffVirtualizerScrollArea({
  children,
  onScroll,
  onScrollRootChange,
}: {
  children: React.ReactNode;
  onScroll: React.UIEventHandler<HTMLElement>;
  onScrollRootChange: (node: HTMLElement | null) => void;
}): React.JSX.Element {
  const [virtualizer] = useState(() =>
    typeof window === "undefined"
      ? undefined
      : new DiffsVirtualizer({
          overscrollSize: 1_200,
          intersectionObserverMargin: 4_800,
        }),
  );

  function setRoot(node: HTMLElement | null): void {
    if (node) {
      onScrollRootChange(node);
      virtualizer?.setup(node);
      return;
    }
    virtualizer?.cleanUp();
    onScrollRootChange(null);
  }

  return (
    <VirtualizerContext.Provider value={virtualizer}>
      <section
        ref={setRoot}
        className="workspace-scrollbar min-h-0 min-w-0 flex-1 overflow-auto bg-background"
        onScroll={onScroll}
      >
        {children}
      </section>
    </VirtualizerContext.Provider>
  );
}

export function DiffStream({
  collapseOverrides,
  diffStatesByPath,
  diffOptions,
  fallbackCollapsed,
  files,
  ignoringWhitespace,
  rollbackHunksByPath,
  canRestoreVcs,
  scrollRoot,
  onCollapsedChange,
  onRefresh,
  onLoadFull,
  onRevert,
  onNearViewportChange,
  onSectionRef,
}: {
  collapseOverrides: Record<string, boolean>;
  diffStatesByPath: Record<string, ReviewDiffState>;
  diffOptions: ReviewDiffOptions;
  fallbackCollapsed: boolean;
  files: ReviewFile[];
  ignoringWhitespace: boolean;
  rollbackHunksByPath: Map<string, HunkRecord[]>;
  canRestoreVcs: boolean;
  scrollRoot: HTMLElement | null;
  onCollapsedChange: (path: string, collapsed: boolean) => void;
  onLoadFull: (path: string) => void;
  onRefresh: (path: string, options?: { force?: boolean }) => void;
  onRevert: (path: string) => void;
  onNearViewportChange: (path: string, nearViewport: boolean) => void;
  onSectionRef: (path: string, section: HTMLElement | null) => void;
}): React.JSX.Element {
  if (files.length === 0) {
    return <CenteredText>No changed files to review.</CenteredText>;
  }

  return (
    <div className="min-w-full divide-y divide-border">
      {files.map((file) => {
        const revertible = (rollbackHunksByPath.get(file.path)?.length ?? 0) > 0 || canRestoreVcs;
        return (
          <DiffFileSection
            key={file.path}
            collapsed={collapseOverrides[file.path] ?? fallbackCollapsed}
            diffState={diffStatesByPath[file.path] ?? { status: "idle", patch: "" }}
            diffOptions={diffOptions}
            file={file}
            ignoringWhitespace={ignoringWhitespace}
            canRevert={revertible}
            scrollRoot={scrollRoot}
            onCollapsedChange={onCollapsedChange}
            onLoadFull={onLoadFull}
            onNearViewportChange={onNearViewportChange}
            onRefresh={onRefresh}
            onRevert={onRevert}
            onSectionRef={onSectionRef}
          />
        );
      })}
    </div>
  );
}

function DiffFileSection({
  collapsed,
  diffState,
  diffOptions,
  file,
  ignoringWhitespace,
  canRevert,
  scrollRoot,
  onCollapsedChange,
  onRefresh,
  onLoadFull,
  onRevert,
  onNearViewportChange,
  onSectionRef,
}: {
  collapsed: boolean;
  diffState: ReviewDiffState;
  diffOptions: ReviewDiffOptions;
  file: ReviewFile;
  ignoringWhitespace: boolean;
  canRevert: boolean;
  scrollRoot: HTMLElement | null;
  onCollapsedChange: (path: string, collapsed: boolean) => void;
  onLoadFull: (path: string) => void;
  onRefresh: (path: string, options?: { force?: boolean }) => void;
  onRevert: (path: string) => void;
  onNearViewportChange: (path: string, nearViewport: boolean) => void;
  onSectionRef: (path: string, section: HTMLElement | null) => void;
}): React.JSX.Element {
  const [sectionNode, setSectionNode] = useState<HTMLElement | null>(null);

  function setSection(section: HTMLElement | null): void {
    setSectionNode(section);
    onSectionRef(file.path, section);
  }

  useEffect(() => {
    if (!scrollRoot || !sectionNode || file.binary) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          onNearViewportChange(file.path, entry.isIntersecting);
        }
      },
      {
        root: scrollRoot,
        rootMargin: "900px 0px",
        threshold: 0,
      },
    );
    observer.observe(sectionNode);
    return () => {
      observer.disconnect();
      onNearViewportChange(file.path, false);
    };
  }, [file.binary, file.path, onNearViewportChange, scrollRoot, sectionNode]);

  return (
    <section
      ref={setSection}
      className="review-diff-file-section scroll-mt-0 border-border bg-background last:border-b"
      data-review-file-path={file.path}
    >
      <DiffFileBody
        collapsed={collapsed}
        diffState={diffState}
        diffOptions={diffOptions}
        file={file}
        ignoringWhitespace={ignoringWhitespace}
        canRevert={canRevert}
        onLoadFull={() => onLoadFull(file.path)}
        onCollapsedChange={() => onCollapsedChange(file.path, !collapsed)}
        onRefresh={() => onRefresh(file.path, { force: true })}
        onRevert={() => onRevert(file.path)}
      />
    </section>
  );
}

function DiffFileBody({
  collapsed,
  diffState,
  diffOptions,
  file,
  ignoringWhitespace,
  canRevert,
  onCollapsedChange,
  onRefresh,
  onLoadFull,
  onRevert,
}: {
  collapsed: boolean;
  diffState: ReviewDiffState;
  diffOptions: ReviewDiffOptions;
  file: ReviewFile;
  ignoringWhitespace: boolean;
  canRevert: boolean;
  onCollapsedChange: () => void;
  onLoadFull: () => void;
  onRefresh: () => void;
  onRevert: () => void;
}): React.JSX.Element {
  // Preserve options identity for third-party @pierre/diffs PatchDiff while still allowing per-file collapse overrides.
  const fileDiffOptions = useMemo(() => ({ ...diffOptions, collapsed }), [collapsed, diffOptions]);

  if (file.binary) {
    return (
      <>
        <FallbackFileHeader file={file} canRevert={canRevert} onRevert={onRevert} />
        <InlineText>Binary file cannot be previewed.</InlineText>
      </>
    );
  }
  if (diffState.status === "error") {
    return (
      <>
        <FallbackFileHeader file={file} canRevert={canRevert} onRevert={onRevert} />
        <div className="space-y-3 p-4">
          <PanelError message={diffState.error} inline />
          <Button variant="outline" size="sm" onClick={onRefresh}>
            <RefreshCw className="size-3.5" />
            Retry
          </Button>
        </div>
      </>
    );
  }
  if (diffState.status === "loading" && !diffState.patch) {
    return (
      <>
        <FallbackFileHeader file={file} loading canRevert={canRevert} onRevert={onRevert} />
        <InlineText>Loading diff…</InlineText>
      </>
    );
  }
  if (!diffState.patch) {
    const whitespaceIgnoredForFile = ignoringWhitespace && file.source !== "hunk";
    const emptyMessage =
      diffState.status === "ready"
        ? whitespaceIgnoredForFile
          ? "No non-whitespace changes to show."
          : "No diff content to show."
        : "Loading diff...";
    return (
      <>
        <FallbackFileHeader file={file} canRevert={canRevert} onRevert={onRevert} />
        <InlineText>{emptyMessage}</InlineText>
      </>
    );
  }
  if (diffState.status === "ready" && diffState.truncated) {
    return (
      <>
        <FallbackFileHeader file={file} canRevert={canRevert} onRevert={onRevert} />
        <div className="space-y-3 p-4">
          <PanelError message="This diff is too large to render completely in the first page." inline />
          <Button variant="outline" size="sm" onClick={onLoadFull}>
            <FileDiff className="size-3.5" />
            Load full diff
          </Button>
        </div>
      </>
    );
  }
  return (
    <PatchDiff
      patch={normalizeUnifiedDiffPatch(diffState.patch)}
      options={fileDiffOptions}
      renderHeaderPrefix={() => (
        <DiffFileCollapseButton collapsed={collapsed} filePath={file.path} onToggle={onCollapsedChange} />
      )}
      renderHeaderMetadata={
        canRevert ? () => <DiffFileRevertButton filePath={file.path} onRevert={onRevert} /> : undefined
      }
      disableWorkerPool
      className="block min-w-full"
    />
  );
}

function DiffFileRevertButton({ filePath, onRevert }: { filePath: string; onRevert: () => void }): React.JSX.Element {
  return (
    <button
      type="button"
      className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={`Revert ${filePath}`}
      title={`Revert ${filePath}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onRevert();
      }}
    >
      <Undo2 className="size-3.5 shrink-0" />
      <span>Revert</span>
    </button>
  );
}

function DiffFileCollapseButton({
  collapsed,
  filePath,
  onToggle,
}: {
  collapsed: boolean;
  filePath: string;
  onToggle: () => void;
}): React.JSX.Element {
  const label = collapsed ? `Expand ${filePath}` : `Collapse ${filePath}`;

  return (
    <button
      type="button"
      className="flex size-7 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
    >
      <ChevronRight className={cn("size-4 transition-transform", !collapsed && "rotate-90")} />
    </button>
  );
}

function FallbackFileHeader({
  file,
  loading = false,
  canRevert = false,
  onRevert,
}: {
  file: ReviewFile;
  loading?: boolean;
  canRevert?: boolean;
  onRevert?: () => void;
}): React.JSX.Element {
  return (
    <div className="flex min-h-11 items-center gap-2 border-b border-border px-3">
      <FileDiff className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-base font-medium">{file.path}</div>
        {file.oldPath && <div className="truncate text-base text-muted-foreground">Renamed from {file.oldPath}</div>}
      </div>
      <StatusPill status={file.status} />
      {canRevert && onRevert && <DiffFileRevertButton filePath={file.path} onRevert={onRevert} />}
      {loading && <RefreshCw className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
    </div>
  );
}

function StatusPill({ status }: { status: VcsChangeStatus }): React.JSX.Element | null {
  const label = reviewFileTreeStatusLabel(status);
  if (!label) {
    return null;
  }
  return (
    <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-base font-medium text-muted-foreground">
      {label}
    </span>
  );
}

export function getReviewDiffOptions({
  collapsed,
  diffStyle,
}: {
  collapsed: boolean;
  diffStyle: ReviewDiffViewMode;
}): ReviewDiffOptions {
  return {
    collapsed,
    diffStyle,
    hunkSeparators: "line-info-basic",
    overflow: "scroll",
    stickyHeader: true,
    theme: {
      dark: "pierre-dark-soft",
      light: "pierre-light",
    },
    themeType: "system",
    unsafeCSS: `
      :host {
        --diffs-header-font-family: var(--font-ui);
        --diffs-font-family: var(--font-code);
        --diffs-font-size: var(--font-size-code);
        --diffs-line-height: calc(var(--font-size-code) + 12px);
      }

      [data-diffs-header=default] {
        cursor: default;
        font-size: var(--font-size-ui);
        line-height: 1.5;
        padding-inline: 12px;
      }

      [data-diffs-header=default] * {
        cursor: default;
      }

      [data-change-icon] {
        box-sizing: border-box;
        width: 28px;
        height: 28px;
        padding: 5px;
      }

      [data-header-content] slot[name='header-prefix'] + [data-change-icon] {
        display: none;
      }

      [data-header-content] [data-title],
      [data-header-content] [data-prev-name] {
        font-weight: 500;
      }
    `,
  };
}
