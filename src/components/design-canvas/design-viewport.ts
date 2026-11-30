import type { DesignDocumentResult, RoderDesignNode } from "@/types/roder";
import type { DesignViewport, InsertKind, NodeDraft } from "./design-canvas-types";
import { GRID_SIZE } from "./design-canvas-utils";

export function nodeRect(node: RoderDesignNode): NodeDraft {
  return {
    x: Number(node.x ?? 0),
    y: Number(node.y ?? 0),
    width: Number(node.width ?? 320),
    height: Number(node.height ?? 180),
  };
}

export function nodeAbsoluteBounds(document: DesignDocumentResult["document"], node: RoderDesignNode): NodeDraft {
  const rect = nodeRect(node);
  let x = rect.x;
  let y = rect.y;
  let parentId = node.parentId ?? null;
  const seen = new Set<string>([node.id]);
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = document.nodes[parentId];
    if (!parent) {
      break;
    }
    const parentRect = nodeRect(parent);
    x += parentRect.x;
    y += parentRect.y;
    parentId = parent.parentId ?? null;
  }
  return { ...rect, x, y };
}

export function nodeMeasurements(
  document: DesignDocumentResult["document"],
  node: RoderDesignNode,
  rect: NodeDraft,
): { sizeLabel: string; spacingLabel: string | null } {
  const sizeLabel = `${Math.round(rect.width)} x ${Math.round(rect.height)}`;
  const parent = node.parentId ? document.nodes[node.parentId] : null;
  if (!parent) {
    return { sizeLabel, spacingLabel: null };
  }
  const parentRect = nodeRect(parent);
  const left = Math.round(rect.x);
  const top = Math.round(rect.y);
  const right = Math.round(parentRect.width - rect.x - rect.width);
  const bottom = Math.round(parentRect.height - rect.y - rect.height);
  return {
    sizeLabel,
    spacingLabel: `L${left} T${top} R${right} B${bottom}`,
  };
}

export function documentBounds(document: DesignDocumentResult["document"]): NodeDraft | null {
  const roots = document.rootIds
    .map((id) => document.nodes[id])
    .filter((node): node is RoderDesignNode => Boolean(node));
  const candidates = roots.length > 0 ? roots : Object.values(document.nodes).filter((node) => !node.parentId);
  return unionBounds(candidates.map((node) => nodeAbsoluteBounds(document, node)));
}

export function miniMapModel(
  document: DesignDocumentResult["document"],
  bounds: NodeDraft,
  viewport: DesignViewport,
): { bounds: NodeDraft; height: number; scale: number; viewport: NodeDraft; width: number } {
  const width = 176;
  const height = Math.max(96, Math.min(140, Math.round((width * bounds.height) / Math.max(bounds.width, 1))));
  const scale = Math.min(width / Math.max(bounds.width, 1), height / Math.max(bounds.height, 1));
  return {
    bounds,
    height,
    scale,
    viewport: miniMapViewportRect(document, bounds, scale, viewport, width, height),
    width,
  };
}

export function miniMapNodeRect(
  document: DesignDocumentResult["document"],
  node: RoderDesignNode,
  model: { bounds: NodeDraft; scale: number },
): NodeDraft {
  const rect = nodeAbsoluteBounds(document, node);
  return {
    x: Math.round((rect.x - model.bounds.x) * model.scale),
    y: Math.round((rect.y - model.bounds.y) * model.scale),
    width: Math.max(3, Math.round(rect.width * model.scale)),
    height: Math.max(3, Math.round(rect.height * model.scale)),
  };
}

export function miniMapCanvasPoint(
  model: { bounds: NodeDraft; scale: number },
  x: number,
  y: number,
): { x: number; y: number } {
  const scale = Math.max(model.scale, 0.001);
  return {
    x: model.bounds.x + x / scale,
    y: model.bounds.y + y / scale,
  };
}

export function miniMapViewportRect(
  document: DesignDocumentResult["document"],
  bounds: NodeDraft,
  scale: number,
  viewport: DesignViewport,
  width: number,
  height: number,
): NodeDraft {
  const canvasBounds = documentBounds(document) ?? bounds;
  const visible = {
    x: -viewport.x / Math.max(viewport.zoom, 0.01),
    y: -viewport.y / Math.max(viewport.zoom, 0.01),
    width: 720 / Math.max(viewport.zoom, 0.01),
    height: 520 / Math.max(viewport.zoom, 0.01),
  };
  const rect = {
    x: Math.round((visible.x - canvasBounds.x) * scale),
    y: Math.round((visible.y - canvasBounds.y) * scale),
    width: Math.max(8, Math.round(visible.width * scale)),
    height: Math.max(8, Math.round(visible.height * scale)),
  };
  return {
    x: Math.max(0, Math.min(width - 8, rect.x)),
    y: Math.max(0, Math.min(height - 8, rect.y)),
    width: Math.max(8, Math.min(width, rect.width)),
    height: Math.max(8, Math.min(height, rect.height)),
  };
}

export function unionBounds(bounds: NodeDraft[]): NodeDraft | null {
  if (bounds.length === 0) {
    return null;
  }
  const minX = Math.min(...bounds.map((bound) => bound.x));
  const minY = Math.min(...bounds.map((bound) => bound.y));
  const maxX = Math.max(...bounds.map((bound) => bound.x + bound.width));
  const maxY = Math.max(...bounds.map((bound) => bound.y + bound.height));
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

export function stagePoint(
  event: React.PointerEvent<HTMLDivElement>,
  zoom: number,
  snapToGrid: boolean,
): { x: number; y: number } {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: snapValue((event.clientX - bounds.left) / zoom, snapToGrid),
    y: snapValue((event.clientY - bounds.top) / zoom, snapToGrid),
  };
}

export function viewportPoint(
  event: React.PointerEvent<HTMLDivElement>,
  viewport: DesignViewport,
): { x: number; y: number } {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: Math.round((event.clientX - bounds.left - viewport.x) / viewport.zoom),
    y: Math.round((event.clientY - bounds.top - viewport.y) / viewport.zoom),
  };
}

export function rulerTicks(
  offset: number,
  zoom: number,
  minPosition: number,
  maxPosition: number,
  step: number,
): Array<{ position: number; value: number }> {
  const visibleStart = Math.floor((minPosition - offset) / zoom / step) * step;
  const visibleEnd = Math.ceil((maxPosition - offset) / zoom / step) * step;
  const ticks: Array<{ position: number; value: number }> = [];
  for (let value = visibleStart; value <= visibleEnd; value += step) {
    const position = Math.round(offset + value * zoom);
    if (position >= minPosition - 40 && position <= maxPosition + 40) {
      ticks.push({ position, value });
    }
  }
  return ticks;
}

export function snapRect(rect: NodeDraft, snapToGrid: boolean): NodeDraft {
  if (!snapToGrid) {
    return rect;
  }
  return {
    x: snapValue(rect.x, true),
    y: snapValue(rect.y, true),
    width: snapValue(rect.width, true),
    height: snapValue(rect.height, true),
  };
}

export function snapValue(value: number, snapToGrid: boolean): number {
  return snapToGrid ? Math.round(value / GRID_SIZE) * GRID_SIZE : Math.round(value);
}

export function normalizedRect(startX: number, startY: number, currentX: number, currentY: number): NodeDraft {
  return {
    x: Math.min(startX, currentX),
    y: Math.min(startY, currentY),
    width: Math.max(1, Math.abs(currentX - startX)),
    height: Math.max(1, Math.abs(currentY - startY)),
  };
}

export function arrowKeyNudge(key: string, delta: number): { x: number; y: number } | null {
  switch (key) {
    case "ArrowLeft":
      return { x: -delta, y: 0 };
    case "ArrowRight":
      return { x: delta, y: 0 };
    case "ArrowUp":
      return { x: 0, y: -delta };
    case "ArrowDown":
      return { x: 0, y: delta };
    default:
      return null;
  }
}

export function insertKindForShortcut(key: string): InsertKind | null | undefined {
  switch (key) {
    case "r":
      return "rectangle";
    case "o":
      return "ellipse";
    case "l":
      return "line";
    case "t":
      return "text";
    case "f":
      return "frame";
    case "i":
      return "image";
    case "p":
      return "prompt";
    default:
      return undefined;
  }
}

export function isTextEditingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLInputElement);
}

export function canContainChildren(node: RoderDesignNode): boolean {
  return node.type === "frame" || node.type === "group" || node.type === "component" || node.type === "instance";
}

export function nodeAncestry(nodes: Record<string, RoderDesignNode>, node: RoderDesignNode): RoderDesignNode[] {
  const ancestry: RoderDesignNode[] = [node];
  const seen = new Set<string>([node.id]);
  let parentId = node.parentId;
  while (parentId) {
    if (seen.has(parentId)) {
      break;
    }
    const parent = nodes[parentId];
    if (!parent) {
      break;
    }
    ancestry.unshift(parent);
    seen.add(parent.id);
    parentId = parent.parentId;
  }
  return ancestry;
}

export function breadcrumbNodeLabel(node: RoderDesignNode, selected: boolean): string {
  const name = node.name?.trim() || node.type || node.id;
  return selected ? `${name} · ${node.type}` : name;
}

export function clampZoom(value: number): number {
  return Math.min(2.5, Math.max(0.25, value));
}
