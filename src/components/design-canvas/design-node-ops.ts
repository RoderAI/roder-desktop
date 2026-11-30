import type { DesignDocumentResult, DesignPatchOperation, RoderDesignNode } from "@/types/roder";
import type { ChildArrangeMode, ChildLayerMode, LayerOrderMode } from "./design-canvas-types";
import { canContainChildren, nodeRect, unionBounds } from "./design-viewport";

export function canArrangeChildren(
  document: DesignDocumentResult["document"],
  container: RoderDesignNode,
  mode: ChildArrangeMode,
): boolean {
  if (!canContainChildren(container)) {
    return false;
  }
  const children = arrangeableChildren(document, container);
  return mode === "space-x" || mode === "space-y" ? children.length >= 3 : children.length >= 2;
}

export function canReorderLayer(document: DesignDocumentResult["document"], node: RoderDesignNode): boolean {
  if (!node.parentId) {
    return false;
  }
  const siblings = siblingLayerIds(document, node);
  return siblings.length > 1 && siblings.includes(node.id);
}

export function siblingLayerIds(document: DesignDocumentResult["document"], node: RoderDesignNode): string[] {
  if (node.parentId) {
    const parent = document.nodes[node.parentId];
    return parent?.childIds?.filter((id) => Boolean(document.nodes[id])) ?? [];
  }
  return document.rootIds.filter((id) => Boolean(document.nodes[id]));
}

export function layerOrderOperation(
  document: DesignDocumentResult["document"],
  node: RoderDesignNode,
  mode: LayerOrderMode,
): DesignPatchOperation | null {
  const siblings = siblingLayerIds(document, node);
  const index = siblings.indexOf(node.id);
  if (index < 0 || siblings.length < 2) {
    return null;
  }
  const nextIndex =
    mode === "front"
      ? siblings.length - 1
      : mode === "back"
        ? 0
        : mode === "forward"
          ? Math.min(siblings.length - 1, index + 1)
          : Math.max(0, index - 1);
  if (nextIndex === index) {
    return null;
  }
  const next = [...siblings];
  const [id] = next.splice(index, 1);
  next.splice(nextIndex, 0, id);
  return { op: "reorder_node", nodeId: node.id, index: nextIndex };
}

export function layerOrderModeLabel(mode: LayerOrderMode): string {
  switch (mode) {
    case "front":
      return "Bring to front";
    case "forward":
      return "Bring forward";
    case "backward":
      return "Send backward";
    case "back":
      return "Send to back";
  }
}

export function arrangeableChildren(
  document: DesignDocumentResult["document"],
  container: RoderDesignNode,
): RoderDesignNode[] {
  return (container.childIds ?? [])
    .map((id) => document.nodes[id])
    .filter((child): child is RoderDesignNode => Boolean(child) && child.visible !== false && child.locked !== true);
}

export function arrangeChildOperations(
  document: DesignDocumentResult["document"],
  container: RoderDesignNode,
  mode: ChildArrangeMode,
): DesignPatchOperation[] {
  const children = arrangeableChildren(document, container);
  if (children.length < 2) {
    return [];
  }
  const containerRect = nodeRect(container);
  const childRects = children.map((child) => ({ child, rect: nodeRect(child) }));
  const bounds = unionBounds(childRects.map(({ rect }) => rect));
  if (!bounds) {
    return [];
  }
  const sortedByX = mode === "space-x" ? [...childRects].sort((a, b) => a.rect.x - b.rect.x) : [];
  const sortedByY = mode === "space-y" ? [...childRects].sort((a, b) => a.rect.y - b.rect.y) : [];
  const operations: DesignPatchOperation[] = [];
  for (const { child, rect } of childRects) {
    const patch: Partial<RoderDesignNode> = {};
    if (mode === "left") {
      patch.x = 0;
    } else if (mode === "center") {
      patch.x = Math.round((containerRect.width - rect.width) / 2);
    } else if (mode === "right") {
      patch.x = Math.round(containerRect.width - rect.width);
    } else if (mode === "top") {
      patch.y = 0;
    } else if (mode === "middle") {
      patch.y = Math.round((containerRect.height - rect.height) / 2);
    } else if (mode === "bottom") {
      patch.y = Math.round(containerRect.height - rect.height);
    } else if (mode === "space-x") {
      const index = sortedByX.findIndex((entry) => entry.child.id === child.id);
      const totalWidth = sortedByX.reduce((sum, entry) => sum + entry.rect.width, 0);
      const gap = (containerRect.width - totalWidth) / Math.max(1, sortedByX.length - 1);
      patch.x = Math.round(sortedByX.slice(0, index).reduce((sum, entry) => sum + entry.rect.width + gap, 0));
    } else if (mode === "space-y") {
      const index = sortedByY.findIndex((entry) => entry.child.id === child.id);
      const totalHeight = sortedByY.reduce((sum, entry) => sum + entry.rect.height, 0);
      const gap = (containerRect.height - totalHeight) / Math.max(1, sortedByY.length - 1);
      patch.y = Math.round(sortedByY.slice(0, index).reduce((sum, entry) => sum + entry.rect.height + gap, 0));
    }
    const nextX = patch.x ?? rect.x;
    const nextY = patch.y ?? rect.y;
    if (nextX !== rect.x || nextY !== rect.y) {
      operations.push({ op: "update_node", nodeId: child.id, patch });
    }
  }
  return operations;
}

export function arrangeModeLabel(mode: ChildArrangeMode): string {
  switch (mode) {
    case "left":
      return "Align left";
    case "center":
      return "Align center";
    case "right":
      return "Align right";
    case "top":
      return "Align top";
    case "middle":
      return "Align middle";
    case "bottom":
      return "Align bottom";
    case "space-x":
      return "Distribute horizontally";
    case "space-y":
      return "Distribute vertically";
  }
}

export function canUpdateChildLayers(
  document: DesignDocumentResult["document"],
  container: RoderDesignNode,
  mode: ChildLayerMode,
): boolean {
  if (!canContainChildren(container)) {
    return false;
  }
  return childLayerOperations(document, container, mode).length > 0;
}

export function childLayerOperations(
  document: DesignDocumentResult["document"],
  container: RoderDesignNode,
  mode: ChildLayerMode,
): DesignPatchOperation[] {
  return (container.childIds ?? [])
    .map((id) => document.nodes[id])
    .filter((child): child is RoderDesignNode => Boolean(child))
    .flatMap((child): DesignPatchOperation[] => {
      if (mode === "show" && child.visible === false) {
        return [{ op: "update_node", nodeId: child.id, patch: { visible: true } }];
      }
      if (mode === "hide" && child.visible !== false) {
        return [{ op: "update_node", nodeId: child.id, patch: { visible: false } }];
      }
      if (mode === "lock" && child.locked !== true) {
        return [{ op: "update_node", nodeId: child.id, patch: { locked: true } }];
      }
      if (mode === "unlock" && child.locked === true) {
        return [{ op: "update_node", nodeId: child.id, patch: { locked: false } }];
      }
      return [];
    });
}

export function childLayerModeLabel(mode: ChildLayerMode): string {
  switch (mode) {
    case "show":
      return "Show child layers in";
    case "hide":
      return "Hide child layers in";
    case "lock":
      return "Lock child layers in";
    case "unlock":
      return "Unlock child layers in";
  }
}

export function nodeOpacity(node: RoderDesignNode): number {
  return clampOpacity(typeof node.opacity === "number" ? node.opacity : 1);
}

export function clampOpacity(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 1));
}

export function nodeRotation(node: RoderDesignNode): number {
  return normalizeRotation(typeof node.rotation === "number" ? node.rotation : 0);
}

export function normalizeRotation(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const normalized = value % 360;
  return Math.round(normalized < 0 ? normalized + 360 : normalized);
}

export function canEditCornerRadius(node: RoderDesignNode): boolean {
  return node.type !== "ellipse" && node.type !== "line" && node.type !== "text";
}

export function nodeCornerRadius(node: RoderDesignNode): number {
  if (!canEditCornerRadius(node)) {
    return 0;
  }
  return clampCornerRadius(typeof node.cornerRadius === "number" ? node.cornerRadius : 8);
}

export function clampCornerRadius(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.round(value));
}
