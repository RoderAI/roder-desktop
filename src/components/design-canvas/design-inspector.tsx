import type { RoderDesignNode } from "@/types/roder";
import { exportableRootFrames } from "./design-canvas-helpers";
import type {
  ChildArrangeMode,
  ChildLayerMode,
  DesignAgentActivity,
  DesignAgentLaunchPlanItem,
  DesignAgentPermissions,
  DesignCanvasState,
  DesignLayoutDiagnostics,
  DesignLibraryEntry,
  DesignTemplateId,
  DesignUndoSnapshot,
  LayerOrderMode,
} from "./design-canvas-types";
import {
  DesignAgentActivityPanel,
  DesignAgentPermissionsPanel,
  DesignScopedAgentPlanPanel,
} from "./design-inspector-agents";
import { DesignDiagnosticsPanel, DesignExportActionsPanel, DesignHistoryPanel } from "./design-inspector-diagnostics";
import { ComponentLibraryPanel, TemplateLibraryPanel, WorkspaceDesignLibraryPanel } from "./design-inspector-libraries";
import { DesignLayers } from "./design-layers";
import { DesignNodeInspector } from "./design-node-inspector";
import { DesignVariablesPanel } from "./design-variables-panel";

function diagnosticsSummaryLabel(diagnostics: DesignLayoutDiagnostics): string {
  if (diagnostics.status === "unsupported") {
    return "Layout checks unavailable";
  }
  if (diagnostics.status === "error") {
    return "Layout check failed";
  }
  return diagnostics.problemCount === 0 ? "Layout ok" : `${diagnostics.problemCount} layout issue(s)`;
}

export function DesignInspector({
  agentActivities,
  agentLaunchPlan,
  agentPermissions,
  designLibraries,
  libraryScanStatus,
  undoStack,
  onClearUndoHistory,
  onClearScopedAgentPlan,
  onClearAgentActivities,
  onAgentPermissionsChange,
  onDetachInstance,
  onAttachRootFrames,
  onAttachSelected,
  onArrangeChildren,
  onChildLayerMode,
  onGroupSelected,
  onLayerOrder,
  onInsertInstance,
  onInsertInstanceFromComponent,
  onInsertLibraryNode,
  onImportLibraryTokens,
  onInsertTemplate,
  onFitSelected,
  onFitViewport,
  onReviewSelected,
  onMakeComponent,
  onRefreshLayoutDiagnostics,
  onRemoveQueuedScopedAgent,
  onRestoreUndoSnapshot,
  onScanDesignLibraries,
  onScanWorkspaceTheme,
  onSendExternalAgentManifest,
  onSendScopedAgentPlan,
  onSpawnScopedAgent,
  onQueueScopedAgent,
  onUpdateNode,
  onSelectNode,
  onRunPromptNode,
  onUpdateVariables,
  onUpdateSelectedNode,
  onUngroupSelected,
  selectedNode,
  state,
}: {
  state: DesignCanvasState;
  selectedNode: RoderDesignNode | null;
  agentActivities: DesignAgentActivity[];
  agentLaunchPlan: DesignAgentLaunchPlanItem[];
  agentPermissions: DesignAgentPermissions;
  designLibraries: DesignLibraryEntry[];
  libraryScanStatus: string | null;
  undoStack: DesignUndoSnapshot[];
  onAgentPermissionsChange: (permissions: DesignAgentPermissions) => void;
  onClearAgentActivities: () => void;
  onClearScopedAgentPlan: () => void;
  onClearUndoHistory: () => void;
  onDetachInstance: () => Promise<void>;
  onAttachRootFrames: () => Promise<void>;
  onAttachSelected: () => Promise<void>;
  onArrangeChildren: (mode: ChildArrangeMode) => Promise<void>;
  onChildLayerMode: (mode: ChildLayerMode) => Promise<void>;
  onGroupSelected: () => Promise<void>;
  onLayerOrder: (mode: LayerOrderMode) => Promise<void>;
  onInsertInstance: () => Promise<void>;
  onInsertInstanceFromComponent: (componentNodeId: string) => Promise<void>;
  onInsertLibraryNode: (libraryId: string, nodeId: string) => Promise<void>;
  onImportLibraryTokens: (libraryId: string) => Promise<void>;
  onInsertTemplate: (templateId: DesignTemplateId) => Promise<void>;
  onFitSelected: () => void;
  onFitViewport: () => void;
  onReviewSelected: () => Promise<void>;
  onMakeComponent: () => Promise<void>;
  onRefreshLayoutDiagnostics: () => Promise<void>;
  onRemoveQueuedScopedAgent: (itemId: string) => void;
  onRestoreUndoSnapshot: (index: number) => Promise<void>;
  onScanDesignLibraries: () => Promise<void>;
  onScanWorkspaceTheme: () => Promise<void>;
  onSendExternalAgentManifest: () => Promise<void>;
  onSendScopedAgentPlan: () => Promise<void>;
  onSpawnScopedAgent: () => Promise<void>;
  onQueueScopedAgent: () => void;
  onSelectNode: (id: string) => void;
  onUpdateNode: (nodeId: string, patch: Partial<RoderDesignNode>) => Promise<void>;
  onRunPromptNode: (node: RoderDesignNode) => Promise<void>;
  onUpdateVariables: (variables: Record<string, unknown>) => Promise<void>;
  onUpdateSelectedNode: (patch: Partial<RoderDesignNode>) => Promise<void>;
  onUngroupSelected: () => Promise<void>;
}): React.JSX.Element {
  if (state.status !== "ready") {
    return <aside className="min-h-0 border-l border-border bg-background" />;
  }
  return (
    <aside className="flex min-h-0 flex-col gap-3 overflow-auto border-l border-border bg-background p-3">
      <div>
        <div className="text-base font-semibold">Inspector</div>
        <div className="text-sm font-normal text-muted-foreground">
          {diagnosticsSummaryLabel(state.layoutDiagnostics)}
        </div>
      </div>
      <DesignDiagnosticsPanel
        diagnostics={state.layoutDiagnostics}
        selectedId={state.selectedId}
        onRefresh={onRefreshLayoutDiagnostics}
        onSelectNode={onSelectNode}
      />
      <DesignAgentActivityPanel
        activities={agentActivities}
        selectedId={state.selectedId}
        onClear={onClearAgentActivities}
        onSelectNode={onSelectNode}
      />
      <DesignScopedAgentPlanPanel
        items={agentLaunchPlan}
        permissions={agentPermissions}
        selectedNode={selectedNode}
        onAddSelected={onQueueScopedAgent}
        onClear={onClearScopedAgentPlan}
        onRemove={onRemoveQueuedScopedAgent}
        onSelectNode={onSelectNode}
        onSend={onSendScopedAgentPlan}
      />
      <DesignAgentPermissionsPanel
        permissions={agentPermissions}
        onChange={onAgentPermissionsChange}
        onSendExternalAgentManifest={onSendExternalAgentManifest}
      />
      <DesignExportActionsPanel
        canExport={state.status === "ready"}
        rootFrameCount={exportableRootFrames(state.result.document).length}
        selectedNode={selectedNode}
        onAttachRootFrames={onAttachRootFrames}
        onAttachSelected={onAttachSelected}
        onFitSelected={onFitSelected}
        onFitViewport={onFitViewport}
        onReviewSelected={onReviewSelected}
      />
      <DesignHistoryPanel snapshots={undoStack} onClear={onClearUndoHistory} onRestore={onRestoreUndoSnapshot} />
      <DesignLayers
        nodes={state.result.document.nodes}
        rootIds={state.result.document.rootIds}
        selectedId={state.selectedId}
        onSelectNode={onSelectNode}
        onUpdateNode={onUpdateNode}
      />
      <DesignVariablesPanel
        selectedNode={selectedNode}
        variables={state.result.document.variables}
        onApplyToSelected={(patch) => onUpdateSelectedNode(patch)}
        onScanWorkspaceTheme={onScanWorkspaceTheme}
        onUpdateVariables={onUpdateVariables}
      />
      <ComponentLibraryPanel
        nodes={state.result.document.nodes}
        selectedId={state.selectedId}
        onInsertInstance={onInsertInstanceFromComponent}
        onSelectNode={onSelectNode}
      />
      <WorkspaceDesignLibraryPanel
        libraries={designLibraries}
        scanStatus={libraryScanStatus}
        onImportLibraryTokens={onImportLibraryTokens}
        onInsertLibraryNode={onInsertLibraryNode}
        onScanLibraries={onScanDesignLibraries}
      />
      <TemplateLibraryPanel onInsertTemplate={onInsertTemplate} />
      {!selectedNode ? (
        <div className="rounded-lg bg-muted/30 p-3 text-base font-normal text-muted-foreground">
          Select a design node.
        </div>
      ) : (
        <DesignNodeInspector
          document={state.result.document}
          selectedNode={selectedNode}
          onSelectNode={onSelectNode}
          onUpdateSelectedNode={onUpdateSelectedNode}
          onSpawnScopedAgent={onSpawnScopedAgent}
          onMakeComponent={onMakeComponent}
          onInsertInstance={onInsertInstance}
          onDetachInstance={onDetachInstance}
          onArrangeChildren={onArrangeChildren}
          onChildLayerMode={onChildLayerMode}
          onGroupSelected={onGroupSelected}
          onUngroupSelected={onUngroupSelected}
          onLayerOrder={onLayerOrder}
          onRunPromptNode={onRunPromptNode}
        />
      )}
    </aside>
  );
}
