import type { Dispatch, SetStateAction } from "react";
import { roderIpc } from "@/lib/roder-ipc";
import type { DesktopAttachment, RoderDesignNode } from "@/types/roder";
import {
  agentActivityScope,
  canContainChildren,
  exportableRootFrames,
  formatDesignReviewRequest,
  formatExternalAgentManifest,
  formatPromptNodeRequest,
  formatScopedAgentPlanRequest,
  formatScopedAgentRequest,
  promptText,
  safeAttachmentName,
  scanDesignTokensFromWorkspace,
} from "./design-canvas-helpers";
import type {
  DesignAgentActivity,
  DesignAgentLaunchPlanItem,
  DesignAgentPermissions,
  DesignCanvasState,
  DesignLibraryEntry,
} from "./design-canvas-types";
import { cloneLibraryNode, scanDesignLibrariesFromWorkspace } from "./design-import";

export type PatchDesignFn = (
  operations: Parameters<typeof roderIpc.patchDesign>[2],
  selectedId?: string | null,
  options?: { label?: string; skipUndo?: boolean },
) => Promise<void>;

export type SetDesignVariablesFn = (
  variables: Record<string, unknown>,
  options?: { label?: string; replace?: boolean; selectedId?: string | null },
) => Promise<void>;

export type DesignAgentActionsContext = {
  state: DesignCanvasState;
  workspaceId: string;
  rootId: string;
  workspaceRootPath: string;
  canExport: boolean;
  canSpawnDesignAgents: boolean;
  agentPermissions: DesignAgentPermissions;
  agentLaunchPlan: DesignAgentLaunchPlanItem[];
  designLibraries: DesignLibraryEntry[];
  onAttach: (attachment: DesktopAttachment) => void;
  onSendPrompt: (prompt: string, attachments: DesktopAttachment[]) => Promise<void>;
  setStatusMessage: Dispatch<SetStateAction<string | null>>;
  setAgentActivities: Dispatch<SetStateAction<DesignAgentActivity[]>>;
  setAgentLaunchPlan: Dispatch<SetStateAction<DesignAgentLaunchPlanItem[]>>;
  setDesignLibraries: Dispatch<SetStateAction<DesignLibraryEntry[]>>;
  setLibraryScanStatus: Dispatch<SetStateAction<string | null>>;
  patchDesign: PatchDesignFn;
  setDesignVariables: SetDesignVariablesFn;
};

export function createDesignAgentActions(ctx: DesignAgentActionsContext) {
  const {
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
  } = ctx;

  function pushActivity(entry: Omit<DesignAgentActivity, "id" | "status">): string {
    const id = crypto.randomUUID();
    const activity: DesignAgentActivity = { ...entry, id, status: "running" };
    setAgentActivities((current) => [...current, activity].slice(-6));
    return id;
  }

  function setActivityStatus(id: string, status: DesignAgentActivity["status"], message: string): void {
    setAgentActivities((current) => current.map((entry) => (entry.id === id ? { ...entry, status, message } : entry)));
  }

  function setActivitiesStatus(ids: Set<string>, status: DesignAgentActivity["status"], message: string): void {
    setAgentActivities((current) =>
      current.map((entry) => (ids.has(entry.id) ? { ...entry, status, message } : entry)),
    );
  }

  async function runPromptNode(node: RoderDesignNode): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const prompt = promptText(node);
    if (!prompt) {
      setStatusMessage("Prompt node is empty");
      return;
    }
    const nodeName = node.name || "Prompt node";
    const scope = agentActivityScope(state.result.document, node);
    const activityId = pushActivity({
      nodeId: node.id,
      nodeName,
      scopeId: scope.id,
      scopeName: scope.name,
      kind: "prompt",
      message: "Sending prompt to active Roder thread...",
    });
    try {
      await onSendPrompt(
        formatPromptNodeRequest(state.result.document, node, prompt, state.selectedId, agentPermissions),
        [],
      );
      setActivityStatus(activityId, "sent", "Prompt sent to active Roder thread");
      setStatusMessage(`Sent ${nodeName} to active thread`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setActivityStatus(activityId, "error", message);
      setStatusMessage(message);
    }
  }

  function queueScopedAgentForSelected(): void {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const node = state.result.document.nodes[state.selectedId];
    if (!node || !canContainChildren(node)) {
      setStatusMessage("Select a frame, group, component, or instance to add to the scoped-agent plan");
      return;
    }
    const nodeName = node.name || "Design container";
    setAgentLaunchPlan((current) => {
      if (current.some((item) => item.nodeId === node.id)) {
        return current;
      }
      return [
        ...current,
        {
          id: crypto.randomUUID(),
          nodeId: node.id,
          nodeName,
          scopeId: node.id,
          scopeName: nodeName,
        },
      ].slice(-8);
    });
    setStatusMessage(`Added ${nodeName} to scoped-agent plan`);
  }

  async function sendScopedAgentPlan(): Promise<void> {
    if (state.status !== "ready" || agentLaunchPlan.length === 0) {
      return;
    }
    const launchable = agentLaunchPlan
      .map((item) => state.result.document.nodes[item.nodeId])
      .filter((node): node is RoderDesignNode => Boolean(node) && canContainChildren(node));
    if (launchable.length === 0) {
      setAgentLaunchPlan([]);
      setStatusMessage("Scoped-agent plan no longer has valid containers");
      return;
    }
    const activities: DesignAgentActivity[] = launchable.map((node) => ({
      id: crypto.randomUUID(),
      nodeId: node.id,
      nodeName: node.name || "Design container",
      scopeId: node.id,
      scopeName: node.name || "Design container",
      kind: "scoped",
      status: "running" as const,
      message: "Sending planned scoped design-agent task...",
    }));
    setAgentActivities((current) => [...current, ...activities].slice(-12));
    try {
      const spawnPlan = canSpawnDesignAgents
        ? await roderIpc.designSpawnAgents(
            workspaceId,
            rootId,
            launchable.map((node) => node.id),
            {
              prompt: "Improve this scoped design container while preserving neighboring frames.",
              allowPatch: agentPermissions.allowPatch,
              allowExport: agentPermissions.allowExport,
              requireReview: agentPermissions.requireReview,
            },
          )
        : null;
      await onSendPrompt(
        formatScopedAgentPlanRequest(state.result.document, launchable, agentPermissions, spawnPlan),
        [],
      );
      const activityIds = new Set(activities.map((activity) => activity.id));
      setActivitiesStatus(
        activityIds,
        "sent",
        spawnPlan
          ? "Backend scoped-agent launch plan sent to active Roder thread"
          : "Planned scoped-agent task sent to active Roder thread",
      );
      setAgentLaunchPlan([]);
      setStatusMessage(`Sent ${launchable.length} scoped-agent task${launchable.length === 1 ? "" : "s"}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setActivitiesStatus(new Set(activities.map((activity) => activity.id)), "error", message);
      setStatusMessage(message);
    }
  }

  async function spawnScopedAgentForSelected(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const node = state.result.document.nodes[state.selectedId];
    if (!node || !canContainChildren(node)) {
      setStatusMessage("Select a frame, group, component, or instance to scope an agent");
      return;
    }
    const nodeName = node.name || "Design container";
    const activityId = pushActivity({
      nodeId: node.id,
      nodeName,
      scopeId: node.id,
      scopeName: nodeName,
      kind: "scoped",
      message: "Sending scoped design-agent task to active Roder thread...",
    });
    try {
      await onSendPrompt(formatScopedAgentRequest(state.result.document, node, agentPermissions), []);
      setActivityStatus(activityId, "sent", "Scoped design-agent task sent to active Roder thread");
      setStatusMessage(`Sent scoped agent task for ${nodeName}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setActivityStatus(activityId, "error", message);
      setStatusMessage(message);
    }
  }

  async function sendExternalAgentManifest(): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const selected = state.selectedId ? state.result.document.nodes[state.selectedId] : null;
    const scope =
      selected && canContainChildren(selected)
        ? selected
        : selected?.parentId
          ? state.result.document.nodes[selected.parentId]
          : null;
    const scopeName = scope?.name || selected?.name || "Canvas";
    const activityId = pushActivity({
      nodeId: scope?.id ?? selected?.id ?? "canvas",
      nodeName: scopeName,
      scopeId: scope?.id ?? "canvas",
      scopeName,
      kind: "scoped",
      message: "Sending external-agent design manifest to active Roder thread...",
    });
    try {
      await onSendPrompt(
        formatExternalAgentManifest(state.result, selected, scope, agentLaunchPlan, agentPermissions),
        [],
      );
      setActivityStatus(activityId, "sent", "External-agent manifest sent to active Roder thread");
      setStatusMessage("Sent external-agent design manifest to active thread");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setActivityStatus(activityId, "error", message);
      setStatusMessage(message);
    }
  }

  async function scanWorkspaceDesignLibraries(): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    setLibraryScanStatus("Scanning workspace libraries...");
    try {
      const libraries = await scanDesignLibrariesFromWorkspace(workspaceRootPath, state.result.path);
      setDesignLibraries(libraries);
      setLibraryScanStatus(
        libraries.length === 0
          ? "No project-specific .roderdesign libraries found in common workspace paths"
          : `Found ${libraries.length} design librar${libraries.length === 1 ? "y" : "ies"}`,
      );
    } catch (error) {
      setLibraryScanStatus(error instanceof Error ? error.message : String(error));
    }
  }

  async function insertFromDesignLibrary(libraryId: string, nodeId: string): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const library = designLibraries.find((entry) => entry.id === libraryId);
    const source = library?.rootNodes.find((node) => node.id === nodeId);
    if (!library || !source) {
      setStatusMessage("Design library item is no longer available");
      return;
    }
    const imported = cloneLibraryNode(source, library);
    await patchDesign(imported.operations, imported.rootId, { label: `Insert ${source.name} from ${library.name}` });
    if (Object.keys(library.variables).length > 0) {
      await setDesignVariables(library.variables, {
        label: `Merge ${library.name} tokens`,
        selectedId: imported.rootId,
      });
    }
    setStatusMessage(`Inserted ${source.name} from ${library.name}`);
  }

  async function importTokensFromDesignLibrary(libraryId: string): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const library = designLibraries.find((entry) => entry.id === libraryId);
    if (!library) {
      setStatusMessage("Design library is no longer available");
      return;
    }
    if (Object.keys(library.variables).length === 0) {
      setStatusMessage(`${library.name} does not define design tokens`);
      return;
    }
    await setDesignVariables(library.variables, { label: `Import ${library.name} tokens` });
    setStatusMessage(`Imported ${Object.keys(library.variables).length} token(s) from ${library.name}`);
  }

  async function attachSelectedNode(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId || !canExport) {
      return;
    }
    const selected = state.result.document.nodes[state.selectedId];
    try {
      const result = await roderIpc.designExportNodes(workspaceId, rootId, [state.selectedId]);
      const exported = result.exported[0];
      if (!exported) {
        setStatusMessage("No design export was created");
        return;
      }
      onAttach({
        id: crypto.randomUUID(),
        name: `${safeAttachmentName(selected?.name ?? exported.nodeId)}.svg`,
        path: exported.path,
        type: "image/svg+xml",
        size: 0,
        source: "canvas",
      });
      setStatusMessage(`Attached ${selected?.name ?? "selected design node"} to composer`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async function attachRootFrames(): Promise<void> {
    if (state.status !== "ready" || !canExport) {
      return;
    }
    const rootFrames = exportableRootFrames(state.result.document);
    if (rootFrames.length === 0) {
      setStatusMessage("No top-level frames or components are available to attach");
      return;
    }
    try {
      const result = await roderIpc.designExportNodes(
        workspaceId,
        rootId,
        rootFrames.map((node) => node.id),
      );
      const exportedById = new Map(result.exported.map((exported) => [exported.nodeId, exported.path]));
      let attachedCount = 0;
      for (const node of rootFrames) {
        const path = exportedById.get(node.id);
        if (!path) {
          continue;
        }
        onAttach({
          id: crypto.randomUUID(),
          name: `${safeAttachmentName(node.name || node.id)}.svg`,
          path,
          type: "image/svg+xml",
          size: 0,
          source: "canvas",
        });
        attachedCount += 1;
      }
      setStatusMessage(
        attachedCount === 0
          ? "No design exports were created"
          : `Attached ${attachedCount} top-level frame${attachedCount === 1 ? "" : "s"} to composer`,
      );
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async function sendSelectedForReview(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId || !canExport) {
      return;
    }
    const selected = state.result.document.nodes[state.selectedId];
    if (!selected) {
      return;
    }
    const nodeName = selected.name || "Selected design node";
    const scope = agentActivityScope(state.result.document, selected);
    const activityId = pushActivity({
      nodeId: selected.id,
      nodeName,
      scopeId: scope.id,
      scopeName: scope.name,
      kind: "review",
      message: "Exporting SVG and sending design review package...",
    });
    try {
      const result = await roderIpc.designExportNodes(workspaceId, rootId, [selected.id]);
      const exported = result.exported[0];
      if (!exported) {
        setStatusMessage("No design export was created");
        setActivityStatus(activityId, "error", "No design export was created");
        return;
      }
      const attachment: DesktopAttachment = {
        id: crypto.randomUUID(),
        name: `${safeAttachmentName(selected.name || exported.nodeId)}.svg`,
        path: exported.path,
        type: "image/svg+xml",
        size: 0,
        source: "canvas",
      };
      onAttach(attachment);
      await onSendPrompt(formatDesignReviewRequest(state.result.document, selected, exported.path, agentPermissions), [
        attachment,
      ]);
      setActivityStatus(activityId, "sent", "Design review package sent with SVG attachment");
      setStatusMessage(`Sent ${nodeName} to active thread with SVG context`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setActivityStatus(activityId, "error", message);
      setStatusMessage(message);
    }
  }

  async function exportSelectedNode(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId || !canExport) {
      return;
    }
    try {
      const result = await roderIpc.designExportNodes(workspaceId, rootId, [state.selectedId]);
      setStatusMessage(`Exported ${result.exported[0]?.path ?? "design node"}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async function scanWorkspaceThemeTokens(): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    try {
      const result = await scanDesignTokensFromWorkspace(workspaceRootPath);
      if (Object.keys(result.variables).length === 0) {
        setStatusMessage("No Tailwind/CSS design tokens found in common workspace files");
        return;
      }
      await setDesignVariables(result.variables, { label: "Scan workspace theme tokens" });
      const sourceNames = result.sources.map((source) => source.split("/").pop()).join(", ");
      setStatusMessage(`Imported ${Object.keys(result.variables).length} token(s) from ${sourceNames}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  }

  return {
    attachRootFrames,
    attachSelectedNode,
    exportSelectedNode,
    importTokensFromDesignLibrary,
    insertFromDesignLibrary,
    queueScopedAgentForSelected,
    runPromptNode,
    scanWorkspaceDesignLibraries,
    scanWorkspaceThemeTokens,
    sendExternalAgentManifest,
    sendScopedAgentPlan,
    sendSelectedForReview,
    spawnScopedAgentForSelected,
  };
}
