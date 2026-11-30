import type { Dispatch, SetStateAction } from "react";
import type { DesignPatchOperation, RoderDesignNode } from "@/types/roder";
import type { PatchDesignFn } from "./design-agent-actions";
import {
  arrangeChildOperations,
  arrangeModeLabel,
  canArrangeChildren,
  canContainChildren,
  canMakeComponent,
  canUpdateChildLayers,
  childLayerModeLabel,
  childLayerOperations,
  cloneDesignSubtree,
  componentIdForNode,
  designClipboardPayload,
  designGroupForNode,
  layerOrderModeLabel,
  layerOrderOperation,
  parseDesignClipboardPayload,
  patchWithInstanceOverrides,
  replaceChildId,
} from "./design-canvas-helpers";
import type {
  ChildArrangeMode,
  ChildLayerMode,
  DesignCanvasState,
  DesignTemplateId,
  InsertKind,
  LayerOrderMode,
  NodeDraft,
} from "./design-canvas-types";
import { importPencilLikeDesign } from "./design-import";
import { buildDesignTemplate, designNodeForInsert, designTemplateById } from "./design-templates";

export type DesignNodeActionsContext = {
  state: DesignCanvasState;
  selectedNode: RoderDesignNode | null;
  setStatusMessage: Dispatch<SetStateAction<string | null>>;
  patchDesign: PatchDesignFn;
};

export function createDesignNodeActions(ctx: DesignNodeActionsContext) {
  const { state, selectedNode, setStatusMessage, patchDesign } = ctx;

  async function insertNode(kind: InsertKind): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const siblings = Object.values(state.result.document.nodes).filter((node) => node.type === kind);
    const parentId = selectedNode && canContainChildren(selectedNode) && kind !== "frame" ? selectedNode.id : null;
    const offset = Object.keys(state.result.document.nodes).length * 18;
    const node = designNodeForInsert(kind, siblings.length + 1, offset, parentId);
    await patchDesign([{ op: "insert_node", parentId, node }], node.id, { label: `Insert ${node.name}` });
  }

  async function insertNodeAt(kind: InsertKind, rect: NodeDraft): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const siblings = Object.values(state.result.document.nodes).filter((node) => node.type === kind);
    const node = designNodeForInsert(kind, siblings.length + 1, 0, null, rect);
    await patchDesign([{ op: "insert_node", parentId: null, node }], node.id, { label: `Draw ${node.name}` });
  }

  async function importDesignFile(file: File): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    try {
      const text = await file.text();
      const imported = importPencilLikeDesign(text, state.result.document.nodes, file.name);
      if (imported.operations.length === 0) {
        setStatusMessage(`No importable nodes found in ${file.name}`);
        return;
      }
      await patchDesign(imported.operations, imported.selectedId, { label: `Import ${file.name}` });
      setStatusMessage(
        `Imported ${imported.operations.length} node${imported.operations.length === 1 ? "" : "s"} from ${file.name}`,
      );
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async function updateNode(nodeId: string, patch: Partial<RoderDesignNode>): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const node = state.result.document.nodes[nodeId];
    if (!node) {
      return;
    }
    await patchDesign([{ op: "update_node", nodeId, patch: patchWithInstanceOverrides(node, patch) }], undefined, {
      label: `Edit ${node.name}`,
    });
  }

  async function updateSelectedNode(patch: Partial<RoderDesignNode>): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    await updateNode(state.selectedId, patch);
  }

  async function deleteSelectedNode(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    await patchDesign([{ op: "delete_node", nodeId: state.selectedId, recursive: true }], null, {
      label: `Delete ${state.result.document.nodes[state.selectedId]?.name ?? "node"}`,
    });
  }

  async function duplicateSelectedNode(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const source = state.result.document.nodes[state.selectedId];
    if (!source) {
      return;
    }
    const clone = cloneDesignSubtree(state.result.document.nodes, source, source.parentId ?? null);
    await patchDesign(clone.operations, clone.rootId, { label: `Duplicate ${source.name}` });
  }

  async function copySelectedNode(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const source = state.result.document.nodes[state.selectedId];
    if (!source) {
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(designClipboardPayload(state.result.document.nodes, source)));
      setStatusMessage(`Copied ${source.name || source.id} to clipboard`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async function pasteDesignClipboard(): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    try {
      const payload = parseDesignClipboardPayload(await navigator.clipboard.readText());
      if (!payload) {
        setStatusMessage("Clipboard does not contain a Roder design node");
        return;
      }
      const source = payload.nodes[payload.rootId];
      if (!source) {
        setStatusMessage("Clipboard design node is missing its root");
        return;
      }
      const parentId = selectedNode && canContainChildren(selectedNode) ? selectedNode.id : null;
      const pasted = cloneDesignSubtree(payload.nodes, source, parentId, {
        rootPatch: { name: `${source.name || source.type || "Node"} Paste` },
      });
      await patchDesign(pasted.operations, pasted.rootId, { label: `Paste ${source.name || source.id}` });
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async function groupSelectedNode(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const source = state.result.document.nodes[state.selectedId];
    const parent = source?.parentId ? state.result.document.nodes[source.parentId] : null;
    if (!source || !parent || !canContainChildren(parent)) {
      setStatusMessage("Select a child node inside a frame or group to wrap it in a group");
      return;
    }
    const group = designGroupForNode(source, parent.id);
    const parentChildIds = replaceChildId(parent.childIds ?? [], source.id, group.id);
    await patchDesign(
      [
        { op: "insert_node", parentId: parent.id, node: group },
        { op: "update_node", nodeId: parent.id, patch: { childIds: parentChildIds } },
        { op: "update_node", nodeId: group.id, patch: { childIds: [source.id] } },
        { op: "update_node", nodeId: source.id, patch: { parentId: group.id, x: 0, y: 0 } },
      ],
      group.id,
      { label: `Group ${source.name}` },
    );
  }

  async function ungroupSelectedNode(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const group = state.result.document.nodes[state.selectedId];
    const parent = group?.parentId ? state.result.document.nodes[group.parentId] : null;
    if (!group || group.type !== "group" || !parent) {
      setStatusMessage("Select a non-root group to ungroup it");
      return;
    }
    const childIds = (group.childIds ?? []).filter((childId) => Boolean(state.result.document.nodes[childId]));
    if (childIds.length === 0) {
      await patchDesign([{ op: "delete_node", nodeId: group.id, recursive: false }], parent.id, {
        label: `Delete empty ${group.name}`,
      });
      return;
    }
    const operations: DesignPatchOperation[] = childIds.map((childId) => {
      const child = state.result.document.nodes[childId];
      return {
        op: "update_node",
        nodeId: childId,
        patch: {
          parentId: parent.id,
          x: Number(group.x ?? 0) + Number(child?.x ?? 0),
          y: Number(group.y ?? 0) + Number(child?.y ?? 0),
        },
      };
    });
    operations.push(
      {
        op: "update_node",
        nodeId: parent.id,
        patch: { childIds: replaceChildId(parent.childIds ?? [], group.id, childIds) },
      },
      { op: "update_node", nodeId: group.id, patch: { childIds: [] } },
      { op: "delete_node", nodeId: group.id, recursive: false },
    );
    await patchDesign(operations, childIds[0] ?? parent.id, { label: `Ungroup ${group.name}` });
  }

  async function arrangeSelectedChildren(mode: ChildArrangeMode): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const container = state.result.document.nodes[state.selectedId];
    if (!container || !canArrangeChildren(state.result.document, container, mode)) {
      setStatusMessage("Select a frame, group, or component with enough children to arrange");
      return;
    }
    const operations = arrangeChildOperations(state.result.document, container, mode);
    if (operations.length === 0) {
      setStatusMessage("No child arrangement changes needed");
      return;
    }
    await patchDesign(operations, container.id, { label: `${arrangeModeLabel(mode)} ${container.name}` });
  }

  async function reorderSelectedLayer(mode: LayerOrderMode): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const node = state.result.document.nodes[state.selectedId];
    const operation = node ? layerOrderOperation(state.result.document, node, mode) : null;
    if (!node || !operation) {
      setStatusMessage("Select a child layer with siblings to reorder");
      return;
    }
    await patchDesign([operation], node.id, { label: `${layerOrderModeLabel(mode)} ${node.name}` });
  }

  async function updateSelectedChildLayers(mode: ChildLayerMode): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const container = state.result.document.nodes[state.selectedId];
    if (!container || !canUpdateChildLayers(state.result.document, container, mode)) {
      setStatusMessage("Select a container with child layers to update");
      return;
    }
    const operations = childLayerOperations(state.result.document, container, mode);
    if (operations.length === 0) {
      setStatusMessage("No child layer changes needed");
      return;
    }
    await patchDesign(operations, container.id, { label: `${childLayerModeLabel(mode)} ${container.name}` });
  }

  async function makeSelectedComponent(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const source = state.result.document.nodes[state.selectedId];
    if (!source || !canMakeComponent(source)) {
      return;
    }
    await patchDesign(
      [
        {
          op: "update_node",
          nodeId: source.id,
          patch: {
            type: "component",
            componentId: componentIdForNode(source),
            reusable: true,
            name: source.name.startsWith("Component") ? source.name : `Component ${source.name}`,
          },
        },
      ],
      undefined,
      { label: `Make ${source.name} component` },
    );
  }

  async function insertInstanceFromComponent(componentNodeId: string): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const source = state.result.document.nodes[componentNodeId];
    if (!source || source.type !== "component") {
      return;
    }
    const parentId =
      selectedNode && canContainChildren(selectedNode) && selectedNode.id !== source.id ? selectedNode.id : null;
    const instance = cloneDesignSubtree(state.result.document.nodes, source, parentId, {
      rootPatch: {
        type: "instance",
        name: `Instance of ${source.name}`,
        componentId: componentIdForNode(source),
        sourceComponentId: source.id,
        reusable: false,
        overrides: [],
      },
    });
    await patchDesign(instance.operations, instance.rootId, { label: `Insert instance of ${source.name}` });
  }

  async function insertInstanceFromSelected(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    await insertInstanceFromComponent(state.selectedId);
  }

  async function insertTemplate(templateId: DesignTemplateId): Promise<void> {
    if (state.status !== "ready") {
      return;
    }
    const parentId = selectedNode && canContainChildren(selectedNode) ? selectedNode.id : null;
    const offset = Object.keys(state.result.document.nodes).length * 18;
    const template = designTemplateById(templateId);
    const built = buildDesignTemplate(template, parentId, offset);
    await patchDesign(built.operations, built.rootId, { label: `Insert ${template.name} template` });
  }

  async function detachSelectedInstance(): Promise<void> {
    if (state.status !== "ready" || !state.selectedId) {
      return;
    }
    const source = state.result.document.nodes[state.selectedId];
    if (!source || source.type !== "instance") {
      return;
    }
    await patchDesign(
      [
        {
          op: "update_node",
          nodeId: source.id,
          patch: {
            type: "frame",
            name: source.name.replace(/^Instance of\s+/u, "Detached "),
            componentId: null,
            sourceComponentId: null,
            reusable: false,
          },
        },
      ],
      undefined,
      { label: `Detach ${source.name}` },
    );
  }

  return {
    arrangeSelectedChildren,
    copySelectedNode,
    deleteSelectedNode,
    detachSelectedInstance,
    duplicateSelectedNode,
    groupSelectedNode,
    importDesignFile,
    insertInstanceFromComponent,
    insertInstanceFromSelected,
    insertNode,
    insertNodeAt,
    insertTemplate,
    makeSelectedComponent,
    pasteDesignClipboard,
    reorderSelectedLayer,
    ungroupSelectedNode,
    updateNode,
    updateSelectedChildLayers,
    updateSelectedNode,
  };
}
