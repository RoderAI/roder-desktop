import { GitBranch } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { roderIpc } from "@/lib/roder-ipc";

type Entry = {
  id: string;
  parentId: string | null;
  kind: string;
  role?: string;
  labelUpdate?: { targetId: string; label: string | null };
};

type Page = { entries: Entry[]; leafId: string | null; nextCursor: string | null };

export function PiSessionControls({
  threadId,
  turnId,
  busy,
}: {
  threadId: string;
  turnId: string | null;
  busy: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  const [retryTurn, setRetryTurn] = useState<string | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(
    () =>
      roderIpc.onNotification(({ method, params }) => {
        if (params === null || typeof params !== "object") return;
        if (
          method === "thread/retryRecorded" &&
          "context" in params &&
          "decision" in params &&
          params.decision === "retry"
        ) {
          const context = params.context;
          if (
            context &&
            typeof context === "object" &&
            "threadId" in context &&
            context.threadId === threadId &&
            "provider" in context &&
            context.provider === "pi" &&
            "turnId" in context &&
            typeof context.turnId === "string"
          ) {
            setRetryTurn(context.turnId);
            setRetryError(null);
          }
        }
        if (method === "turn/completed" && "threadId" in params && params.threadId === threadId) {
          setRetryTurn(null);
          setRetryError(null);
        }
      }),
    [threadId],
  );

  async function load(cursor?: string): Promise<void> {
    setLoading(true);
    setTreeError(null);
    try {
      const next = (await window.roderDesktop.request("thread/session_entries", { threadId, cursor })) as Page;
      setPage((previous) => ({
        ...next,
        entries: cursor && previous ? [...previous.entries, ...next.entries] : next.entries,
      }));
    } catch (error) {
      setTreeError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }

  async function cancelRetry(): Promise<void> {
    if (!retryTurn || retryTurn !== turnId) return;
    try {
      await window.roderDesktop.request("turn/abort_retry", { threadId, expectedTurnId: retryTurn });
      setRetryTurn(null);
      setRetryError(null);
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : String(error));
    }
  }

  const labels = new Map(
    page?.entries.flatMap((entry) =>
      entry.labelUpdate ? [[entry.labelUpdate.targetId, entry.labelUpdate.label] as const] : [],
    ),
  );
  return (
    <>
      {busy && retryTurn && turnId === retryTurn && (
        <Button size="sm" variant="outline" title={retryError ?? undefined} onClick={() => void cancelRetry()}>
          Cancel retry
        </Button>
      )}
      <Dialog
        open={open}
        onOpenChange={(visible) => {
          setOpen(visible);
          if (visible) {
            setPage(null);
            void load();
          }
        }}
      >
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 rounded-full"
            disabled={busy}
            aria-label="Pi session tree"
          >
            <GitBranch className="size-3.5" />
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pi session tree</DialogTitle>
            <DialogDescription>
              Native entries in saved order, including branches outside the current transcript.
            </DialogDescription>
          </DialogHeader>
          {treeError && (
            <p role="alert" className="text-sm text-destructive">
              {treeError}
            </p>
          )}
          {page?.entries.length === 0 && <p className="text-sm text-muted-foreground">No entries yet.</p>}
          {page && (
            <ol className="divide-y divide-border">
              {page.entries.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0 break-words">
                    {labels.get(entry.id) || entry.role || entry.kind.replaceAll("_", " ")}
                    {page.leafId === entry.id && (
                      <span className="ml-2 text-sm text-muted-foreground">Current leaf</span>
                    )}
                  </span>
                  <code className="shrink-0 text-sm text-muted-foreground">
                    {entry.id}
                    {entry.parentId ? ` (from ${entry.parentId})` : ""}
                  </code>
                </li>
              ))}
            </ol>
          )}
          {loading && (
            <p role="status" className="text-sm text-muted-foreground">
              Loading entries...
            </p>
          )}
          {page?.nextCursor && (
            <Button
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => void load(page.nextCursor ?? undefined)}
            >
              Load more
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
