import { useEffect, useId, useMemo, useState } from "react";
import { ReviewAiFindingsBanner } from "@/components/review-panel/review-ai-findings";
import {
  PanelError,
  ReviewCheckpointDialog,
  ReviewPublishDialog,
  ReviewRestoreDialog,
  ReviewRevertDialog,
} from "@/components/review-panel/review-dialogs";
import {
  DiffStream,
  DiffVirtualizerScrollArea,
  getReviewDiffOptions,
} from "@/components/review-panel/review-diff-stream";
import { ReviewFileTree, reviewFileTreeModelKey } from "@/components/review-panel/review-file-tree";
import { ReviewToolbar } from "@/components/review-panel/review-toolbar";
import {
  resolveReviewCapabilities,
  type ReviewDiffViewMode,
  type ReviewPanelProps,
  type ReviewPanelStyle,
} from "@/components/review-panel/review-types";
import { useReviewActions } from "@/components/review-panel/use-review-actions";
import { useReviewCheckpoints } from "@/components/review-panel/use-review-checkpoints";
import { useReviewScroll } from "@/components/review-panel/use-review-scroll";
import { useHorizontalResize } from "@/hooks/use-horizontal-resize";
import { useReviewChanges } from "@/hooks/use-review-changes";
import {
  reviewBranchAreaFiles,
  reviewChangedFilesHeadline,
  reviewChangedFilesTotals,
  reviewDiffPathsToLoad,
  reviewFileTreeDefaultVisible,
  reviewFileTreeToggleLabel,
  reviewFileTreeWidth,
  reviewFileTreeWidthBounds,
  type ReviewBranchAreaFilter,
} from "@/lib/review-panel-ui";
import type { RouteReviewScope } from "@/lib/route-search";

export type { ReviewPanelProps };

export function ReviewPanel({
  threadId,
  workspaceId,
  rootId,
  threadHunks,
  threadObservedChanges,
  threadLatestTurnId,
  scope,
  turnId,
  selectedPath,
  width,
  appServerMethods,
  onScopeChange,
  onSelectedPathChange,
}: ReviewPanelProps): React.JSX.Element {
  const [diffViewMode, setDiffViewMode] = useState<ReviewDiffViewMode>("split");
  const [diffsCollapsed, setDiffsCollapsed] = useState(false);
  const [diffCollapseOverrides, setDiffCollapseOverrides] = useState<Record<string, boolean>>({});
  const [showWhitespace, setShowWhitespace] = useState(true);
  const [branchAreaFilter, setBranchAreaFilter] = useState<ReviewBranchAreaFilter>("all");
  const [fileTreeVisible, setFileTreeVisible] = useState(reviewFileTreeDefaultVisible);
  const [fileTreeWidth, setFileTreeWidth] = useState<number>(reviewFileTreeWidthBounds.defaultValue);
  const [fileTreeResizing, setFileTreeResizing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const fileTreeId = useId();
  const effectiveBranchAreaFilter = scope === "branch" ? branchAreaFilter : "all";
  const capabilities = resolveReviewCapabilities({ threadId, workspaceId, rootId, appServerMethods });

  const {
    branchReviewAvailable,
    diffStatesByPath,
    effectiveTurnId,
    files,
    listState,
    loadDiff,
    loadFiles,
    loadFullDiff,
  } = useReviewChanges({
    threadId,
    workspaceId,
    rootId,
    scope,
    branchAreaFilter: effectiveBranchAreaFilter,
    turnId,
    selectedPath,
    ignoreWhitespace: !showWhitespace,
    appServerMethods,
    threadHunks,
    threadObservedChanges,
    threadLatestTurnId,
    onSelectedPathChange,
  });

  const fileTreeToggleLabel = reviewFileTreeToggleLabel(fileTreeVisible);
  const effectiveFileTreeWidth = reviewFileTreeWidth(fileTreeWidth, width);
  const reviewPanelStyle = { "--review-file-tree-width": `${effectiveFileTreeWidth}px` } as ReviewPanelStyle;
  const reviewFiles = reviewBranchAreaFiles(files, effectiveBranchAreaFilter);
  const reviewTotals = reviewChangedFilesTotals(reviewFiles);
  // PatchDiff treats options identity as input, so preserve referential identity until renderer settings change.
  const reviewDiffOptions = useMemo(
    () =>
      getReviewDiffOptions({
        collapsed: diffsCollapsed,
        diffStyle: diffViewMode,
      }),
    [diffViewMode, diffsCollapsed],
  );

  const scroll = useReviewScroll({ reviewFiles, selectedPath, onSelectedPathChange });

  const diffLoadablePaths = reviewFiles.filter((file) => !file.binary).map((file) => file.path);
  const loadablePathSet = new Set(diffLoadablePaths);
  const currentNearbyDiffPaths = new Set([...scroll.nearbyDiffPaths].filter((path) => loadablePathSet.has(path)));
  const diffPathsToLoad = reviewDiffPathsToLoad({
    files: diffLoadablePaths,
    selectedPath,
    nearbyPaths: currentNearbyDiffPaths,
    diffStatesByPath,
  });

  const beginFileTreeResize = useHorizontalResize(
    effectiveFileTreeWidth,
    (startWidth, deltaX) => {
      setFileTreeWidth(reviewFileTreeWidth(startWidth + deltaX, width));
    },
    { onActiveChange: setFileTreeResizing },
  );

  function refreshReview(): void {
    void loadFiles();
    for (const file of reviewFiles) {
      if (!file.binary) {
        loadDiff(file.path, { force: true });
      }
    }
  }

  const actions = useReviewActions({
    threadId,
    workspaceId,
    rootId,
    capabilities,
    onNotice: setActionNotice,
    onError: setActionError,
    onRefreshReview: refreshReview,
  });

  const checkpoints = useReviewCheckpoints({
    threadId,
    workspaceId,
    rootId,
    capabilities,
    threadHunks,
    reviewFiles,
    onNotice: setActionNotice,
    onError: setActionError,
    onRefreshReview: refreshReview,
  });

  function selectReviewScope(nextScope: RouteReviewScope, nextTurnId?: string): void {
    setBranchAreaFilter("all");
    onScopeChange(nextScope, nextTurnId);
  }

  function selectBranchArea(nextFilter: ReviewBranchAreaFilter): void {
    setBranchAreaFilter(nextFilter);
    onScopeChange("branch");
    if (scope !== "branch") {
      return;
    }
    const nextFiles = reviewBranchAreaFiles(files, nextFilter);
    if (selectedPath && nextFiles.some((file) => file.path === selectedPath)) {
      return;
    }
    onSelectedPathChange(nextFiles[0]?.path ?? "");
  }

  function setAllDiffsCollapsed(collapsed: boolean): void {
    setDiffsCollapsed(collapsed);
    setDiffCollapseOverrides({});
  }

  function setDiffFileCollapsed(path: string, collapsed: boolean): void {
    setDiffCollapseOverrides((current) => ({ ...current, [path]: collapsed }));
  }

  useEffect(() => {
    for (const path of diffPathsToLoad) {
      loadDiff(path);
    }
  }, [diffPathsToLoad, loadDiff]);

  const repositoryRoot =
    (listState.status === "ready" ? listState.repositoryRoot : undefined) ?? actions.vcsStatus?.workspace.root;

  return (
    <div className="flex h-full min-h-0 flex-col bg-card text-foreground">
      <ReviewToolbar
        fileTreeId={fileTreeId}
        fileTreeVisible={fileTreeVisible}
        fileTreeToggleLabel={fileTreeToggleLabel}
        scope={scope}
        branchAreaFilter={branchAreaFilter}
        effectiveTurnId={effectiveTurnId}
        branchReviewAvailable={branchReviewAvailable}
        capabilities={capabilities}
        vcsStatus={actions.vcsStatus}
        vcsLines={actions.vcsLines}
        vcsLoading={actions.vcsLoading}
        vcsBusy={actions.vcsBusy}
        aiReviewRunning={actions.aiReviewRunning}
        activeReview={actions.activeReview}
        publishers={actions.publishers}
        publishingReview={actions.publishingReview}
        creatingCheckpoint={checkpoints.creatingCheckpoint}
        restoringCheckpoint={checkpoints.restoringCheckpoint}
        reviewFileCount={reviewFiles.length}
        lastCheckpoint={checkpoints.lastCheckpoint}
        diffsCollapsed={diffsCollapsed}
        diffViewMode={diffViewMode}
        showWhitespace={showWhitespace}
        onToggleFileTree={() => setFileTreeVisible((visible) => !visible)}
        onSelectScope={selectReviewScope}
        onSelectBranchArea={selectBranchArea}
        onOpenVcsLines={() => void actions.refreshVcsLines()}
        onSwitchVcsLine={(line) => void actions.switchVcsLine(line)}
        onSyncVcs={(operation) => void actions.syncVcs(operation)}
        onStartAiReview={() => void actions.startAiReview()}
        onOpenPublishReview={() => actions.setPublishDialogOpen(true)}
        onOpenCheckpoint={() => {
          setActionError(null);
          checkpoints.setCheckpointDialogOpen(true);
        }}
        onOpenRestore={() => {
          setActionError(null);
          checkpoints.setRestoreDialogOpen(true);
        }}
        onCollapsedChange={setAllDiffsCollapsed}
        onDiffViewModeChange={setDiffViewMode}
        onRefresh={refreshReview}
        onShowWhitespaceChange={setShowWhitespace}
      />

      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-base">
          <span className="shrink-0 font-medium">{reviewChangedFilesHeadline(reviewFiles.length)}</span>
        </div>
        <span className="flex shrink-0 items-center gap-2 font-mono text-sm">
          <span className="text-emerald-600">+{reviewTotals.additions}</span>
          <span className="text-red-600">-{reviewTotals.deletions}</span>
        </span>
      </header>

      {listState.status === "error" && <PanelError message={listState.error} />}
      {actionError && <PanelError message={actionError} />}
      {actionNotice && (
        <div role="status" className="border-b border-border bg-muted/30 px-3 py-1.5 text-sm text-foreground">
          {actionNotice}
        </div>
      )}

      <ReviewAiFindingsBanner
        review={actions.activeReview}
        running={actions.aiReviewRunning}
        publishers={actions.publishers}
        publishing={actions.publishingReview}
        repositoryRoot={repositoryRoot}
        onSelectPath={scroll.handleSelectedPathChange}
        onOpenPublish={() => actions.setPublishDialogOpen(true)}
        onDismiss={actions.dismissActiveReview}
      />

      <div
        className="review-panel-content grid min-h-0 flex-1"
        data-file-tree-visible={fileTreeVisible ? "true" : undefined}
        data-file-tree-resizing={fileTreeResizing ? "true" : undefined}
        style={reviewPanelStyle}
      >
        <aside
          id={fileTreeId}
          className="review-file-tree-region relative min-h-0 overflow-hidden bg-background"
          aria-hidden={!fileTreeVisible}
          inert={!fileTreeVisible}
        >
          <div className="h-full min-w-0">
            <ReviewFileTree
              key={reviewFileTreeModelKey}
              files={reviewFiles}
              selectedPath={selectedPath}
              onSelectedPathChange={scroll.handleSelectedPathChange}
            />
          </div>
          <hr
            className="no-drag absolute inset-y-0 right-0 z-20 -mr-1 w-2 cursor-col-resize border-0 bg-transparent hover:bg-border"
            aria-label="Resize changed files"
            aria-orientation="vertical"
            aria-valuemax={reviewFileTreeWidth(width, width)}
            aria-valuemin={reviewFileTreeWidthBounds.min}
            aria-valuenow={effectiveFileTreeWidth}
            onPointerDown={beginFileTreeResize}
          />
        </aside>
        <DiffVirtualizerScrollArea onScroll={scroll.handleDiffScroll} onScrollRootChange={scroll.setDiffScrollNode}>
          <DiffStream
            diffStatesByPath={diffStatesByPath}
            collapseOverrides={diffCollapseOverrides}
            diffOptions={reviewDiffOptions}
            fallbackCollapsed={diffsCollapsed}
            files={reviewFiles}
            ignoringWhitespace={!showWhitespace}
            rollbackHunksByPath={checkpoints.rollbackHunksByPath}
            canRestoreVcs={capabilities.canRestoreVcs}
            scrollRoot={scroll.diffScrollElement}
            onCollapsedChange={setDiffFileCollapsed}
            onLoadFull={loadFullDiff}
            onRefresh={loadDiff}
            onRevert={checkpoints.openRevertDialog}
            onNearViewportChange={scroll.setDiffPathNearViewport}
            onSectionRef={scroll.setDiffSectionRef}
          />
        </DiffVirtualizerScrollArea>
      </div>

      <ReviewRevertDialog
        revertTarget={checkpoints.revertTarget}
        revertHunkChoice={checkpoints.revertHunkChoice}
        reverting={checkpoints.reverting}
        onRevertHunkChoiceChange={checkpoints.setRevertHunkChoice}
        onClose={() => checkpoints.setRevertTarget(null)}
        onConfirm={() => void checkpoints.confirmRevert()}
      />

      <ReviewCheckpointDialog
        open={checkpoints.checkpointDialogOpen}
        fileCount={reviewFiles.length}
        checkpointLabel={checkpoints.checkpointLabel}
        creating={checkpoints.creatingCheckpoint}
        onOpenChange={checkpoints.setCheckpointDialogOpen}
        onLabelChange={checkpoints.setCheckpointLabel}
        onConfirm={() => void checkpoints.confirmCreateCheckpoint()}
      />

      <ReviewRestoreDialog
        open={checkpoints.restoreDialogOpen}
        checkpoint={checkpoints.lastCheckpoint}
        restoring={checkpoints.restoringCheckpoint}
        onOpenChange={checkpoints.setRestoreDialogOpen}
        onConfirm={() => void checkpoints.confirmRestoreCheckpoint()}
      />

      <ReviewPublishDialog
        open={actions.publishDialogOpen}
        publishers={actions.publishers}
        selectedPublisherId={actions.selectedPublisherId}
        destinationTarget={actions.publishTarget}
        dryRun={actions.publishDryRun}
        findingCount={actions.activeReview?.output?.findings.length ?? 0}
        publishing={actions.publishingReview}
        onOpenChange={actions.setPublishDialogOpen}
        onPublisherChange={actions.setSelectedPublisherId}
        onDestinationTargetChange={actions.setPublishTarget}
        onDryRunChange={actions.setPublishDryRun}
        onConfirm={() => void actions.confirmPublishReview()}
      />
    </div>
  );
}
