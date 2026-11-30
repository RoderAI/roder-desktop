import { useSyncExternalStore } from "react";
import { OWNER_HUES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import type { DesignDocumentResult, RoderDesignNode } from "@/types/roder";
import {
  arrowKeyNudge,
  documentBounds,
  miniMapCanvasPoint,
  miniMapModel,
  miniMapNodeRect,
  nodeRect,
  rulerTicks,
} from "./design-canvas-helpers";
import type { DesignAgentActivity, DesignViewport, InsertKind, NodeDraft } from "./design-canvas-types";

export type CursorPoint = { x: number; y: number } | null;

/**
 * Cursor position changes on every pointer move; routing it through React state
 * re-rendered the whole canvas tree per move. Instead the position lives in a
 * tiny external store that only the coordinate readout subscribes to.
 */
export type CursorPointStore = {
  getSnapshot: () => CursorPoint;
  set: (point: CursorPoint) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createCursorPointStore(): CursorPointStore {
  let point: CursorPoint = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => point,
    set: (next) => {
      if (next === point || (next !== null && point !== null && next.x === point.x && next.y === point.y)) {
        return;
      }
      point = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function DesignMiniMap({
  document,
  onFitSelected,
  onFitViewport,
  onSelectNode,
  onViewportChange,
  selectedId,
  viewport,
}: {
  document: DesignDocumentResult["document"];
  viewport: DesignViewport;
  selectedId: string | null;
  onFitSelected: () => void;
  onFitViewport: () => void;
  onSelectNode: (id: string | null) => void;
  onViewportChange: (viewport: DesignViewport | ((current: DesignViewport) => DesignViewport)) => void;
}): React.JSX.Element | null {
  const bounds = documentBounds(document);
  if (!bounds) {
    return null;
  }
  const model = miniMapModel(document, bounds, viewport);
  const roots = document.rootIds
    .map((id) => document.nodes[id])
    .filter((node): node is RoderDesignNode => Boolean(node) && node.visible !== false);

  function panToMiniMapPoint(x: number, y: number): void {
    const canvasPoint = miniMapCanvasPoint(model, x, y);
    onViewportChange((current) => ({
      ...current,
      x: Math.round(360 - canvasPoint.x * current.zoom),
      y: Math.round(260 - canvasPoint.y * current.zoom),
    }));
  }

  return (
    <aside className="pointer-events-auto absolute bottom-4 right-4 z-20 flex w-48 flex-col gap-2 rounded-2xl bg-background/95 p-2 shadow-xl shadow-black/10 ring-1 ring-border/70 backdrop-blur">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Overview</div>
        <div className="text-xs text-muted-foreground">{Math.round(viewport.zoom * 100)}%</div>
      </div>
      <div
        className="relative cursor-crosshair overflow-hidden rounded-lg border border-border bg-muted/40"
        style={{ width: model.width, height: model.height }}
        aria-label="Design overview mini-map"
        role="button"
        tabIndex={0}
        title="Click to pan viewport"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          panToMiniMapPoint(event.clientX - rect.left, event.clientY - rect.top);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            panToMiniMapPoint(model.width / 2, model.height / 2);
            return;
          }
          const nudge = arrowKeyNudge(event.key, event.shiftKey ? 48 : 16);
          if (nudge) {
            event.preventDefault();
            onViewportChange((current) => ({ ...current, x: current.x - nudge.x, y: current.y - nudge.y }));
          }
        }}
      >
        {roots.map((node) => {
          const rect = miniMapNodeRect(document, node, model);
          return (
            <button
              key={node.id}
              type="button"
              className={cn(
                "absolute rounded-xs bg-background/90 transition hover:bg-accent",
                node.id === selectedId ? "shadow-sm ring-1 ring-ring" : "ring-1 ring-border",
              )}
              style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
              title={`Select ${node.name}`}
              aria-label={`Select ${node.name}`}
              onClick={(event) => {
                event.stopPropagation();
                onSelectNode(node.id);
              }}
            />
          );
        })}
        <div
          className="pointer-events-none absolute rounded-sm border-2 border-tone-info/80 bg-tone-info/10"
          style={{
            left: model.viewport.x,
            top: model.viewport.y,
            width: model.viewport.width,
            height: model.viewport.height,
          }}
          aria-hidden
        />
      </div>
      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          className="rounded-md border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-accent/60"
          onClick={onFitViewport}
        >
          Fit all
        </button>
        <button
          type="button"
          className="rounded-md border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!selectedId}
          onClick={onFitSelected}
        >
          Fit sel.
        </button>
      </div>
    </aside>
  );
}

export function DesignRulers({ viewport }: { viewport: DesignViewport }): React.JSX.Element {
  const xTicks = rulerTicks(viewport.x, viewport.zoom, 0, 1600, 96);
  const yTicks = rulerTicks(viewport.y, viewport.zoom, 0, 1000, 96);
  return (
    <>
      <div className="pointer-events-none absolute left-0 right-0 top-0 z-10 h-6 border-b border-border/70 bg-background/80 text-xs text-muted-foreground backdrop-blur">
        {xTicks.map((tick) => (
          <div
            key={`x-${tick.value}`}
            className="absolute top-0 h-full border-l border-border/80"
            style={{ left: tick.position }}
          >
            <span className="ml-1 leading-6">{tick.value}</span>
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute bottom-0 left-0 top-0 z-10 w-7 border-r border-border/70 bg-background/80 text-xs text-muted-foreground backdrop-blur">
        {yTicks.map((tick) => (
          <div
            key={`y-${tick.value}`}
            className="absolute left-0 w-full border-t border-border/80"
            style={{ top: tick.position }}
          >
            <span className="absolute left-1 top-1 origin-left -rotate-90">{tick.value}</span>
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute left-0 top-0 z-20 size-7 border-b border-r border-border/70 bg-background/95" />
    </>
  );
}

export function DesignCoordinateReadout({
  cursorPointStore,
  selectedNode,
  snapToGrid,
}: {
  cursorPointStore: CursorPointStore;
  selectedNode: RoderDesignNode | null;
  snapToGrid: boolean;
}): React.JSX.Element {
  const cursorPoint = useSyncExternalStore(cursorPointStore.subscribe, cursorPointStore.getSnapshot);
  const selectedRect = selectedNode ? nodeRect(selectedNode) : null;
  return (
    <div className="pointer-events-none absolute bottom-4 left-4 z-20 flex flex-col gap-1 rounded-xl bg-background/95 px-3 py-2 text-xs text-muted-foreground shadow-lg shadow-black/10 ring-1 ring-border/70 backdrop-blur">
      <div>
        Cursor {cursorPoint ? `${Math.round(cursorPoint.x)}, ${Math.round(cursorPoint.y)}` : "--, --"}
        {snapToGrid ? " · snap" : ""}
      </div>
      {selectedRect && (
        <div>
          Sel {Math.round(selectedRect.x)}, {Math.round(selectedRect.y)} · {Math.round(selectedRect.width)}x
          {Math.round(selectedRect.height)}
        </div>
      )}
    </div>
  );
}

export function CreationPreview({ kind, rect }: { kind: InsertKind; rect: NodeDraft }): React.JSX.Element {
  if (kind === "line") {
    return (
      <svg
        className="pointer-events-none absolute overflow-visible"
        style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        aria-hidden
      >
        <line
          x1="0"
          y1="0"
          x2={Math.max(1, rect.width)}
          y2={Math.max(1, rect.height)}
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray="6 4"
          className="text-ring"
        />
      </svg>
    );
  }
  return (
    <div
      className={cn(
        "pointer-events-none absolute border-2 border-dashed border-ring bg-ring/10",
        kind === "ellipse" && "rounded-full",
        kind !== "ellipse" && "rounded-lg",
      )}
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
    />
  );
}

export function DesignAgentActivityOverlay({
  activities,
  nodes,
}: {
  activities: DesignAgentActivity[];
  nodes: Record<string, RoderDesignNode>;
}): React.JSX.Element | null {
  const runningActivities = activities.filter((activity) => activity.status === "running").slice(-3);
  if (runningActivities.length === 0) {
    return null;
  }
  return (
    <div className="pointer-events-none absolute right-4 top-4 z-30 flex max-w-64 flex-col gap-2">
      {runningActivities.map((activity) => {
        const node = nodes[activity.nodeId];
        return (
          <div
            key={activity.id}
            className="rounded-2xl bg-card/95 px-3 py-2 text-sm text-foreground shadow-xl shadow-black/10 ring-1 ring-border/70"
          >
            <div className={cn("flex items-center gap-2 font-semibold", OWNER_HUES.violet.text)}>
              <span className={cn("size-2 rounded-full motion-safe:animate-pulse", OWNER_HUES.violet.dot)} />
              Roder working
            </div>
            <div className="mt-1 truncate text-xs text-muted-foreground">{node?.name ?? activity.nodeName}</div>
          </div>
        );
      })}
    </div>
  );
}

export function DesignCanvasMessage({
  description,
  icon,
  title,
}: {
  description: string;
  icon?: React.ReactNode;
  title: string;
}): React.JSX.Element {
  return (
    <div className="grid min-h-0 flex-1 place-items-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-2 text-center">
        {icon}
        <div className="text-base font-semibold">{title}</div>
        <div className="text-base font-normal text-muted-foreground">{description}</div>
      </div>
    </div>
  );
}
