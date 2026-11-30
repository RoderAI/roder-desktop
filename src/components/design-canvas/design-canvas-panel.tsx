import { RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { roderIpc } from "@/lib/roder-ipc";
import { cn } from "@/lib/utils";
import type { DesktopAttachment, RoderDesignNode, RoderNotification } from "@/types/roder";
import { createDesignAgentActions } from "./design-agent-actions";
import { DesignCanvasBody } from "./design-canvas-body";
import {
  clampZoom,
  describePatchOperations,
  designRestoreOperations,
  documentBounds,
  nodeAbsoluteBounds,
  readLayoutDiagnostics,
  summarizePatchOperations,
} from "./design-canvas-helpers";
import type {
  DesignAgentActivity,
  DesignAgentLaunchPlanItem,
  DesignAgentPermissions,
  DesignCanvasState,
  DesignLibraryEntry,
  DesignUndoSnapshot,
  DesignViewport,
  InsertKind,
  NodeDraft,
} from "./design-canvas-types";
import { DesignInspector } from "./design-inspector";
import { createDesignNodeActions } from "./design-node-actions";

type DesignCanvasPanelProps = {
  appServerMethods: string[];
  onAttach: (attachment: DesktopAttachment) => void;
  onSendPrompt: (prompt: string, attachments: DesktopAttachment[]) => Promise<void>;
  workspaceId: string;
  rootId: string;
  workspaceRootPath: string;
};

export function DesignCanvasPanel({
  appServerMethods,
  onAttach,
  onSendPrompt,
  workspaceId,
  rootId,
  workspaceRootPath,
}: DesignCanvasPanelProps): React.JSX.Element {
  const available = appServerMethods.includes("design/read") && appServerMethods.includes("design/patch");
  const canInspectLayout = appServerMethods.includes("design/snapshot_layout");
  const canExport = appServerMethods.includes("design/export_nodes");
  const canSpawnDesignAgents = appServerMethods.includes("design/spawn_agents");
  const [state, setState] = useState<DesignCanvasState>(available ? { status: "loading" } : { status: "unavailable" });
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [viewport, setViewport] = useState<DesignViewport>({ x: 80, y: 80, zoom: 1 });
  const [drawKind, setDrawKind] = useState<InsertKind | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [showRulers, setShowRulers] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [undoStack, setUndoStack] = useState<DesignUndoSnapshot[]>([]);
  const [designLibraries, setDesignLibraries] = useState<DesignLibraryEntry[]>([]);
  const [libraryScanStatus, setLibraryScanStatus] = useState<string | null>(null);
  const [agentActivities, setAgentActivities] = useState<DesignAgentActivity[]>([]);
  const [agentLaunchPlan, setAgentLaunchPlan] = useState<DesignAgentLaunchPlanItem[]>([]);
  const [agentPermissions, setAgentPermissions] = useState<DesignAgentPermissions>({
    preset: "review",
    allowPatch: true,
    allowExport: true,
    requireReview: true,
  });
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const selectedNode =
    state.status === "ready" && state.selectedId ? state.result.document.nodes[state.selectedId] : null;

  function zoomBy(delta: number): void {
    setViewport((current) => ({ ...current, zoom: clampZoom(current.zoom + delta) }));
  }

  function fitViewportToBounds(bounds: NodeDraft | null): void {
    if (!bounds) {
      setViewport({ x: 80, y: 80, zoom: 1 });
      return;
    }
    const margin = 96;
    const zoom = clampZoom(
      Math.min(1.6, Math.max(0.35, 720 / Math.max(bounds.width, 1), 520 / Math.max(bounds.height, 1))),
    );
    setViewport({
      x: Math.round(margin - bounds.x * zoom),
      y: Math.round(margin - bounds.y * zoom),
      zoom,
    });
  }

  function fitViewport(): void {
    if (state.status !== "ready") {
      setViewport({ x: 80, y: 80, zoom: 1 });
      return;
    }
    fitViewportToBounds(documentBounds(state.result.document));
  }

  function fitSelectedNode(): void {
    if (state.status !== "ready" || !state.selectedId) {
      fitViewport();
      return;
    }
    const node = state.result.document.nodes[state.selectedId];
    if (!node) {
      fitViewport();
      return;
    }
    fitViewportToBounds(nodeAbsoluteBounds(state.result.document, node));
  }

  async function loadDesign(options: { preserveSelection?: boolean } = {}): Promise<void> {
    if (!available) {
      setState({ status: "unavailable" });
      return;
    }
    const previousSelectedId = options.preserveSelection && state.status === "ready" ? state.selectedId : null;
    setState((current) => (current.status === "ready" && options.preserveSelection ? current : { status: "loading" }));
    try {
      // Independent IPC reads; fetch them in parallel.
      const [result, layoutDiagnostics] = await Promise.all([
        roderIpc.readDesign(workspaceId, rootId),
        readLayoutDiagnostics(canInspectLayout, workspaceId, rootId),
      ]);
      const metadataSelectedId =
        result.document.metadata.selectedNodeIds?.find((id) => result.document.nodes[id]) ?? null;
      const selectedId =
        previousSelectedId && result.document.nodes[previousSelectedId] ? previousSelectedId : metadataSelectedId;
      setState({ status: "ready", result, selectedId, layoutDiagnostics });
    } catch (error) {
      setState({ status: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }

  function selectNode(nextSelectedId: string | null): void {
    let canSelect = false;
    setState((current) => {
      if (current.status !== "ready") {
        return current;
      }
      canSelect = true;
      return { ...current, selectedId: nextSelectedId };
    });
    if (!canSelect) {
      return;
    }
    if (appServerMethods.includes("design/set_selection")) {
      void roderIpc.designSetSelection(workspaceId, rootId, nextSelectedId ? [nextSelectedId] : []).catch((error) => {
        setStatusMessage(error instanceof Error ? error.message : String(error));
      });
    }
  }

  async function patchDesign(
    operations: Parameters<typeof roderIpc.patchDesign>[2],
    selectedId?: string | null,
    options: { label?: string; skipUndo?: boolean } = {},
  ): Promise<void> {
    try {
      const previousSnapshot =
        !options.skipUndo && state.status === "ready"
          ? {
              // The document is treated immutably everywhere, so the snapshot
              // can share structure instead of deep-cloning via JSON.
              document: state.result.document,
              summary: summarizePatchOperations(operations, state.result.document),
              label: options.label ?? describePatchOperations(operations),
              selectedId: state.selectedId,
            }
          : null;
      const result = await roderIpc.patchDesign(workspaceId, rootId, operations);
      const layoutDiagnostics = await readLayoutDiagnostics(canInspectLayout, workspaceId, rootId);
      if (previousSnapshot) {
        setUndoStack((current) => [...current.slice(-19), previousSnapshot]);
      }
      // Functional update: another patch or a design/documentChanged refresh may
      // have landed while we awaited, so don't trust the closure snapshot.
      setState((current) => ({
        status: "ready",
        result,
        selectedId: selectedId === undefined ? (current.status === "ready" ? current.selectedId : null) : selectedId,
        layoutDiagnostics,
      }));
    } catch (error) {
      setState({ status: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }

  async function setDesignVariables(
    variables: Record<string, unknown>,
    options: { label?: string; replace?: boolean; selectedId?: string | null } = {},
  ): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    if (!appServerMethods.includes("design/set_variables")) {
      await patchDesign([{ op: "set_variables", variables, replace: options.replace }], options.selectedId, {
        label: options.label,
      });
      return;
    }
    try {
      const previousSnapshot = {
        document: state.result.document,
        summary: summarizePatchOperations(
          [{ op: "set_variables", variables, replace: options.replace }],
          state.result.document,
        ),
        label: options.label ?? "Update design tokens",
        selectedId: state.selectedId,
      };
      const result = await roderIpc.designSetVariables(workspaceId, rootId, variables, options.replace ?? false);
      const layoutDiagnostics = await readLayoutDiagnostics(canInspectLayout, workspaceId, rootId);
      setUndoStack((current) => [...current.slice(-19), previousSnapshot]);
      setState((current) => ({
        status: "ready",
        result,
        selectedId: options.selectedId ?? (current.status === "ready" ? current.selectedId : null),
        layoutDiagnostics,
      }));
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async function restoreUndoSnapshot(index: number): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const snapshot = undoStack[index];
    if (!snapshot) {
      return;
    }
    const operations = designRestoreOperations(state.result.document, snapshot.document);
    if (operations.length === 0) {
      setUndoStack((current) => current.filter((_, entryIndex) => entryIndex !== index));
      setStatusMessage(`Nothing to undo for ${snapshot.label}`);
      return;
    }
    setUndoStack((current) => current.slice(0, index));
    await patchDesign(operations, snapshot.selectedId, { label: `Undo ${snapshot.label}`, skipUndo: true });
    setStatusMessage(`Undid ${snapshot.label}`);
  }

  async function undoLastDesignPatch(): Promise<void> {
    if (state.status !== "ready" || undoStack.length === 0) {
      return;
    }
    await restoreUndoSnapshot(undoStack.length - 1);
  }

  async function refreshLayoutDiagnostics(): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const layoutDiagnostics = await readLayoutDiagnostics(canInspectLayout, workspaceId, rootId);
    setState((current) => (current.status === "ready" ? { ...current, layoutDiagnostics } : current));
  }

  function updateNodeLocal(nodeId: string, patch: Partial<RoderDesignNode>): void {
    setState((current) => {
      if (current.status !== "ready") {
        return current;
      }
      const node = current.result.document.nodes[nodeId];
      if (!node) {
        return current;
      }
      return {
        ...current,
        result: {
          ...current.result,
          document: {
            ...current.result.document,
            nodes: {
              ...current.result.document.nodes,
              [nodeId]: { ...node, ...patch },
            },
          },
        },
      };
    });
  }

  const agentActions = createDesignAgentActions({
    state,
    workspaceId,
    rootId,
    workspaceRootPath,
    canExport,
    canSpawnDesignAgents,
    agentPermissions,
    agentLaunchPlan,
    designLibraries,
    onAttach,
    onSendPrompt,
    setStatusMessage,
    setAgentActivities,
    setAgentLaunchPlan,
    setDesignLibraries,
    setLibraryScanStatus,
    patchDesign,
    setDesignVariables,
  });

  const nodeActions = createDesignNodeActions({
    state,
    selectedNode,
    setStatusMessage,
    patchDesign,
  });

  useMountEffect(() => {
    void loadDesign();
    return roderIpc.onNotification((notification: RoderNotification) => {
      if (notification.method === "design/documentChanged") {
        void loadDesign({ preserveSelection: true });
      }
    });
  });

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="truncate text-base font-semibold">Design Canvas</div>
          <div className="truncate text-sm font-normal text-muted-foreground">
            {state.status === "ready" ? state.result.path : "~/.roder/design/<project-slug>-<project-id>.roderdesign"}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          className="rounded-md"
          aria-label="Refresh design"
          title="Refresh design"
          disabled={state.status === "loading" || !available}
          onClick={() => void loadDesign({ preserveSelection: true })}
        >
          <RefreshCw className={cn("size-3.5", state.status === "loading" && "animate-spin")} />
        </Button>
      </header>
      {statusMessage && (
        <div className="shrink-0 border-b border-border bg-muted/30 px-3 py-1 text-sm font-normal text-muted-foreground">
          {statusMessage}
        </div>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_236px]">
        <DesignCanvasBody
          state={state}
          viewport={viewport}
          agentActivities={agentActivities}
          drawKind={drawKind}
          canExport={canExport}
          showGrid={showGrid}
          showRulers={showRulers}
          snapToGrid={snapToGrid}
          selectedNode={selectedNode}
          undoLabel={undoStack.at(-1)?.label ?? null}
          onAttachRootFrames={agentActions.attachRootFrames}
          onCreateNode={nodeActions.insertNodeAt}
          onAttachSelected={agentActions.attachSelectedNode}
          onCopySelected={nodeActions.copySelectedNode}
          onDeleteSelected={nodeActions.deleteSelectedNode}
          onDuplicateSelected={nodeActions.duplicateSelectedNode}
          onDrawKindChange={setDrawKind}
          onExportSelected={agentActions.exportSelectedNode}
          onFitViewport={fitViewport}
          onFitSelected={fitSelectedNode}
          onImportFile={() => importInputRef.current?.click()}
          onInsert={nodeActions.insertNode}
          onPasteClipboard={nodeActions.pasteDesignClipboard}
          onUndo={undoLastDesignPatch}
          onShowGridChange={setShowGrid}
          onShowRulersChange={setShowRulers}
          onRunPromptNode={agentActions.runPromptNode}
          onSnapToGridChange={setSnapToGrid}
          onZoomBy={zoomBy}
          onViewportChange={setViewport}
          onUpdateNode={nodeActions.updateNode}
          onUpdateNodeLocal={updateNodeLocal}
          onSelectNode={selectNode}
        />
        <input
          ref={importInputRef}
          type="file"
          aria-label="Import design file"
          className="hidden"
          accept=".pen,.json,.roderdesign,application/json"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) {
              void nodeActions.importDesignFile(file);
            }
          }}
        />
        <DesignInspector
          state={state}
          selectedNode={selectedNode}
          agentPermissions={agentPermissions}
          agentActivities={agentActivities}
          agentLaunchPlan={agentLaunchPlan}
          onSelectNode={selectNode}
          onUpdateNode={nodeActions.updateNode}
          onAttachRootFrames={agentActions.attachRootFrames}
          onAttachSelected={agentActions.attachSelectedNode}
          onReviewSelected={agentActions.sendSelectedForReview}
          onArrangeChildren={nodeActions.arrangeSelectedChildren}
          onChildLayerMode={nodeActions.updateSelectedChildLayers}
          onLayerOrder={nodeActions.reorderSelectedLayer}
          onFitSelected={fitSelectedNode}
          onFitViewport={fitViewport}
          onClearAgentActivities={() => setAgentActivities([])}
          undoStack={undoStack}
          onClearUndoHistory={() => {
            setUndoStack([]);
            setStatusMessage("Cleared design history");
          }}
          onAgentPermissionsChange={setAgentPermissions}
          onRefreshLayoutDiagnostics={refreshLayoutDiagnostics}
          onRestoreUndoSnapshot={restoreUndoSnapshot}
          onScanWorkspaceTheme={agentActions.scanWorkspaceThemeTokens}
          onRunPromptNode={agentActions.runPromptNode}
          onSendExternalAgentManifest={agentActions.sendExternalAgentManifest}
          onSpawnScopedAgent={agentActions.spawnScopedAgentForSelected}
          onQueueScopedAgent={agentActions.queueScopedAgentForSelected}
          onRemoveQueuedScopedAgent={(itemId) =>
            setAgentLaunchPlan((current) => current.filter((item) => item.id !== itemId))
          }
          onClearScopedAgentPlan={() => setAgentLaunchPlan([])}
          onSendScopedAgentPlan={agentActions.sendScopedAgentPlan}
          onGroupSelected={nodeActions.groupSelectedNode}
          onScanDesignLibraries={agentActions.scanWorkspaceDesignLibraries}
          onMakeComponent={nodeActions.makeSelectedComponent}
          onInsertInstance={nodeActions.insertInstanceFromSelected}
          onInsertInstanceFromComponent={nodeActions.insertInstanceFromComponent}
          onInsertLibraryNode={agentActions.insertFromDesignLibrary}
          onImportLibraryTokens={agentActions.importTokensFromDesignLibrary}
          onInsertTemplate={nodeActions.insertTemplate}
          onDetachInstance={nodeActions.detachSelectedInstance}
          onUngroupSelected={nodeActions.ungroupSelectedNode}
          designLibraries={designLibraries}
          libraryScanStatus={libraryScanStatus}
          onUpdateVariables={(variables) => setDesignVariables(variables)}
          onUpdateSelectedNode={nodeActions.updateSelectedNode}
        />
      </div>
    </div>
  );
}
