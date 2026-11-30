import { FileTree, useFileTree } from "@pierre/trees/react";
import type { FileTree as FileTreeModel, GitStatus, GitStatusEntry } from "@pierre/trees";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReviewFile } from "@/hooks/use-review-changes";
import { reviewLatestSelectedFilePath } from "@/lib/review-panel-ui";
import type { VcsChangeStatus } from "@/types/roder";

const reviewFileTreeUnsafeCSS = `
  :host {
    --trees-bg-override: var(--color-background);
    --trees-input-bg-override: var(--color-background);
    --trees-search-bg-override: var(--color-background);
    --trees-search-fg-override: var(--color-foreground);
    --trees-search-font-weight-override: 400;
    --trees-fg-override: var(--color-foreground);
    --trees-fg-muted-override: var(--color-muted-foreground);
    --trees-selected-bg-override: var(--color-accent);
    --trees-selected-fg-override: var(--color-accent-foreground);
    --trees-border-color-override: var(--color-border);
    --trees-font-family-override: var(--font-ui);
    --trees-font-size-override: var(--font-size-ui);
    --trees-font-weight-regular-override: 500;
  }

  [data-file-tree-search-container] {
    padding-inline: 0.75rem;
    margin-bottom: 0.5rem;
  }

  [data-file-tree-search-input] {
    box-sizing: border-box;
    height: 2rem;
    margin-block: 0.5rem 0;
    padding-inline: 0.75rem;
    line-height: 1.5;
    color: var(--color-foreground);
    background-color: var(--color-background);
    border-color: var(--color-input);
    border-radius: var(--radius);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.05);
  }

  [data-file-tree-search-input]::placeholder {
    color: var(--color-muted-foreground);
    opacity: 1;
  }

  [data-file-tree-search-input]:focus-visible,
  [data-file-tree-search-input][data-file-tree-search-input-fake-focus='true'] {
    border-color: var(--color-ring);
    outline: none;
    box-shadow:
      0 1px 2px rgb(0 0 0 / 0.05),
      0 0 0 3px color-mix(in oklab, var(--color-ring) 50%, transparent);
  }
`;

// @pierre/trees stores unsafeCSS on the FileTree model at construction time.
// During Fast Refresh, remount just this child when the injected styles change.
export const reviewFileTreeModelKey = import.meta.env.DEV ? reviewFileTreeUnsafeCSS : undefined;

function selectOnlyReviewFile(model: FileTreeModel, path: string): boolean {
  const item = model.getItem(path);
  if (!item) {
    return false;
  }
  for (const selectedPath of model.getSelectedPaths()) {
    if (selectedPath !== path) {
      model.getItem(selectedPath)?.deselect();
    }
  }
  if (!item.isSelected()) {
    item.select();
  }
  return true;
}

export function ReviewFileTree({
  files,
  selectedPath,
  onSelectedPathChange,
}: {
  files: ReviewFile[];
  selectedPath: string;
  onSelectedPathChange: (path: string) => void;
}): React.JSX.Element {
  const fileMap = new Map(files.map((file) => [file.path, file]));
  const fileMapRef = useRef(fileMap);
  const modelRef = useRef<FileTreeModel | null>(null);
  const normalizingSelectionRef = useRef(false);
  const selectRef = useRef(onSelectedPathChange);
  const selectedPathRef = useRef(selectedPath);
  useLayoutEffect(() => {
    fileMapRef.current = fileMap;
    selectRef.current = onSelectedPathChange;
    selectedPathRef.current = selectedPath;
  });

  const { model } = useFileTree({
    paths: [],
    flattenEmptyDirectories: true,
    initialExpansion: "open",
    itemHeight: 32,
    search: true,
    stickyFolders: true,
    gitStatus: [],
    onSelectionChange: (paths) => {
      if (normalizingSelectionRef.current) {
        return;
      }
      const nextPath = reviewLatestSelectedFilePath(paths, fileMapRef.current.keys(), selectedPathRef.current);
      if (nextPath && (paths.length !== 1 || paths[0] !== nextPath)) {
        const currentModel = modelRef.current;
        if (currentModel) {
          normalizingSelectionRef.current = true;
          try {
            selectOnlyReviewFile(currentModel, nextPath);
          } finally {
            normalizingSelectionRef.current = false;
          }
        }
      }
      if (nextPath && nextPath !== selectedPathRef.current) {
        selectRef.current(nextPath);
      }
    },
    renderRowDecoration: ({ item }) => {
      const file = fileMapRef.current.get(item.path);
      if (!file) {
        return null;
      }
      return {
        text: fileStats(file),
        title: `${file.additions} additions, ${file.deletions} deletions`,
      };
    },
    unsafeCSS: reviewFileTreeUnsafeCSS,
  });
  useLayoutEffect(() => {
    modelRef.current = model;
  });

  // Preserve array identity so the imperative @pierre/trees model only resets when `files` actually changes.
  const paths = useMemo(() => files.map((file) => file.path), [files]);
  const gitStatus = useMemo<GitStatusEntry[]>(
    () => files.map((file) => ({ path: file.path, status: fileTreeGitStatus(file.status) })),
    [files],
  );

  useEffect(() => {
    model.resetPaths(paths, { initialExpandedPaths: directoryPaths(paths) });
    model.setGitStatus(gitStatus);
  }, [gitStatus, model, paths]);

  useEffect(() => {
    if (!selectedPath) {
      return;
    }
    normalizingSelectionRef.current = true;
    try {
      if (!selectOnlyReviewFile(model, selectedPath)) {
        return;
      }
    } finally {
      normalizingSelectionRef.current = false;
    }
    model.scrollToPath(selectedPath, { focus: false, offset: "nearest" });
  }, [model, selectedPath]);

  if (files.length === 0) {
    return <div className="px-3 py-4 text-base text-muted-foreground">No changes found.</div>;
  }

  return <FileTree model={model} className="block h-full w-full" />;
}

function fileTreeGitStatus(status: VcsChangeStatus): GitStatus {
  return status === "provider_native" ? "modified" : status;
}

function fileStats(file: Pick<ReviewFile, "additions" | "deletions">): string {
  if (file.additions === 0 && file.deletions === 0) {
    return "";
  }
  return `+${file.additions} -${file.deletions}`;
}

function directoryPaths(paths: string[]): string[] {
  const directories = new Set<string>();
  for (const path of paths) {
    const segments = path.split("/");
    for (let index = 1; index < segments.length; index += 1) {
      directories.add(segments.slice(0, index).join("/"));
    }
  }
  return Array.from(directories);
}
