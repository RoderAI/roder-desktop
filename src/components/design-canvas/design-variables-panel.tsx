import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { RoderDesignNode } from "@/types/roder";
import {
  clampFontSize,
  clampFontWeight,
  clampSpacing,
  safeVariableName,
  strokeWidth,
  textAlign,
  textAlignValue,
  textFontSize,
  textFontWeight,
  type TextAlign,
  type TypographyToken,
  variableColor,
  variableSpacing,
  variableTypography,
} from "./design-canvas-helpers";
import { InspectorSegmented } from "./design-inspector-controls";

export function DesignVariablesPanel({
  onApplyToSelected,
  onScanWorkspaceTheme,
  onUpdateVariables,
  selectedNode,
  variables,
}: {
  variables: Record<string, unknown>;
  selectedNode: RoderDesignNode | null;
  onApplyToSelected: (patch: Partial<RoderDesignNode>) => Promise<void>;
  onScanWorkspaceTheme: () => Promise<void>;
  onUpdateVariables: (variables: Record<string, unknown>) => Promise<void>;
}): React.JSX.Element {
  const colorVariables = Object.entries(variables)
    .map(([name, value]) => ({ name, color: variableColor(value) }))
    .filter((entry): entry is { name: string; color: string } => Boolean(entry.color));
  const spacingVariables = Object.entries(variables)
    .map(([name, value]) => ({ name, spacing: variableSpacing(value) }))
    .filter((entry): entry is { name: string; spacing: number } => typeof entry.spacing === "number");
  const typographyVariables = Object.entries(variables)
    .map(([name, value]) => ({ name, typography: variableTypography(value) }))
    .filter((entry): entry is { name: string; typography: TypographyToken } => Boolean(entry.typography));
  const [name, setName] = useState("");
  const [color, setColor] = useState("#18181b");
  const [spacing, setSpacing] = useState("16");
  const [typographySize, setTypographySize] = useState("16");
  const [typographyWeight, setTypographyWeight] = useState("500");
  const [typographyAlign, setTypographyAlign] = useState<TextAlign>("left");
  const [tokenKind, setTokenKind] = useState<"color" | "spacing" | "typography">("color");
  const canApply = Boolean(selectedNode);
  const selectedFill = selectedNode ? variableColor(selectedNode.fill) : null;
  const selectedStroke = selectedNode ? variableColor(selectedNode.stroke) : null;

  async function saveVariable(): Promise<void> {
    const tokenName = safeVariableName(name);
    if (!tokenName) {
      return;
    }
    if (tokenKind === "spacing") {
      await onUpdateVariables({ [tokenName]: { kind: "spacing", value: clampSpacing(Number(spacing)) } });
    } else if (tokenKind === "typography") {
      await onUpdateVariables({
        [tokenName]: {
          kind: "typography",
          fontSize: clampFontSize(Number(typographySize)),
          fontWeight: clampFontWeight(Number(typographyWeight)),
          textAlign: typographyAlign,
        },
      });
    } else {
      await onUpdateVariables({ [tokenName]: { kind: "color", value: color } });
    }
    setName("");
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div>
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="text-sm font-semibold text-muted-foreground">Design tokens</div>
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-background hover:text-foreground"
            onClick={() => void onScanWorkspaceTheme()}
          >
            Scan theme
          </button>
        </div>
        <div className="px-1 text-xs text-muted-foreground/80">
          Color, spacing, and type variables shared with agents. Scan reads common Tailwind/CSS theme files.
        </div>
      </div>
      {colorVariables.length === 0 ? (
        <div className="rounded-md bg-background/70 px-2 py-1 text-sm text-muted-foreground">No color tokens yet.</div>
      ) : (
        <div className="flex flex-col gap-1">
          {colorVariables.map((variable) => (
            <div key={variable.name} className="flex items-center gap-2 rounded-md bg-background/70 px-2 py-1">
              <span
                className="size-4 shrink-0 rounded border border-border"
                style={{ backgroundColor: variable.color }}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{variable.name}</span>
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                disabled={!canApply}
                onClick={() => void onApplyToSelected({ fill: { kind: "color", value: variable.color } })}
              >
                Fill
              </button>
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                disabled={!canApply}
                onClick={() =>
                  void onApplyToSelected({
                    stroke: {
                      kind: "color",
                      value: variable.color,
                      width: selectedNode ? strokeWidth(selectedNode.stroke) : 2,
                    },
                  })
                }
              >
                Stroke
              </button>
            </div>
          ))}
        </div>
      )}
      {spacingVariables.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground/80">Spacing</div>
          {spacingVariables.map((variable) => (
            <div key={variable.name} className="flex items-center gap-2 rounded-md bg-background/70 px-2 py-1">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                {variable.name}
                <span className="ml-1 font-normal text-muted-foreground">{variable.spacing}px</span>
              </span>
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                disabled={!canApply}
                onClick={() => void onApplyToSelected({ width: variable.spacing })}
              >
                W
              </button>
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                disabled={!canApply}
                onClick={() => void onApplyToSelected({ height: variable.spacing })}
              >
                H
              </button>
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                disabled={!canApply}
                onClick={() => void onApplyToSelected({ x: variable.spacing, y: variable.spacing })}
              >
                XY
              </button>
            </div>
          ))}
        </div>
      )}
      {typographyVariables.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground/80">Typography</div>
          {typographyVariables.map((variable) => (
            <div key={variable.name} className="flex items-center gap-2 rounded-md bg-background/70 px-2 py-1">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                {variable.name}
                <span className="ml-1 font-normal text-muted-foreground">
                  {variable.typography.fontSize}px/{variable.typography.fontWeight} {variable.typography.textAlign}
                </span>
              </span>
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                disabled={!canApply || selectedNode?.type !== "text"}
                onClick={() =>
                  void onApplyToSelected({
                    fontSize: variable.typography.fontSize,
                    fontWeight: variable.typography.fontWeight,
                    textAlign: variable.typography.textAlign,
                  })
                }
              >
                Apply
              </button>
            </div>
          ))}
        </div>
      )}
      <InspectorSegmented
        label="Token type"
        value={tokenKind}
        options={[
          { label: "Color", value: "color" },
          { label: "Space", value: "spacing" },
          { label: "Type", value: "typography" },
        ]}
        onCommit={(nextKind) => {
          setTokenKind(nextKind);
          return Promise.resolve();
        }}
      />
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <input
          value={name}
          aria-label="Token name"
          placeholder="brand.primary"
          className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              void saveVariable();
            }
          }}
        />
        {tokenKind === "color" ? (
          <input
            type="color"
            value={color}
            aria-label="Token color"
            className="h-8 w-10 rounded-md border border-input bg-background p-1"
            onChange={(event) => setColor(event.currentTarget.value)}
          />
        ) : tokenKind === "spacing" ? (
          <input
            type="number"
            min="0"
            max="4096"
            value={spacing}
            aria-label="Token spacing"
            className="h-8 w-16 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
            onChange={(event) => setSpacing(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                void saveVariable();
              }
            }}
          />
        ) : (
          <input
            type="number"
            min="8"
            max="144"
            value={typographySize}
            aria-label="Token typography size"
            className="h-8 w-16 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
            onChange={(event) => setTypographySize(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                void saveVariable();
              }
            }}
          />
        )}
      </div>
      {tokenKind === "typography" && (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input
            type="number"
            min="100"
            max="900"
            step="100"
            value={typographyWeight}
            aria-label="Token typography weight"
            className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
            onChange={(event) => setTypographyWeight(event.currentTarget.value)}
          />
          <select
            value={typographyAlign}
            aria-label="Token typography align"
            className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
            onChange={(event) => setTypographyAlign(textAlignValue(event.currentTarget.value))}
          >
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </div>
      )}
      {selectedNode && tokenKind === "spacing" && (
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            className="rounded-md bg-background/70 px-2 py-1 text-xs text-muted-foreground hover:bg-background hover:text-foreground"
            onClick={() => setSpacing(String(Math.round(Number(selectedNode.width ?? 0))))}
          >
            Use selected W
          </button>
          <button
            type="button"
            className="rounded-md bg-background/70 px-2 py-1 text-xs text-muted-foreground hover:bg-background hover:text-foreground"
            onClick={() => setSpacing(String(Math.round(Number(selectedNode.height ?? 0))))}
          >
            Use selected H
          </button>
        </div>
      )}
      {selectedNode?.type === "text" && tokenKind === "typography" && (
        <button
          type="button"
          className="rounded-md bg-background/70 px-2 py-1 text-xs text-muted-foreground hover:bg-background hover:text-foreground"
          onClick={() => {
            setTypographySize(String(textFontSize(selectedNode)));
            setTypographyWeight(String(textFontWeight(selectedNode)));
            setTypographyAlign(textAlign(selectedNode));
          }}
        >
          Use selected text style
        </button>
      )}
      {(selectedFill || selectedStroke) && (
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            className="rounded-md bg-background/70 px-2 py-1 text-xs text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"
            disabled={!selectedFill}
            onClick={() => selectedFill && setColor(selectedFill)}
          >
            Use selected fill
          </button>
          <button
            type="button"
            className="rounded-md bg-background/70 px-2 py-1 text-xs text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"
            disabled={!selectedStroke}
            onClick={() => selectedStroke && setColor(selectedStroke)}
          >
            Use selected stroke
          </button>
        </div>
      )}
      <Button type="button" size="sm" onClick={() => void saveVariable()} disabled={!safeVariableName(name)}>
        Save token
      </Button>
    </section>
  );
}
