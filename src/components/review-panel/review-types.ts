import type { PatchDiff } from "@pierre/diffs/react";
import type { ComponentProps, CSSProperties } from "react";
import type {
  ReviewOutput,
  ReviewPublishResult,
  ReviewStartResult,
  VcsOperation,
  VcsStatus,
  VcsSyncOperation,
} from "@/lib/roder-ipc";
import type { RouteReviewScope } from "@/lib/route-search";
import type { HunkRecord, WorkspaceChangeObservation } from "@/types/roder";

export type ReviewPanelProps = {
  threadId: string;
  workspaceId: string;
  rootId: string;
  threadHunks: HunkRecord[];
  threadObservedChanges: WorkspaceChangeObservation[];
  threadLatestTurnId: string;
  scope: RouteReviewScope;
  turnId: string;
  selectedPath: string;
  width: number;
  appServerMethods: string[];
  onScopeChange: (scope: RouteReviewScope, turnId?: string) => void;
  onSelectedPathChange: (path: string) => void;
};

export type ReviewPanelStyle = CSSProperties & {
  "--review-file-tree-width": string;
};

export type ReviewDiffViewMode = "split" | "unified";
export type ReviewDiffOptions = NonNullable<ComponentProps<typeof PatchDiff>["options"]>;

export type ActiveAiReview = {
  reviewId: string;
  reviewThreadId: string;
  turnId: string;
  output: ReviewOutput | null;
  published: ReviewPublishResult | null;
};

export type ReviewCapabilities = {
  canRollbackHunk: boolean;
  canCreateCheckpoint: boolean;
  canRestoreVcs: boolean;
  canStartReview: boolean;
  canListPublishers: boolean;
  canPublishReview: boolean;
  canVcsStatus: boolean;
  canVcsLines: boolean;
  canVcsLineSwitch: boolean;
  canVcsSync: boolean;
};

function hasMethod(appServerMethods: readonly string[], method: string): boolean {
  return appServerMethods.length === 0 || appServerMethods.includes(method);
}

export function resolveReviewCapabilities(input: {
  threadId: string;
  workspaceId: string;
  rootId: string;
  appServerMethods: readonly string[];
}): ReviewCapabilities {
  const hasThread = Boolean(input.threadId);
  const hasWorkspace = Boolean(input.workspaceId && input.rootId);
  return {
    canRollbackHunk: hasThread && hasMethod(input.appServerMethods, "hunk/rollback"),
    canCreateCheckpoint: hasWorkspace && hasMethod(input.appServerMethods, "vcs/snapshot/create"),
    canRestoreVcs: hasWorkspace && hasMethod(input.appServerMethods, "vcs/restore"),
    canStartReview: hasThread && hasMethod(input.appServerMethods, "review/start"),
    canListPublishers: hasMethod(input.appServerMethods, "review/publishers/list"),
    canPublishReview: hasMethod(input.appServerMethods, "review/publish"),
    canVcsStatus: hasWorkspace && hasMethod(input.appServerMethods, "vcs/status"),
    canVcsLines: hasWorkspace && hasMethod(input.appServerMethods, "vcs/lines/list"),
    canVcsLineSwitch: hasWorkspace && hasMethod(input.appServerMethods, "vcs/lines/switch"),
    canVcsSync: hasWorkspace && hasMethod(input.appServerMethods, "vcs/sync"),
  };
}

export function isVcsSyncOperationSupported(status: VcsStatus | null, operation: VcsSyncOperation): boolean {
  const ops = status?.capabilities?.operations;
  if (!ops || ops.length === 0) {
    return true;
  }
  const required: VcsOperation =
    operation === "fetch" ? "sync_fetch" : operation === "pull" ? "sync_pull" : "sync_push";
  const cap = ops.find((entry) => entry.operation === required);
  if (!cap) {
    return true;
  }
  return cap.state !== "unsupported";
}

export function stripReviewPriorityPrefix(title: string): string {
  const trimmed = title.trim();
  const match = /^\[[pP][0-3]\]\s*/u.exec(trimmed);
  return match ? trimmed.slice(match[0].length) : trimmed;
}

export function relativePathForFinding(absoluteFilePath: string, repositoryRoot?: string): string {
  const normalizedPath = absoluteFilePath.replaceAll("\\", "/");
  if (!repositoryRoot) {
    return normalizedPath;
  }
  const normalizedRoot = repositoryRoot.replaceAll("\\", "/").replace(/\/+$/u, "");
  if (normalizedPath.startsWith(`${normalizedRoot}/`)) {
    return normalizedPath.slice(normalizedRoot.length + 1);
  }
  return normalizedPath;
}

export function activeReviewFromStartResult(result: ReviewStartResult): ActiveAiReview {
  return {
    reviewId: result.reviewId,
    reviewThreadId: result.reviewThreadId,
    turnId: result.turnId,
    output: result.output ?? null,
    published: result.published ?? null,
  };
}
