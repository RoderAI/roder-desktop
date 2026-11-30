import { LayoutAlignLeftIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Eye,
  EyeOff,
  GitBranch,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Rows2,
  Send,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  isVcsSyncOperationSupported,
  type ActiveAiReview,
  type ReviewCapabilities,
  type ReviewDiffViewMode,
} from "@/components/review-panel/review-types";
import type { ReviewPublisherDescriptor, VcsLineOfWork, VcsStatus, VcsSyncOperation } from "@/lib/roder-ipc";
import type { ReviewBranchAreaFilter } from "@/lib/review-panel-ui";
import type { RouteReviewScope } from "@/lib/route-search";
import { cn } from "@/lib/utils";

export function ReviewToolbar({
  fileTreeId,
  fileTreeVisible,
  fileTreeToggleLabel,
  scope,
  branchAreaFilter,
  effectiveTurnId,
  branchReviewAvailable,
  capabilities,
  vcsStatus,
  vcsLines,
  vcsLoading,
  vcsBusy,
  aiReviewRunning,
  activeReview,
  publishers,
  publishingReview,
  creatingCheckpoint,
  restoringCheckpoint,
  reviewFileCount,
  lastCheckpoint,
  diffsCollapsed,
  diffViewMode,
  showWhitespace,
  onToggleFileTree,
  onSelectScope,
  onSelectBranchArea,
  onOpenVcsLines,
  onSwitchVcsLine,
  onSyncVcs,
  onStartAiReview,
  onOpenPublishReview,
  onOpenCheckpoint,
  onOpenRestore,
  onCollapsedChange,
  onDiffViewModeChange,
  onRefresh,
  onShowWhitespaceChange,
}: {
  fileTreeId: string;
  fileTreeVisible: boolean;
  fileTreeToggleLabel: string;
  scope: RouteReviewScope;
  branchAreaFilter: ReviewBranchAreaFilter;
  effectiveTurnId: string;
  branchReviewAvailable: boolean;
  capabilities: ReviewCapabilities;
  vcsStatus: VcsStatus | null;
  vcsLines: VcsLineOfWork[];
  vcsLoading: boolean;
  vcsBusy: boolean;
  aiReviewRunning: boolean;
  activeReview: ActiveAiReview | null;
  publishers: ReviewPublisherDescriptor[];
  publishingReview: boolean;
  creatingCheckpoint: boolean;
  restoringCheckpoint: boolean;
  reviewFileCount: number;
  lastCheckpoint: { id: string; label: string; paths: string[] } | null;
  diffsCollapsed: boolean;
  diffViewMode: ReviewDiffViewMode;
  showWhitespace: boolean;
  onToggleFileTree: () => void;
  onSelectScope: (scope: RouteReviewScope, turnId?: string) => void;
  onSelectBranchArea: (filter: ReviewBranchAreaFilter) => void;
  onOpenVcsLines: () => void;
  onSwitchVcsLine: (line: VcsLineOfWork) => void;
  onSyncVcs: (operation: VcsSyncOperation) => void;
  onStartAiReview: () => void;
  onOpenPublishReview: () => void;
  onOpenCheckpoint: () => void;
  onOpenRestore: () => void;
  onCollapsedChange: (collapsed: boolean) => void;
  onDiffViewModeChange: (mode: ReviewDiffViewMode) => void;
  onRefresh: () => void;
  onShowWhitespaceChange: (showWhitespace: boolean) => void;
}): React.JSX.Element {
  const showPublishButton = capabilities.canPublishReview && (activeReview !== null || publishers.length > 0);
  const canClickPublish = activeReview !== null && publishers.length > 0 && !publishingReview;
  const publishTooltip = !activeReview
    ? "Run an AI review before publishing"
    : publishers.length === 0
      ? "No review publishers are configured"
      : "Publish AI review findings";

  const activeLine = vcsStatus?.activeLine ?? null;
  const showBranchSwitcher =
    (capabilities.canVcsStatus || capabilities.canVcsLines) && (activeLine !== null || vcsLines.length > 0);

  return (
    <div className="flex h-12 shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-card px-3">
      <Button
        variant="ghost"
        size="icon"
        className="size-8 shrink-0 rounded-md text-muted-foreground hover:bg-muted/40 hover:text-foreground [&_svg]:size-4"
        aria-controls={fileTreeId}
        aria-expanded={fileTreeVisible}
        aria-label={fileTreeToggleLabel}
        title={fileTreeToggleLabel}
        onClick={onToggleFileTree}
      >
        <HugeiconsIcon icon={LayoutAlignLeftIcon} strokeWidth={1.7} />
      </Button>
      <ScopeButton active={scope === "thread"} onClick={() => onSelectScope("thread")}>
        Thread
      </ScopeButton>
      <ScopeButton
        active={scope === "turn"}
        disabled={!effectiveTurnId}
        onClick={() => onSelectScope("turn", effectiveTurnId)}
      >
        Turn
      </ScopeButton>
      <ScopeButton
        active={scope === "branch" && branchAreaFilter === "all"}
        disabled={!branchReviewAvailable}
        onClick={() => onSelectBranchArea("all")}
      >
        Branch
      </ScopeButton>
      <ScopeButton
        active={scope === "branch" && branchAreaFilter === "staged"}
        disabled={!branchReviewAvailable}
        onClick={() => onSelectBranchArea("staged")}
      >
        Staged
      </ScopeButton>
      <ScopeButton
        active={scope === "branch" && branchAreaFilter === "unstaged"}
        disabled={!branchReviewAvailable}
        onClick={() => onSelectBranchArea("unstaged")}
      >
        Unstaged
      </ScopeButton>

      <div className="min-w-2 flex-1" />

      {showBranchSwitcher && (
        <BranchLineSwitcherMenu
          activeLine={activeLine}
          lines={vcsLines}
          canSwitch={capabilities.canVcsLineSwitch}
          loading={vcsLoading}
          busy={vcsBusy}
          onOpen={onOpenVcsLines}
          onSwitchLine={onSwitchVcsLine}
        />
      )}

      {capabilities.canVcsSync && <VcsSyncMenu status={vcsStatus} busy={vcsBusy} onSync={onSyncVcs} />}

      {capabilities.canStartReview && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted/40 hover:text-foreground"
          disabled={aiReviewRunning}
          title="Run an AI code review on uncommitted changes"
          onClick={onStartAiReview}
        >
          {aiReviewRunning ? (
            <RefreshCw className="size-3.5 shrink-0 animate-spin" />
          ) : (
            <Sparkles className="size-3.5 shrink-0" />
          )}
          <span>{aiReviewRunning ? "Reviewing…" : "AI Review"}</span>
        </Button>
      )}

      {showPublishButton && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted/40 hover:text-foreground"
          disabled={!canClickPublish}
          title={publishTooltip}
          onClick={onOpenPublishReview}
        >
          <Send className="size-3.5 shrink-0" />
          <span>{publishingReview ? "Publishing…" : "Publish"}</span>
        </Button>
      )}

      {capabilities.canCreateCheckpoint && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted/40 hover:text-foreground"
          disabled={creatingCheckpoint || reviewFileCount === 0}
          title="Save a VCS checkpoint for the changed files"
          onClick={onOpenCheckpoint}
        >
          <BookmarkPlus className="size-3.5 shrink-0" />
          <span>Checkpoint</span>
        </Button>
      )}

      {lastCheckpoint && capabilities.canRestoreVcs && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted/40 hover:text-foreground"
          disabled={restoringCheckpoint}
          title={`Restore files from checkpoint ${lastCheckpoint.label}`}
          onClick={onOpenRestore}
        >
          <RotateCcw className="size-3.5 shrink-0" />
          <span>Restore</span>
        </Button>
      )}

      <ReviewOptionsMenu
        collapsed={diffsCollapsed}
        diffViewMode={diffViewMode}
        showWhitespace={showWhitespace}
        onCollapsedChange={onCollapsedChange}
        onDiffViewModeChange={onDiffViewModeChange}
        onRefresh={onRefresh}
        onShowWhitespaceChange={onShowWhitespaceChange}
      />
    </div>
  );
}

function BranchLineSwitcherMenu({
  activeLine,
  lines,
  canSwitch,
  loading,
  busy,
  onOpen,
  onSwitchLine,
}: {
  activeLine: VcsLineOfWork | null;
  lines: VcsLineOfWork[];
  canSwitch: boolean;
  loading: boolean;
  busy: boolean;
  onOpen: () => void;
  onSwitchLine: (line: VcsLineOfWork) => void;
}): React.JSX.Element {
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) {
          onOpen();
        }
      }}
    >
      <DropdownMenuTrigger
        disabled={busy}
        className="inline-flex h-7 max-w-44 shrink-0 items-center gap-1 rounded-md px-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-muted/40 data-[popup-open]:text-foreground disabled:opacity-45"
        aria-label="Switch branch or line"
        title={activeLine ? `Current branch: ${activeLine.name}` : "Switch branch or line"}
      >
        <GitBranch className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">{activeLine?.name ?? "Branches"}</span>
        <ChevronDown className="size-3 shrink-0 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="bottom" className="max-h-72 min-w-52 overflow-y-auto">
        <DropdownMenuGroup>
          {loading && lines.length === 0 ? (
            <div className="px-2.5 py-1.5 text-xs text-muted-foreground">Loading branches…</div>
          ) : lines.length === 0 ? (
            <div className="px-2.5 py-1.5 text-xs text-muted-foreground">No branches available</div>
          ) : (
            lines.map((line) => {
              const isCurrent = activeLine?.id === line.id || activeLine?.name === line.name;
              return (
                <DropdownMenuItem
                  key={line.id}
                  disabled={!canSwitch || isCurrent || busy}
                  onSelect={() => onSwitchLine(line)}
                >
                  <GitBranch className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{line.name}</span>
                  {isCurrent && <Check className="size-3.5 shrink-0 text-primary" />}
                </DropdownMenuItem>
              );
            })
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function VcsSyncMenu({
  status,
  busy,
  onSync,
}: {
  status: VcsStatus | null;
  busy: boolean;
  onSync: (operation: VcsSyncOperation) => void;
}): React.JSX.Element {
  const canFetch = isVcsSyncOperationSupported(status, "fetch");
  const canPull = isVcsSyncOperationSupported(status, "pull");
  const canPush = isVcsSyncOperationSupported(status, "push");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={busy || (!canFetch && !canPull && !canPush)}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-muted/40 data-[popup-open]:text-foreground disabled:opacity-45"
        aria-label="Sync repository"
        title="Sync repository (fetch, pull, push)"
      >
        <RefreshCw className={cn("size-3.5 shrink-0", busy && "animate-spin")} />
        <span>Sync</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="bottom" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuItem disabled={!canFetch || busy} onSelect={() => onSync("fetch")}>
            <RefreshCw className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">Fetch</span>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canPull || busy} onSelect={() => onSync("pull")}>
            <ArrowDownToLine className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">Pull</span>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canPush || busy} onSelect={() => onSync("push")}>
            <ArrowUpFromLine className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">Push</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ReviewOptionsMenu({
  collapsed,
  diffViewMode,
  showWhitespace,
  onCollapsedChange,
  onDiffViewModeChange,
  onRefresh,
  onShowWhitespaceChange,
}: {
  collapsed: boolean;
  diffViewMode: ReviewDiffViewMode;
  showWhitespace: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onDiffViewModeChange: (mode: ReviewDiffViewMode) => void;
  onRefresh: () => void;
  onShowWhitespaceChange: (showWhitespace: boolean) => void;
}): React.JSX.Element {
  const nextDiffViewMode = diffViewMode === "split" ? "unified" : "split";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-muted/40 data-[popup-open]:text-foreground"
        aria-label="Review options"
        title="Review options"
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="bottom" className="min-w-60">
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onRefresh}>
            <RefreshCw className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">Refresh</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onDiffViewModeChange(nextDiffViewMode)}>
            {diffViewMode === "split" ? (
              <Rows2 className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <Columns2 className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1">
              {diffViewMode === "split" ? "Use above/below view" : "Use split view"}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onCollapsedChange(!collapsed)}>
            <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground", !collapsed && "rotate-90")} />
            <span className="min-w-0 flex-1">{collapsed ? "Expand all diffs" : "Collapse all diffs"}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onShowWhitespaceChange(!showWhitespace)}>
            {showWhitespace ? (
              <EyeOff className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <Eye className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1">{showWhitespace ? "Hide whitespace" : "Show whitespace"}</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ScopeButton({
  active,
  disabled,
  children,
  onClick,
}: {
  active: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        "h-7 shrink-0 rounded-full px-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
        active && "bg-accent/60 text-foreground hover:bg-accent/60",
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
