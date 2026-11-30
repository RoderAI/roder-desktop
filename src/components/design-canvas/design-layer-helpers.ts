import type { RoderDesignNode } from "@/types/roder";
import { importedSourceLabel, templateSourceLabel } from "./design-patch-helpers";
import { colorValue } from "./design-node-style";

export function normalizeLayerQuery(value: string): string {
  return value.trim().toLowerCase();
}

export function matchingLayerIds(
  nodes: Record<string, RoderDesignNode>,
  rootIds: string[],
  query: string,
): Set<string> {
  const matches = new Set<string>();
  const visit = (nodeId: string): boolean => {
    const node = nodes[nodeId];
    if (!node) {
      return false;
    }
    const directMatch = layerNodeMatches(node, query);
    const childMatch = (node.childIds ?? []).some((childId) => visit(childId));
    if (directMatch || childMatch) {
      matches.add(node.id);
      return true;
    }
    return false;
  };
  for (const id of rootIds) {
    visit(id);
  }
  return matches;
}

export function firstMatchingLayerId(
  nodes: Record<string, RoderDesignNode>,
  rootIds: string[],
  query: string,
): string | null {
  const visit = (nodeId: string): string | null => {
    const node = nodes[nodeId];
    if (!node) {
      return null;
    }
    if (layerNodeMatches(node, query)) {
      return node.id;
    }
    for (const childId of node.childIds ?? []) {
      const match = visit(childId);
      if (match) {
        return match;
      }
    }
    return null;
  };
  for (const id of rootIds) {
    const match = visit(id);
    if (match) {
      return match;
    }
  }
  return null;
}

export function layerNodeMatches(node: RoderDesignNode, query: string): boolean {
  if (!query) {
    return true;
  }
  const haystack = [
    node.id,
    node.name,
    node.type,
    typeof node.content === "string" ? node.content : null,
    typeof node.prompt === "string" ? node.prompt : null,
    typeof node.componentId === "string" ? node.componentId : null,
    typeof node.sourceComponentId === "string" ? node.sourceComponentId : null,
    colorValue(node.fill),
    colorValue(node.stroke),
    importedSourceLabel(node),
    templateSourceLabel(node),
  ]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

export function componentIdForNode(node: RoderDesignNode): string {
  const existing = typeof node.componentId === "string" && node.componentId ? node.componentId : null;
  return existing ?? `component:${node.id}`;
}

export function componentBadgeLabel(node: RoderDesignNode): string {
  if (node.type === "instance") {
    const overrideCount = instanceOverrideFields(node).length;
    return overrideCount > 0 ? `Instance · ${overrideCount}` : "Instance";
  }
  return "Component";
}

export function instanceOverrideFields(node: RoderDesignNode): string[] {
  if (!Array.isArray(node.overrides)) {
    return [];
  }
  return node.overrides.filter((field): field is string => typeof field === "string" && field.length > 0).sort();
}

export function patchWithInstanceOverrides(
  node: RoderDesignNode,
  patch: Partial<RoderDesignNode>,
): Partial<RoderDesignNode> {
  if (node.type !== "instance") {
    return patch;
  }
  const overrideFields = Object.keys(patch).filter(isInstanceOverrideField);
  if (overrideFields.length === 0) {
    return patch;
  }
  return {
    ...patch,
    overrides: Array.from(new Set([...instanceOverrideFields(node), ...overrideFields])).sort(),
  };
}

export function isInstanceOverrideField(field: string): boolean {
  return ![
    "id",
    "type",
    "name",
    "parentId",
    "childIds",
    "componentId",
    "sourceComponentId",
    "reusable",
    "overrides",
  ].includes(field);
}
