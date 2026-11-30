import { AlertCircle } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { RoderDesignNode } from "@/types/roder";
import {
  arrowKeyNudge,
  clampZoom,
  insertKindForShortcut,
  isTextEditingTarget,
  normalizedRect,
  stagePoint,
  viewportPoint,
} from "./design-canvas-helpers";
import {
  CreationPreview,
  createCursorPointStore,
  DesignAgentActivityOverlay,
  DesignCanvasMessage,
  DesignCoordinateReadout,
  DesignMiniMap,
  DesignRulers,
  type CursorPointStore,
} from "./design-canvas-overlays";
import type {
  CreationInteraction,
  DesignAgentActivity,
  DesignCanvasState,
  DesignViewport,
  InsertKind,
  NodeDraft,
} from "./design-canvas-types";
import { GRID_SIZE } from "./design-canvas-utils";
import { DesignNodePreview } from "./design-node-preview";
import { DesignToolbar } from "./design-toolbar";

type PanGesture = {
  clientX: number;
  clientY: number;
  origin: DesignViewport;
  latest: DesignViewport;
};

function applyStageTransform(stage: HTMLDivElement | null, viewport: DesignViewport): void {
  if (stage) {
    stage.style.transform = `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`;
  }
}

export function DesignCanvasBody({
  agentActivities,
  canExport,
  drawKind,
  selectedNode,
  showGrid,
  showRulers,
  snapToGrid,
  undoLabel,
  onAttachRootFrames,
  onAttachSelected,
  onCopySelected,
  onCreateNode,
  onDeleteSelected,
  onDuplicateSelected,
  onDrawKindChange,
  onExportSelected,
  onFitViewport,
  onFitSelected,
  onImportFile,
  onInsert,
  onPasteClipboard,
  onUndo,
  onShowGridChange,
  onShowRulersChange,
  onSnapToGridChange,
  onZoomBy,
  onViewportChange,
  onSelectNode,
  onRunPromptNode,
  onUpdateNodeLocal,
  onUpdateNode,
  state,
  viewport,
}: {
  state: DesignCanvasState;
  viewport: DesignViewport;
  agentActivities: DesignAgentActivity[];
  canExport: boolean;
  drawKind: InsertKind | null;
  selectedNode: RoderDesignNode | null;
  showGrid: boolean;
  showRulers: boolean;
  snapToGrid: boolean;
  undoLabel: string | null;
  onAttachRootFrames: () => Promise<void>;
  onAttachSelected: () => Promise<void>;
  onCopySelected: () => Promise<void>;
  onCreateNode: (kind: InsertKind, rect: NodeDraft) => Promise<void>;
  onDeleteSelected: () => Promise<void>;
  onDuplicateSelected: () => Promise<void>;
  onDrawKindChange: (kind: InsertKind | null) => void;
  onExportSelected: () => Promise<void>;
  onFitViewport: () => void;
  onFitSelected: () => void;
  onImportFile: () => void;
  onInsert: (kind: InsertKind) => Promise<void>;
  onPasteClipboard: () => Promise<void>;
  onUndo: () => Promise<void>;
  onShowGridChange: (showGrid: boolean) => void;
  onShowRulersChange: (showRulers: boolean) => void;
  onSnapToGridChange: (snapToGrid: boolean) => void;
  onZoomBy: (delta: number) => void;
  onViewportChange: (viewport: DesignViewport | ((current: DesignViewport) => DesignViewport)) => void;
  onSelectNode: (id: string | null) => void;
  onRunPromptNode: (node: RoderDesignNode) => Promise<void>;
  onUpdateNodeLocal: (nodeId: string, patch: Partial<RoderDesignNode>) => void;
  onUpdateNode: (nodeId: string, patch: Partial<RoderDesignNode>) => Promise<void>;
}): React.JSX.Element {
  const [creation, setCreation] = useState<CreationInteraction | null>(null);
  // Transient pointer state lives in refs so pointer moves never re-render the tree.
  const [cursorPointStore] = useState<CursorPointStore>(createCursorPointStore);
  const panRef = useRef<PanGesture | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const designDocument = state.status === "ready" ? state.result.document : null;
  const rootNodes = designDocument
    ? designDocument.rootIds
        .map((id) => designDocument.nodes[id])
        .filter((node): node is RoderDesignNode => Boolean(node))
    : [];

  const commitPan = (): void => {
    const pan = panRef.current;
    panRef.current = null;
    if (pan && (pan.latest.x !== pan.origin.x || pan.latest.y !== pan.origin.y)) {
      onViewportChange(pan.latest);
    }
  };

  if (state.status === "unavailable") {
    return (
      <DesignCanvasMessage
        icon={<AlertCircle className="size-5" />}
        title="Design tools unavailable"
        description="Restart Roder after the bundled app-server is rebuilt so design methods are available."
      />
    );
  }
  if (state.status === "loading") {
    return (
      <DesignCanvasMessage
        title="Loading design"
        description="Opening or creating the project-specific ~/.roder/design/*.roderdesign file."
      />
    );
  }
  if (state.status === "error") {
    return (
      <DesignCanvasMessage
        icon={<AlertCircle className="size-5" />}
        title="Could not load design"
        description={state.message}
      />
    );
  }

  return (
    <div
      className="min-h-0 flex-1 overflow-hidden bg-muted/30"
      onWheel={(event) => {
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          onViewportChange((current) => ({ ...current, zoom: clampZoom(current.zoom - event.deltaY * 0.001) }));
        }
      }}
    >
      <div
        className={cn(
          "relative size-full overflow-hidden bg-muted/40",
          drawKind ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing",
        )}
        role="button"
        tabIndex={0}
        aria-label="Clear design selection"
        onClick={(event) => {
          if (event.currentTarget === event.target) {
            onSelectNode(null);
          }
        }}
        onKeyDown={(event) => {
          if (isTextEditingTarget(event.target)) {
            return;
          }
          if ((event.key === "Enter" || event.key === " ") && event.currentTarget === event.target) {
            event.preventDefault();
            onSelectNode(null);
            return;
          }
          if (event.key === "Escape") {
            onDrawKindChange(null);
            onSelectNode(null);
            return;
          }
          const shortcut = event.key.toLowerCase();
          if (!event.metaKey && !event.ctrlKey && !event.altKey) {
            const shortcutKind = insertKindForShortcut(shortcut);
            if (shortcutKind !== undefined) {
              event.preventDefault();
              onDrawKindChange(shortcutKind === drawKind ? null : shortcutKind);
              return;
            }
            if (shortcut === "v") {
              event.preventDefault();
              onDrawKindChange(null);
              return;
            }
            if (shortcut === "g") {
              event.preventDefault();
              onShowGridChange(!showGrid);
              return;
            }
            if (shortcut === "u") {
              event.preventDefault();
              onShowRulersChange(!showRulers);
              return;
            }
            if (shortcut === "s") {
              event.preventDefault();
              onSnapToGridChange(!snapToGrid);
              return;
            }
          }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
            event.preventDefault();
            void onUndo();
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v") {
            event.preventDefault();
            void onPasteClipboard();
            return;
          }
          if (event.shiftKey && event.key === "!") {
            event.preventDefault();
            onFitViewport();
            return;
          }
          if (event.shiftKey && event.key === "@") {
            event.preventDefault();
            onFitSelected();
            return;
          }
          if (!state.selectedId) {
            return;
          }
          const selected = state.result.document.nodes[state.selectedId];
          if (!selected) {
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "d") {
            event.preventDefault();
            void onDuplicateSelected();
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "c") {
            event.preventDefault();
            void onCopySelected();
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "e") {
            event.preventDefault();
            void onExportSelected();
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "i") {
            event.preventDefault();
            onImportFile();
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "a") {
            event.preventDefault();
            if (event.altKey) {
              void onAttachRootFrames();
            } else {
              void onAttachSelected();
            }
            return;
          }
          if (event.key === "Delete" || event.key === "Backspace") {
            event.preventDefault();
            void onDeleteSelected();
            return;
          }
          if (selected.locked === true) {
            return;
          }
          const delta = event.shiftKey ? GRID_SIZE : snapToGrid ? GRID_SIZE : 1;
          const nudge = arrowKeyNudge(event.key, delta);
          if (nudge) {
            event.preventDefault();
            void onUpdateNode(selected.id, {
              x: Number(selected.x ?? 0) + nudge.x,
              y: Number(selected.y ?? 0) + nudge.y,
            });
          }
        }}
        onPointerDown={(event) => {
          if (drawKind) {
            return;
          }
          if (event.currentTarget !== event.target) {
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          panRef.current = { clientX: event.clientX, clientY: event.clientY, origin: viewport, latest: viewport };
        }}
        onPointerMove={(event) => {
          const pan = panRef.current;
          cursorPointStore.set(viewportPoint(event, pan?.latest ?? viewport));
          if (drawKind || !pan) {
            return;
          }
          // Pan by mutating the stage transform directly; viewport state is
          // committed once on pointer-up so the tree doesn't re-render per move.
          const next = {
            ...pan.origin,
            x: pan.origin.x + event.clientX - pan.clientX,
            y: pan.origin.y + event.clientY - pan.clientY,
          };
          pan.latest = next;
          applyStageTransform(stageRef.current, next);
        }}
        onPointerLeave={() => cursorPointStore.set(null)}
        onPointerUp={commitPan}
        onPointerCancel={() => {
          cursorPointStore.set(null);
          const pan = panRef.current;
          panRef.current = null;
          if (pan) {
            applyStageTransform(stageRef.current, viewport);
          }
        }}
      >
        <DesignToolbar
          canExport={canExport}
          drawKind={drawKind}
          selectedNode={selectedNode}
          showGrid={showGrid}
          showRulers={showRulers}
          snapToGrid={snapToGrid}
          undoLabel={undoLabel}
          onAttachRootFrames={onAttachRootFrames}
          onAttachSelected={onAttachSelected}
          onCopySelected={onCopySelected}
          onDeleteSelected={onDeleteSelected}
          onDuplicateSelected={onDuplicateSelected}
          onDrawKindChange={onDrawKindChange}
          onExportSelected={onExportSelected}
          onFitViewport={onFitViewport}
          onFitSelected={onFitSelected}
          onImportFile={onImportFile}
          onInsert={onInsert}
          onPasteClipboard={onPasteClipboard}
          onUndo={onUndo}
          onShowGridChange={onShowGridChange}
          onShowRulersChange={onShowRulersChange}
          onSnapToGridChange={onSnapToGridChange}
          onZoomBy={onZoomBy}
          viewport={viewport}
        />
        <div
          ref={stageRef}
          className="absolute min-h-[720px] min-w-[960px] bg-white"
          style={{
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
            transformOrigin: "0 0",
            width: 1280,
            height: 900,
            backgroundImage: showGrid
              ? "linear-gradient(to right, rgb(228 228 231 / 0.7) 1px, transparent 1px), linear-gradient(to bottom, rgb(228 228 231 / 0.7) 1px, transparent 1px)"
              : undefined,
            backgroundSize: showGrid ? "24px 24px" : undefined,
          }}
          onPointerDown={(event) => {
            cursorPointStore.set(stagePoint(event, viewport.zoom, false));
            if (!drawKind || event.currentTarget !== event.target) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
            const point = stagePoint(event, viewport.zoom, snapToGrid);
            setCreation({
              kind: drawKind,
              pointerId: event.pointerId,
              startX: point.x,
              startY: point.y,
              rect: { x: point.x, y: point.y, width: 1, height: 1 },
            });
          }}
          onPointerMove={(event) => {
            cursorPointStore.set(stagePoint(event, viewport.zoom, false));
            if (!creation || creation.pointerId !== event.pointerId) {
              return;
            }
            const point = stagePoint(event, viewport.zoom, snapToGrid);
            setCreation({
              ...creation,
              rect: normalizedRect(creation.startX, creation.startY, point.x, point.y),
            });
          }}
          onPointerUp={(event) => {
            if (!creation || creation.pointerId !== event.pointerId) {
              return;
            }
            event.stopPropagation();
            const rect = creation.rect;
            setCreation(null);
            if (rect.width >= 8 && rect.height >= 8) {
              void onCreateNode(creation.kind, rect);
            }
          }}
          onPointerCancel={() => setCreation(null)}
        >
          {creation && <CreationPreview kind={creation.kind} rect={creation.rect} />}
          {rootNodes.map((node) => (
            <DesignNodePreview
              document={state.result.document}
              key={node.id}
              node={node}
              onDeleteSelected={onDeleteSelected}
              onDuplicateSelected={onDuplicateSelected}
              onFitSelected={onFitSelected}
              onUpdateNodeLocal={onUpdateNodeLocal}
              onUpdateNode={onUpdateNode}
              onRunPromptNode={onRunPromptNode}
              selected={state.selectedId === node.id}
              selectedId={state.selectedId}
              snapToGrid={snapToGrid}
              zoom={viewport.zoom}
              onSelectNode={onSelectNode}
            />
          ))}
          <DesignAgentActivityOverlay activities={agentActivities} nodes={state.result.document.nodes} />
        </div>
        {showRulers && <DesignRulers viewport={viewport} />}
        {showRulers && (
          <DesignCoordinateReadout
            cursorPointStore={cursorPointStore}
            selectedNode={selectedNode}
            snapToGrid={snapToGrid}
          />
        )}
        <DesignMiniMap
          document={state.result.document}
          selectedId={state.selectedId}
          viewport={viewport}
          onFitSelected={onFitSelected}
          onFitViewport={onFitViewport}
          onSelectNode={onSelectNode}
          onViewportChange={onViewportChange}
        />
      </div>
    </div>
  );
}
