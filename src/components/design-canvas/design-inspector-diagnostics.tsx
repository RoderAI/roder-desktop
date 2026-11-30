import { Button } from "@/components/ui/button";
import { OWNER_HUES, STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import type { RoderDesignNode } from "@/types/roder";
import type { DesignLayoutDiagnostics, DesignUndoSnapshot } from "./design-canvas-types";
import { breadcrumbNodeLabel, nodeAncestry } from "./design-canvas-helpers";

export function DesignDiagnosticsPanel({
  diagnostics,
  onSelectNode,
  onRefresh,
  selectedId,
}: {
  diagnostics: DesignLayoutDiagnostics;
  selectedId: string | null;
  onSelectNode: (id: string) => void;
  onRefresh: () => Promise<void>;
}): React.JSX.Element {
  if (diagnostics.status === "unsupported") {
    return (
      <section className="rounded-lg border border-dashed border-border bg-muted/20 p-3 text-sm text-muted-foreground">
        Layout diagnostics are unavailable until the bundled app-server exposes design/snapshot_layout.
      </section>
    );
  }

  if (diagnostics.status === "error") {
    return (
      <section className="rounded-lg border border-border bg-muted/20 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold text-foreground">Layout diagnostics</div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-6 px-2 text-xs"
            onClick={() => void onRefresh()}
          >
            Retry
          </Button>
        </div>
        <div className={cn("mt-2 rounded-md px-2 py-1.5 text-xs break-words", STATUS_TONES.danger.pill)}>
          {diagnostics.error || "Could not run layout diagnostics."}
        </div>
      </section>
    );
  }

  const problemNodes = diagnostics.nodes.filter((node) => node.problems.length > 0);

  return (
    <section className="rounded-lg border border-border bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-foreground">Layout diagnostics</div>
          <div className="text-sm text-muted-foreground">
            {diagnostics.problemCount === 0
              ? `${diagnostics.nodes.length} node${diagnostics.nodes.length === 1 ? "" : "s"} checked`
              : `${diagnostics.problemCount} issue${diagnostics.problemCount === 1 ? "" : "s"} across ${problemNodes.length} node${problemNodes.length === 1 ? "" : "s"}`}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground hover:bg-background hover:text-foreground"
            onClick={() => void onRefresh()}
          >
            Refresh
          </button>
          <div
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-semibold",
              diagnostics.problemCount === 0 ? STATUS_TONES.success.pill : STATUS_TONES.warning.pill,
            )}
          >
            {diagnostics.problemCount === 0 ? "OK" : "Review"}
          </div>
        </div>
      </div>
      {problemNodes.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {problemNodes.slice(0, 8).map((node) => (
            <button
              key={node.id}
              type="button"
              className={cn(
                "rounded-md border border-border bg-background px-2 py-1.5 text-left text-sm hover:bg-accent/60",
                selectedId === node.id && "border-ring bg-accent text-accent-foreground",
              )}
              onClick={() => onSelectNode(node.id)}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium">{node.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{node.type}</span>
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                {node.problems.slice(0, 3).map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </button>
          ))}
          {problemNodes.length > 8 && (
            <div className="text-xs text-muted-foreground">+{problemNodes.length - 8} more node(s) with issues</div>
          )}
        </div>
      )}
    </section>
  );
}

export function DesignExportActionsPanel({
  canExport,
  onAttachRootFrames,
  onAttachSelected,
  onFitSelected,
  onFitViewport,
  onReviewSelected,
  rootFrameCount,
  selectedNode,
}: {
  canExport: boolean;
  rootFrameCount: number;
  selectedNode: RoderDesignNode | null;
  onAttachRootFrames: () => Promise<void>;
  onAttachSelected: () => Promise<void>;
  onFitSelected: () => void;
  onFitViewport: () => void;
  onReviewSelected: () => Promise<void>;
}): React.JSX.Element {
  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div className="px-1 text-sm font-semibold text-muted-foreground">Navigate, export & attach</div>
      <div className="px-1 text-xs text-muted-foreground/80">
        Fit the canvas quickly, then send SVG exports into the active composer for review or agent iteration.
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onFitViewport}>
          Fit canvas
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!selectedNode} onClick={onFitSelected}>
          Fit selected
        </Button>
      </div>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={!canExport || !selectedNode}
        onClick={() => void onAttachSelected()}
      >
        Attach selected
      </Button>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={!canExport || !selectedNode}
        onClick={() => void onReviewSelected()}
      >
        Review with SVG context
      </Button>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={!canExport || rootFrameCount === 0}
        onClick={() => void onAttachRootFrames()}
      >
        Attach {rootFrameCount} root frame{rootFrameCount === 1 ? "" : "s"}
      </Button>
    </section>
  );
}

export function DesignSelectionBreadcrumbs({
  nodes,
  onSelectNode,
  selectedNode,
}: {
  nodes: Record<string, RoderDesignNode>;
  selectedNode: RoderDesignNode;
  onSelectNode: (id: string) => void;
}): React.JSX.Element {
  const ancestry = nodeAncestry(nodes, selectedNode);
  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div className="px-1 text-sm font-semibold text-muted-foreground">Selection path</div>
      <div className="flex flex-wrap items-center gap-1 text-sm">
        {ancestry.length === 0 ? (
          <span className="rounded-md bg-background px-2 py-1 text-muted-foreground ring-1 ring-border">
            Canvas root
          </span>
        ) : (
          <>
            <span className="rounded-md bg-background px-2 py-1 text-muted-foreground ring-1 ring-border">Canvas</span>
            {ancestry.map((node, index) => (
              <div key={node.id} className="flex items-center gap-1">
                <span className="text-muted-foreground/60">/</span>
                <button
                  type="button"
                  className={cn(
                    "max-w-36 truncate rounded-md px-2 py-1 text-left ring-1 ring-border hover:bg-accent/60 hover:text-foreground",
                    node.id === selectedNode.id
                      ? "bg-accent text-accent-foreground"
                      : "bg-background text-muted-foreground",
                  )}
                  title={`${node.name} (${node.type})`}
                  onClick={() => onSelectNode(node.id)}
                >
                  {breadcrumbNodeLabel(node, index === ancestry.length - 1)}
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}

export function DesignHistoryPanel({
  onClear,
  onRestore,
  snapshots,
}: {
  snapshots: DesignUndoSnapshot[];
  onClear: () => void;
  onRestore: (index: number) => Promise<void>;
}): React.JSX.Element {
  const recentSnapshots = snapshots
    .map((snapshot, index) => ({ index, snapshot }))
    .slice(-6)
    .reverse();
  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <div>
          <div className="text-sm font-semibold text-muted-foreground">History</div>
          <div className="text-xs text-muted-foreground/80">Restore recent design mutations.</div>
        </div>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"
          disabled={snapshots.length === 0}
          onClick={onClear}
        >
          Clear
        </button>
      </div>
      {recentSnapshots.length === 0 ? (
        <div className="rounded-md border border-dashed border-border px-2 py-2 text-xs text-muted-foreground">
          No undo history yet. Changes made through the canvas will appear here.
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {recentSnapshots.map(({ index, snapshot }, offset) => (
            <button
              key={`${index}:${snapshot.label}`}
              type="button"
              className="rounded-md border border-border bg-background px-2 py-1.5 text-left text-sm hover:bg-accent/60"
              onClick={() => void onRestore(index)}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{snapshot.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {offset === 0 ? "Undo" : `-${offset + 1}`}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1 text-xs font-semibold uppercase tracking-wide">
                {snapshot.summary.inserted > 0 && (
                  <span className={cn("rounded-full px-1.5 py-0.5", STATUS_TONES.success.pill)}>
                    +{snapshot.summary.inserted}
                  </span>
                )}
                {snapshot.summary.updated > 0 && (
                  <span className={cn("rounded-full px-1.5 py-0.5", STATUS_TONES.info.pill)}>
                    ~{snapshot.summary.updated}
                  </span>
                )}
                {snapshot.summary.deleted > 0 && (
                  <span className={cn("rounded-full px-1.5 py-0.5", STATUS_TONES.danger.pill)}>
                    -{snapshot.summary.deleted}
                  </span>
                )}
                {snapshot.summary.variablesChanged && (
                  <span className={cn("rounded-full px-1.5 py-0.5 ring-1 ring-inset", OWNER_HUES.violet.badge)}>
                    tokens
                  </span>
                )}
              </div>
              {snapshot.summary.details.length > 0 && (
                <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                  {snapshot.summary.details.slice(0, 3).join(" · ")}
                </div>
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
