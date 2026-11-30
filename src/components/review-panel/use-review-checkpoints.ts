import { useState } from "react";
import type { ReviewCapabilities } from "@/components/review-panel/review-types";
import type { ReviewFile } from "@/hooks/use-review-changes";
import { formatIpcError } from "@/lib/ipc-error";
import { roderIpc } from "@/lib/roder-ipc";
import type { HunkRecord } from "@/types/roder";

export function useReviewCheckpoints({
  threadId,
  workspaceId,
  rootId,
  capabilities,
  threadHunks,
  reviewFiles,
  onNotice,
  onError,
  onRefreshReview,
}: {
  threadId: string;
  workspaceId: string;
  rootId: string;
  capabilities: ReviewCapabilities;
  threadHunks: HunkRecord[];
  reviewFiles: ReviewFile[];
  onNotice: (message: string | null) => void;
  onError: (message: string | null) => void;
  onRefreshReview: () => void;
}) {
  const [revertTarget, setRevertTarget] = useState<{ path: string; hunks: HunkRecord[] } | null>(null);
  const [revertHunkChoice, setRevertHunkChoice] = useState<string>("all");
  const [reverting, setReverting] = useState(false);
  const [checkpointDialogOpen, setCheckpointDialogOpen] = useState(false);
  const [checkpointLabel, setCheckpointLabel] = useState("");
  const [creatingCheckpoint, setCreatingCheckpoint] = useState(false);
  const [lastCheckpoint, setLastCheckpoint] = useState<{ id: string; label: string; paths: string[] } | null>(null);
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);
  const [restoringCheckpoint, setRestoringCheckpoint] = useState(false);

  const rollbackHunksByPath = new Map<string, HunkRecord[]>();
  if (capabilities.canRollbackHunk) {
    for (const hunk of threadHunks) {
      if (hunk.rollback !== "available") continue;
      const existing = rollbackHunksByPath.get(hunk.path) ?? [];
      existing.push(hunk);
      rollbackHunksByPath.set(hunk.path, existing);
    }
  }

  function openRevertDialog(path: string): void {
    onError(null);
    onNotice(null);
    const hunks = rollbackHunksByPath.get(path) ?? [];
    setRevertHunkChoice(hunks.length === 1 ? hunks[0].id : "all");
    setRevertTarget({ path, hunks });
  }

  async function confirmRevert(): Promise<void> {
    if (!revertTarget || reverting) return;
    setReverting(true);
    onError(null);
    onNotice(null);
    try {
      if (revertTarget.hunks.length > 0 && capabilities.canRollbackHunk) {
        const targets =
          revertHunkChoice === "all"
            ? [...revertTarget.hunks].reverse()
            : revertTarget.hunks.filter((hunk) => hunk.id === revertHunkChoice);
        for (const hunk of targets) {
          const result = await roderIpc.rollbackHunk(threadId, hunk.id, true);
          if (!result.rolledBack) {
            throw new Error(result.error || `Could not revert ${revertTarget.path}.`);
          }
        }
        onNotice(
          targets.length === 1
            ? `Reverted 1 hunk in ${revertTarget.path}.`
            : `Reverted ${targets.length} hunks in ${revertTarget.path}.`,
        );
      } else if (capabilities.canRestoreVcs) {
        await roderIpc.restoreVcsPaths({ workspaceId, id: rootId }, [revertTarget.path]);
        onNotice(`Restored ${revertTarget.path}.`);
      }
      setRevertTarget(null);
      onRefreshReview();
    } catch (error) {
      onError(formatIpcError(error));
    } finally {
      setReverting(false);
    }
  }

  async function confirmCreateCheckpoint(): Promise<void> {
    if (!capabilities.canCreateCheckpoint || creatingCheckpoint) return;
    setCreatingCheckpoint(true);
    onError(null);
    onNotice(null);
    try {
      const label = checkpointLabel.trim() || `Checkpoint (${reviewFiles.length} files)`;
      const paths = reviewFiles.map((file) => file.path);
      const snapshot = await roderIpc.createVcsSnapshot({ workspaceId, id: rootId }, label, paths);
      setLastCheckpoint({ id: snapshot.id, label: snapshot.label || label, paths });
      setCheckpointDialogOpen(false);
      setCheckpointLabel("");
      onNotice(`Saved checkpoint ${snapshot.label || snapshot.id}.`);
    } catch (error) {
      onError(formatIpcError(error));
    } finally {
      setCreatingCheckpoint(false);
    }
  }

  async function confirmRestoreCheckpoint(): Promise<void> {
    if (!lastCheckpoint || !capabilities.canRestoreVcs || restoringCheckpoint) return;
    setRestoringCheckpoint(true);
    onError(null);
    onNotice(null);
    try {
      const paths = lastCheckpoint.paths.length > 0 ? lastCheckpoint.paths : reviewFiles.map((file) => file.path);
      await roderIpc.restoreVcsPaths({ workspaceId, id: rootId }, paths);
      setRestoreDialogOpen(false);
      onNotice(`Restored checkpoint ${lastCheckpoint.label}.`);
      onRefreshReview();
    } catch (error) {
      onError(formatIpcError(error));
    } finally {
      setRestoringCheckpoint(false);
    }
  }

  return {
    rollbackHunksByPath,
    revertTarget,
    revertHunkChoice,
    reverting,
    checkpointDialogOpen,
    checkpointLabel,
    creatingCheckpoint,
    lastCheckpoint,
    restoreDialogOpen,
    restoringCheckpoint,
    setRevertTarget,
    setRevertHunkChoice,
    setCheckpointDialogOpen,
    setCheckpointLabel,
    setRestoreDialogOpen,
    openRevertDialog,
    confirmRevert,
    confirmCreateCheckpoint,
    confirmRestoreCheckpoint,
  };
}
