import type { RoderDesignNode } from "@/types/roder";
import type { NodeDraft } from "./design-canvas-types";

export function colorValue(value: unknown): string | null {
  if (typeof value === "string") {
    return value;
  }
  if (value && typeof value === "object" && "value" in value && typeof value.value === "string") {
    return value.value;
  }
  return null;
}

export function variableColor(value: unknown): string | null {
  const color = colorValue(value);
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : null;
}

export function variableSpacing(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return clampSpacing(value);
  }
  if (value && typeof value === "object" && "value" in value && typeof value.value === "number") {
    return clampSpacing(value.value);
  }
  return null;
}

export function clampSpacing(value: number): number {
  return Math.min(4096, Math.max(0, Math.round(Number.isFinite(value) ? value : 0)));
}

export function safeVariableName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, ".")
    .replace(/[^a-z0-9._-]/gi, "")
    .replace(/^\.+|\.+$/g, "");
}

export function strokeWidth(value: unknown): number {
  if (value && typeof value === "object" && "width" in value && typeof value.width === "number") {
    return value.width;
  }
  return 2;
}

export function pathData(node: RoderDesignNode, rect: NodeDraft): string {
  const data = typeof node.pathData === "string" ? node.pathData : typeof node.d === "string" ? node.d : "";
  return (
    data.trim() ||
    `M 0 ${Math.max(1, rect.height)} C ${rect.width / 3} 0, ${(rect.width * 2) / 3} 0, ${rect.width} ${Math.max(1, rect.height)}`
  );
}

export function pathViewBox(node: RoderDesignNode, rect: NodeDraft): string {
  return typeof node.viewBox === "string" && node.viewBox.trim()
    ? node.viewBox
    : `0 0 ${Math.max(1, rect.width)} ${Math.max(1, rect.height)}`;
}

export function iconViewBox(node: RoderDesignNode): string {
  return typeof node.viewBox === "string" && node.viewBox.trim() ? node.viewBox : "0 0 24 24";
}

export type TextAlign = "left" | "center" | "right";

export type TypographyToken = {
  fontSize: number;
  fontWeight: number;
  textAlign: TextAlign;
};

export function textFontSize(node: RoderDesignNode): number {
  return clampFontSize(typeof node.fontSize === "number" ? node.fontSize : 16);
}

export function clampFontSize(value: number): number {
  return Math.min(144, Math.max(8, Math.round(Number.isFinite(value) ? value : 16)));
}

export function textFontWeight(node: RoderDesignNode): number {
  return clampFontWeight(typeof node.fontWeight === "number" ? node.fontWeight : 500);
}

export function clampFontWeight(value: number): number {
  const normalized = Math.round((Number.isFinite(value) ? value : 500) / 100) * 100;
  return Math.min(900, Math.max(100, normalized));
}

export function textAlign(node: RoderDesignNode): TextAlign {
  return textAlignValue(node.textAlign);
}

export function textAlignValue(value: unknown): TextAlign {
  return value === "center" || value === "right" ? value : "left";
}

export function variableTypography(value: unknown): TypographyToken | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const fontSize = "fontSize" in value && typeof value.fontSize === "number" ? value.fontSize : null;
  const fontWeight = "fontWeight" in value && typeof value.fontWeight === "number" ? value.fontWeight : null;
  if (fontSize === null && fontWeight === null && !("textAlign" in value)) {
    return null;
  }
  return {
    fontSize: clampFontSize(fontSize ?? 16),
    fontWeight: clampFontWeight(fontWeight ?? 500),
    textAlign: "textAlign" in value ? textAlignValue(value.textAlign) : "left",
  };
}
