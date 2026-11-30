import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { ReviewPublisherDescriptor } from "@/lib/roder-ipc";
import { cn } from "@/lib/utils";
import type { HunkRecord } from "@/types/roder";

export function PanelError({ message, inline = false }: { message: string; inline?: boolean }): React.JSX.Element {
  return (
    <div className={cn(!inline && "border-b border-border px-3 py-2")}>
      <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-base text-destructive">
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
        <span className="min-w-0 flex-1">{message}</span>
      </div>
    </div>
  );
}

export function CenteredText({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex h-full items-center justify-center p-4 text-center text-base text-muted-foreground">
      {children}
    </div>
  );
}

export function InlineText({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="p-4 text-base text-muted-foreground">{children}</div>;
}

export function ReviewRevertDialog({
  revertTarget,
  revertHunkChoice,
  reverting,
  onRevertHunkChoiceChange,
  onClose,
  onConfirm,
}: {
  revertTarget: { path: string; hunks: HunkRecord[] } | null;
  revertHunkChoice: string;
  reverting: boolean;
  onRevertHunkChoiceChange: (choice: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}): React.JSX.Element {
  return (
    <Dialog
      open={revertTarget !== null}
      onOpenChange={(open) => {
        if (!reverting && !open) {
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Revert changes?</DialogTitle>
          <DialogDescription>
            {revertTarget
              ? `Revert changes in ${revertTarget.path}. This modifies your working tree.`
              : "Revert selected changes."}
          </DialogDescription>
        </DialogHeader>
        {revertTarget && revertTarget.hunks.length > 1 && (
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground" htmlFor="review-revert-hunk-select">
              Scope
            </label>
            <select
              id="review-revert-hunk-select"
              value={revertHunkChoice}
              disabled={reverting}
              onChange={(event) => onRevertHunkChoiceChange(event.currentTarget.value)}
              className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">All recorded hunks in this file ({revertTarget.hunks.length})</option>
              {revertTarget.hunks.map((hunk, index) => (
                <option key={hunk.id} value={hunk.id}>
                  Hunk {index + 1} · lines {hunk.newStart}–{hunk.newStart + Math.max(0, hunk.newLines - 1)}
                </option>
              ))}
            </select>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={reverting} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="warning" disabled={reverting} onClick={onConfirm}>
            {reverting ? "Reverting..." : "Revert"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewCheckpointDialog({
  open,
  fileCount,
  checkpointLabel,
  creating,
  onOpenChange,
  onLabelChange,
  onConfirm,
}: {
  open: boolean;
  fileCount: number;
  checkpointLabel: string;
  creating: boolean;
  onOpenChange: (open: boolean) => void;
  onLabelChange: (label: string) => void;
  onConfirm: () => void;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!creating) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create checkpoint</DialogTitle>
          <DialogDescription>
            Save a VCS snapshot of the {fileCount} changed {fileCount === 1 ? "file" : "files"} so you can restore them
            later.
          </DialogDescription>
        </DialogHeader>
        <input
          type="text"
          value={checkpointLabel}
          disabled={creating}
          aria-label="Checkpoint label"
          placeholder="Checkpoint label (optional)"
          onChange={(event) => onLabelChange(event.currentTarget.value)}
          className="h-9 w-full rounded-lg border border-input bg-background px-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
        <DialogFooter>
          <Button variant="outline" disabled={creating} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={creating} onClick={onConfirm}>
            {creating ? "Saving..." : "Save checkpoint"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewRestoreDialog({
  open,
  checkpoint,
  restoring,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  checkpoint: { id: string; label: string; paths: string[] } | null;
  restoring: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!restoring) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Restore checkpoint?</DialogTitle>
          <DialogDescription>
            {checkpoint
              ? `Restore working tree changes for ${checkpoint.paths.length} ${checkpoint.paths.length === 1 ? "file" : "files"} from "${checkpoint.label}"?`
              : "Restore working tree files from the last checkpoint?"}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={restoring} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="warning" disabled={restoring} onClick={onConfirm}>
            {restoring ? "Restoring..." : "Restore checkpoint"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewPublishDialog({
  open,
  publishers,
  selectedPublisherId,
  destinationTarget,
  dryRun,
  findingCount,
  publishing,
  onOpenChange,
  onPublisherChange,
  onDestinationTargetChange,
  onDryRunChange,
  onConfirm,
}: {
  open: boolean;
  publishers: ReviewPublisherDescriptor[];
  selectedPublisherId: string;
  destinationTarget: string;
  dryRun: boolean;
  findingCount: number;
  publishing: boolean;
  onOpenChange: (open: boolean) => void;
  onPublisherChange: (publisherId: string) => void;
  onDestinationTargetChange: (target: string) => void;
  onDryRunChange: (dryRun: boolean) => void;
  onConfirm: () => void;
}): React.JSX.Element {
  const activePublisher = publishers.find((publisher) => publisher.id === selectedPublisherId) ?? publishers[0] ?? null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!publishing) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Publish AI review</DialogTitle>
          <DialogDescription>
            Submit {findingCount} review {findingCount === 1 ? "finding" : "findings"} via{" "}
            {activePublisher?.displayName ?? "a configured publisher"}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {publishers.length > 1 && (
            <div className="space-y-1">
              <label htmlFor="review-publisher-select" className="block text-sm font-medium text-foreground">
                Publisher
              </label>
              <select
                id="review-publisher-select"
                value={activePublisher?.id ?? ""}
                disabled={publishing}
                onChange={(event) => onPublisherChange(event.currentTarget.value)}
                className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {publishers.map((publisher) => (
                  <option key={publisher.id} value={publisher.id}>
                    {publisher.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="review-destination-target" className="block text-sm font-medium text-foreground">
              Destination {activePublisher?.capabilities.autodetectDestination ? "(optional)" : ""}
            </label>
            <input
              id="review-destination-target"
              type="text"
              value={destinationTarget}
              disabled={publishing}
              placeholder={
                activePublisher?.capabilities.autodetectDestination
                  ? "Auto-detect from workspace (e.g. owner/repo#123)"
                  : "owner/repo#123"
              }
              onChange={(event) => onDestinationTargetChange(event.currentTarget.value)}
              className="h-9 w-full rounded-lg border border-input bg-background px-3 font-mono text-sm text-foreground outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          {activePublisher?.capabilities.dryRun && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <div>
                <div className="text-sm font-medium text-foreground">Dry run</div>
                <div className="text-xs text-muted-foreground">Preview the payload without sending remotely</div>
              </div>
              <Switch
                aria-label="Dry run publish"
                checked={dryRun}
                disabled={publishing}
                onCheckedChange={onDryRunChange}
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" disabled={publishing} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="accent" disabled={publishing || !activePublisher} onClick={onConfirm}>
            {publishing ? "Publishing..." : dryRun ? "Preview publish" : "Publish review"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
