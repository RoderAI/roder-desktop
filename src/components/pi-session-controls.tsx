import { CornerDownRight, GitBranch } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { piSessionRows, type PiSessionPage } from "@/lib/pi-session-tree";
import { roderIpc } from "@/lib/roder-ipc";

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
  const [page, setPage] = useState<PiSessionPage | null>(null);
  const [retryTurn, setRetryTurn] = useState<string | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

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
    const id = ++requestId.current;
    setLoading(true);
    setTreeError(null);
    try {
      const next = (await window.roderDesktop.request("thread/session_entries", { threadId, cursor })) as PiSessionPage;
      if (id !== requestId.current) return;
      setPage((previous) => ({
        ...next,
        entries: cursor && previous ? [...previous.entries, ...next.entries] : next.entries,
      }));
    } catch (error) {
      if (id === requestId.current) setTreeError(error instanceof Error ? error.message : String(error));
    } finally {
      if (id === requestId.current) setLoading(false);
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

  const rows = page ? piSessionRows(page) : [];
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
          } else {
            requestId.current++;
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
              Pi's saved conversation branches. The current path is highlighted when its leaf is loaded.
            </DialogDescription>
          </DialogHeader>
          {treeError && (
            <p role="alert" className="text-sm text-destructive">
              {treeError}
            </p>
          )}
          {page?.entries.length === 0 && <p className="text-sm text-muted-foreground">No entries yet.</p>}
          {rows.length > 0 && (
            <ol className="max-h-80 min-w-0 overflow-auto rounded-lg border border-border">
              {rows.map(({ entry, branchDepth, label, active }) => {
                const leaf = page?.leafId === entry.id;
                return (
                  <li
                    key={entry.id}
                    aria-current={leaf ? "location" : undefined}
                    className={`flex items-center gap-2 border-b border-border py-2 pr-2 last:border-b-0 ${
                      active ? "bg-accent/60" : ""
                    }`}
                    style={{ paddingInlineStart: `${0.5 + Math.min(branchDepth, 8) * 0.75}rem` }}
                  >
                    {entry.parentId && (
                      <CornerDownRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0 flex-1 break-words">
                      {label || entry.role || entry.kind.replaceAll("_", " ")}
                      {active && <span className="sr-only">, current path</span>}
                    </span>
                    {leaf && <span className="shrink-0 text-sm text-muted-foreground">Current leaf</span>}
                    <code
                      className="shrink-0 text-sm text-muted-foreground"
                      title={entry.parentId ? `Parent: ${entry.parentId}` : "Root entry"}
                    >
                      {entry.id}
                    </code>
                  </li>
                );
              })}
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
