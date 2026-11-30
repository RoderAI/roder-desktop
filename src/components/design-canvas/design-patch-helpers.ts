import { roderIpc } from "@/lib/roder-ipc";
import type { DesignDocumentResult, DesignPatchOperation, RoderDesignNode } from "@/types/roder";
import type { DesignClipboardPayload, DesignPatchSummary } from "./design-canvas-types";
import { GRID_SIZE, isRecord, uniqueStrings } from "./design-canvas-utils";
import { canContainChildren, nodeRect } from "./design-viewport";

export function importedSourceLabel(node: RoderDesignNode): string | null {
  if (!isRecord(node.source) || typeof node.source.importedFrom !== "string") {
    return null;
  }
  return node.source.importedFrom;
}

export function templateSourceLabel(node: RoderDesignNode): string | null {
  if (!isRecord(node.source)) {
    return null;
  }
  if (node.source.template === true) {
    return "built-in layout";
  }
  if (typeof node.source.templateElement === "string") {
    return node.source.templateElement;
  }
  return null;
}

export function describePatchOperations(operations: DesignPatchOperation[]): string {
  if (operations.length === 0) {
    return "empty change";
  }
  if (operations.length === 1) {
    const [operation] = operations;
    if (!operation) {
      return "change";
    }
    if (operation.op === "insert_node") {
      return `Insert ${operation.node.name}`;
    }
    if (operation.op === "update_node") {
      return `Edit ${operation.nodeId}`;
    }
    if (operation.op === "delete_node") {
      return `Delete ${operation.nodeId}`;
    }
    if (operation.op === "set_variables") {
      return "Update design tokens";
    }
    if (operation.op === "reorder_node") {
      return `Reorder ${operation.nodeId}`;
    }
  }
  return `${operations.length} design changes`;
}

export function summarizePatchOperations(
  operations: DesignPatchOperation[],
  document: DesignDocumentResult["document"],
): DesignPatchSummary {
  const summary: DesignPatchSummary = {
    inserted: 0,
    updated: 0,
    deleted: 0,
    variablesChanged: false,
    details: [],
  };
  const touchedNodes = new Set<string>();

  for (const operation of operations) {
    if (operation.op === "insert_node") {
      summary.inserted += countInsertedNode(operation.node);
      pushPatchDetail(summary, `Inserted ${operation.node.name || operation.node.id}`);
      continue;
    }
    if (operation.op === "update_node") {
      summary.updated += 1;
      const node = document.nodes[operation.nodeId];
      const name = node?.name || operation.nodeId;
      if (!touchedNodes.has(operation.nodeId)) {
        touchedNodes.add(operation.nodeId);
        pushPatchDetail(summary, `Edited ${name}${patchFieldSummary(operation.patch)}`);
      }
      continue;
    }
    if (operation.op === "delete_node") {
      const node = document.nodes[operation.nodeId];
      summary.deleted += operation.recursive ? countNodeSubtree(document, operation.nodeId) : 1;
      pushPatchDetail(summary, `Deleted ${node?.name || operation.nodeId}`);
      continue;
    }
    if (operation.op === "set_variables") {
      summary.variablesChanged = true;
      const count = Object.keys(operation.variables).length;
      pushPatchDetail(summary, `${operation.replace ? "Replaced" : "Updated"} ${count} token${count === 1 ? "" : "s"}`);
      continue;
    }
    if (operation.op === "reorder_node") {
      summary.updated += 1;
      const node = document.nodes[operation.nodeId];
      pushPatchDetail(summary, `Reordered ${node?.name || operation.nodeId} to layer ${operation.index + 1}`);
    }
  }

  return summary;
}

export function pushPatchDetail(summary: DesignPatchSummary, detail: string): void {
  if (summary.details.length < 5 && !summary.details.includes(detail)) {
    summary.details.push(detail);
  }
}

export function countInsertedNode(node: RoderDesignNode): number {
  return 1 + (node.childIds?.length ?? 0);
}

export function countNodeSubtree(document: DesignDocumentResult["document"], nodeId: string): number {
  const node = document.nodes[nodeId];
  if (!node) {
    return 1;
  }
  return 1 + (node.childIds ?? []).reduce((count, childId) => count + countNodeSubtree(document, childId), 0);
}

export function patchFieldSummary(patch: Partial<RoderDesignNode>): string {
  const fields = Object.keys(patch).filter((field) => !["id", "childIds", "parentId"].includes(field));
  if (fields.length === 0) {
    return "";
  }
  return ` (${fields.slice(0, 3).join(", ")}${fields.length > 3 ? ", ..." : ""})`;
}

export function designRestoreOperations(
  current: DesignDocumentResult["document"],
  snapshot: DesignDocumentResult["document"],
): DesignPatchOperation[] {
  const operations: DesignPatchOperation[] = [];
  for (const node of Object.values(current.nodes)) {
    if (!snapshot.nodes[node.id]) {
      operations.push({ op: "delete_node", nodeId: node.id, recursive: true });
    }
  }
  for (const rootId of snapshot.rootIds) {
    appendRestoreNode(snapshot, current, rootId, null, operations);
  }
  if (!jsonEqual(current.variables, snapshot.variables)) {
    operations.push({ op: "set_variables", variables: snapshot.variables, replace: true });
  }
  return operations;
}

export function appendRestoreNode(
  snapshot: DesignDocumentResult["document"],
  current: DesignDocumentResult["document"],
  nodeId: string,
  parentId: string | null,
  operations: DesignPatchOperation[],
): void {
  const snapshotNode = snapshot.nodes[nodeId];
  if (!snapshotNode) {
    return;
  }
  const currentNode = current.nodes[nodeId];
  if (!currentNode) {
    operations.push({ op: "insert_node", parentId, node: { ...snapshotNode, parentId } });
  } else if (currentNode !== snapshotNode || (snapshotNode.parentId ?? null) !== parentId) {
    // Snapshots share structure with the live document, so untouched nodes hit
    // the identity check above and never pay for a JSON comparison.
    const restoredNode = { ...snapshotNode, parentId };
    if (!jsonEqual(currentNode, restoredNode)) {
      operations.push({ op: "update_node", nodeId, patch: restoredNode });
    }
  }
  for (const childId of snapshotNode.childIds ?? []) {
    appendRestoreNode(snapshot, current, childId, nodeId, operations);
  }
}

export function jsonEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

export function cloneDesignSubtree(
  nodes: Record<string, RoderDesignNode>,
  source: RoderDesignNode,
  parentId: string | null,
  options: { rootPatch?: Partial<RoderDesignNode> } = {},
): { rootId: string; operations: Parameters<typeof roderIpc.patchDesign>[2] } {
  const operations: Parameters<typeof roderIpc.patchDesign>[2] = [];

  function cloneNode(node: RoderDesignNode, nextParentId: string | null, isRoot: boolean): string {
    const nextId = crypto.randomUUID();
    const nextNode: RoderDesignNode = {
      ...node,
      ...(isRoot ? options.rootPatch : null),
      id: nextId,
      name: isRoot ? String(options.rootPatch?.name ?? `${node.name} Copy`) : node.name,
      parentId: nextParentId,
      childIds: [],
      x: Number(node.x ?? 0) + (isRoot ? GRID_SIZE : 0),
      y: Number(node.y ?? 0) + (isRoot ? GRID_SIZE : 0),
    };
    operations.push({ op: "insert_node", parentId: nextParentId, node: nextNode });
    (node.childIds ?? [])
      .map((childId) => nodes[childId])
      .filter((child): child is RoderDesignNode => Boolean(child))
      .forEach((child) => cloneNode(child, nextId, false));
    return nextId;
  }

  const rootId = cloneNode(source, parentId, true);
  return { rootId, operations };
}

export function designClipboardPayload(
  nodes: Record<string, RoderDesignNode>,
  source: RoderDesignNode,
): DesignClipboardPayload {
  const payloadNodes: Record<string, RoderDesignNode> = {};
  const visit = (node: RoderDesignNode): void => {
    payloadNodes[node.id] = { ...node, parentId: node.id === source.id ? null : (node.parentId ?? null) };
    for (const childId of node.childIds ?? []) {
      const child = nodes[childId];
      if (child) {
        visit(child);
      }
    }
  };
  visit(source);
  return { kind: "roder-design-node", version: 1, rootId: source.id, nodes: payloadNodes };
}

export function parseDesignClipboardPayload(text: string): DesignClipboardPayload | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || parsed.kind !== "roder-design-node" || parsed.version !== 1) {
      return null;
    }
    if (typeof parsed.rootId !== "string" || !isRecord(parsed.nodes)) {
      return null;
    }
    const nodes: Record<string, RoderDesignNode> = {};
    for (const [id, value] of Object.entries(parsed.nodes)) {
      if (!isRecord(value) || typeof value.id !== "string" || typeof value.type !== "string") {
        return null;
      }
      nodes[id] = value as RoderDesignNode;
    }
    return { kind: "roder-design-node", version: 1, rootId: parsed.rootId, nodes };
  } catch {
    return null;
  }
}

export function canMakeComponent(node: RoderDesignNode): boolean {
  return (
    node.type === "frame" ||
    node.type === "group" ||
    node.type === "rectangle" ||
    node.type === "text" ||
    node.type === "image" ||
    node.type === "prompt"
  );
}

export function canGroupNode(document: DesignDocumentResult["document"], node: RoderDesignNode): boolean {
  const parent = node.parentId ? document.nodes[node.parentId] : null;
  return Boolean(
    parent &&
    canContainChildren(parent) &&
    node.type !== "group" &&
    node.type !== "component" &&
    node.type !== "instance",
  );
}

export function canUngroupNode(document: DesignDocumentResult["document"], node: RoderDesignNode): boolean {
  return (
    node.type === "group" && Boolean(node.parentId && document.nodes[node.parentId]) && (node.childIds?.length ?? 0) > 0
  );
}

export function designGroupForNode(node: RoderDesignNode, parentId: string): RoderDesignNode {
  const rect = nodeRect(node);
  return {
    id: crypto.randomUUID(),
    type: "group",
    name: `Group ${node.name}`,
    parentId,
    childIds: [],
    x: rect.x,
    y: rect.y,
    width: Math.max(1, rect.width),
    height: Math.max(1, rect.height),
    visible: true,
    locked: false,
    fill: { kind: "color", value: "transparent" },
    stroke: { kind: "color", value: "#94a3b8", width: 1 },
    source: { groupedFrom: node.id },
  };
}

export function replaceChildId(childIds: string[], targetId: string, replacement: string | string[]): string[] {
  const replacements = Array.isArray(replacement) ? replacement : [replacement];
  const next: string[] = [];
  let replaced = false;
  for (const childId of childIds) {
    if (childId === targetId) {
      next.push(...replacements);
      replaced = true;
    } else {
      next.push(childId);
    }
  }
  if (!replaced) {
    next.push(...replacements);
  }
  return uniqueStrings(next);
}
