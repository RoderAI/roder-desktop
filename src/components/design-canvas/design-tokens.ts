import { roderIpc } from "@/lib/roder-ipc";
import type { DesignDocumentResult, RoderDesignNode } from "@/types/roder";
import { THEME_SCAN_FILES, type ThemeScanResult } from "./design-canvas-types";
import { decodeBase64Text } from "./design-canvas-utils";
import { safeVariableName } from "./design-node-style";

export function exportableRootFrames(document: DesignDocumentResult["document"]): RoderDesignNode[] {
  return document.rootIds
    .map((id) => document.nodes[id])
    .filter(
      (node): node is RoderDesignNode =>
        Boolean(node) &&
        node.visible !== false &&
        (node.type === "frame" || node.type === "component" || node.type === "instance"),
    );
}

export function safeAttachmentName(name: string): string {
  const normalized = name
    .trim()
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || "design-node";
}

export async function scanDesignTokensFromWorkspace(workspaceRootPath: string): Promise<ThemeScanResult> {
  const variables: Record<string, unknown> = {};
  const sources: string[] = [];

  await Promise.all(
    THEME_SCAN_FILES.map(async (relativePath) => {
      const path = joinWorkspacePath(workspaceRootPath, relativePath);
      try {
        const file = await roderIpc.readFile(path);
        const text = decodeBase64Text(file.dataBase64);
        const nextVariables = extractThemeVariables(text);
        if (Object.keys(nextVariables).length === 0) {
          return;
        }
        Object.assign(variables, nextVariables);
        sources.push(relativePath);
      } catch {
        // Missing theme files are expected; scan only common locations.
      }
    }),
  );

  return { sources, variables };
}

export function joinWorkspacePath(root: string, relativePath: string): string {
  return `${root.replace(/\/+$/u, "")}/${relativePath.replace(/^\/+/, "")}`;
}

export function extractThemeVariables(source: string): Record<string, unknown> {
  const variables: Record<string, unknown> = {};
  extractCssCustomProperties(source, variables);
  extractTailwindObjectSection(source, "colors", (name, value) => {
    if (isColorTokenValue(value)) {
      variables[`theme.color.${name}`] = { kind: "color", value };
    }
  });
  extractTailwindObjectSection(source, "spacing", (name, value) => {
    const spacing = cssLengthToPx(value);
    if (spacing !== null) {
      variables[`theme.spacing.${name}`] = { kind: "spacing", value: spacing };
    }
  });
  extractTailwindObjectSection(source, "fontSize", (name, value) => {
    const fontSize = cssLengthToPx(value);
    if (fontSize !== null) {
      variables[`theme.type.${name}`] = { kind: "typography", fontSize, fontWeight: 500, textAlign: "left" };
    }
  });
  return variables;
}

export function extractCssCustomProperties(source: string, variables: Record<string, unknown>): void {
  const propertyRegex = /--([a-zA-Z0-9-_]+)\s*:\s*([^;}{]+);/gu;
  for (const match of source.matchAll(propertyRegex)) {
    const name = safeVariableName(`theme.${match[1]}`);
    const value = match[2]?.trim() ?? "";
    if (!name || value.includes("var(")) {
      continue;
    }
    if (isColorTokenValue(value)) {
      variables[name] = { kind: "color", value };
      continue;
    }
    const spacing = cssLengthToPx(value);
    if (spacing !== null) {
      variables[name] = { kind: "spacing", value: spacing };
    }
  }
}

export function extractTailwindObjectSection(
  source: string,
  section: string,
  onEntry: (name: string, value: string) => void,
): void {
  const sectionMatch = new RegExp(`${section}\\s*:\\s*\\{([\\s\\S]*?)\\n\\s*\\}`, "u").exec(source);
  if (!sectionMatch) {
    return;
  }
  const entryRegex = /["']?([a-zA-Z0-9-_./]+)["']?\s*:\s*["']([^"']+)["']/gu;
  for (const match of sectionMatch[1].matchAll(entryRegex)) {
    const name = safeVariableName(match[1] ?? "");
    const value = match[2]?.trim() ?? "";
    if (name && value) {
      onEntry(name, value);
    }
  }
}

export function isColorTokenValue(value: string): boolean {
  return (
    /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(value) ||
    /^rgba?\(/iu.test(value) ||
    /^hsla?\(/iu.test(value) ||
    /^oklch\(/iu.test(value)
  );
}

export function cssLengthToPx(value: string): number | null {
  const trimmed = value.trim();
  const match = /^(-?\d+(?:\.\d+)?)(px|rem|em)?$/u.exec(trimmed);
  if (!match) {
    return null;
  }
  const numeric = Number(match[1]);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  const unit = match[2] ?? "px";
  return Math.round((unit === "rem" || unit === "em" ? numeric * 16 : numeric) * 100) / 100;
}
