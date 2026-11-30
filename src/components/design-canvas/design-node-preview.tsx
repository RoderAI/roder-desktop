import { Circle, Copy, Frame, ImageIcon, Lock, MessageSquare, PenTool, Slash, Trash2, Unlock } from "lucide-react";
import { useState } from "react";
import { OWNER_HUES, STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import type { DesignDocumentResult, RoderDesignNode } from "@/types/roder";
import {
  arrowKeyNudge,
  colorValue,
  componentBadgeLabel,
  iconViewBox,
  nodeCornerRadius,
  nodeMeasurements,
  nodeOpacity,
  nodeRect,
  nodeRotation,
  pathData,
  pathViewBox,
  snapRect,
  snapValue,
  strokeWidth,
  textAlign,
  textFontSize,
  textFontWeight,
} from "./design-canvas-helpers";
import type { NodeInteraction } from "./design-canvas-types";
import { GRID_SIZE } from "./design-canvas-utils";

export function DesignNodePreview({
  document,
  node,
  onDeleteSelected,
  onDuplicateSelected,
  onFitSelected,
  onSelectNode,
  onRunPromptNode,
  onUpdateNodeLocal,
  onUpdateNode,
  selected,
  selectedId,
  snapToGrid,
  zoom,
}: {
  document: DesignDocumentResult["document"];
  node: RoderDesignNode;
  onDeleteSelected: () => Promise<void>;
  onDuplicateSelected: () => Promise<void>;
  onFitSelected: () => void;
  onSelectNode: (id: string) => void;
  onRunPromptNode: (node: RoderDesignNode) => Promise<void>;
  onUpdateNodeLocal: (nodeId: string, patch: Partial<RoderDesignNode>) => void;
  onUpdateNode: (nodeId: string, patch: Partial<RoderDesignNode>) => Promise<void>;
  selected: boolean;
  selectedId: string | null;
  snapToGrid: boolean;
  zoom: number;
}): React.JSX.Element {
  const visible = node.visible !== false;
  const locked = node.locked === true;
  const opacity = nodeOpacity(node);
  const fill =
    colorValue(node.fill) ??
    (node.type === "text" || node.type === "line" || node.type === "path" ? "transparent" : "#ffffff");
  const stroke = colorValue(node.stroke) ?? (node.type === "text" ? "transparent" : "#d4d4d8");
  const cornerRadius = nodeCornerRadius(node);
  const [interaction, setInteraction] = useState<NodeInteraction | null>(null);
  const rect = interaction?.draft ?? nodeRect(node);
  const measurements = selected ? nodeMeasurements(document, node, rect) : null;
  const childNodes = (node.childIds ?? [])
    .map((id) => document.nodes[id])
    .filter((child): child is RoderDesignNode => Boolean(child));

  function beginInteraction(event: React.PointerEvent<HTMLDivElement>, kind: NodeInteraction["kind"]): void {
    if (locked) {
      event.stopPropagation();
      onSelectNode(node.id);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onSelectNode(node.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    const original = nodeRect(node);
    setInteraction({
      kind,
      startClientX: event.clientX,
      startClientY: event.clientY,
      original,
      draft: original,
    });
  }

  function continueInteraction(event: React.PointerEvent<HTMLDivElement>): void {
    if (!interaction) {
      return;
    }
    const dx = (event.clientX - interaction.startClientX) / zoom;
    const dy = (event.clientY - interaction.startClientY) / zoom;
    const draft =
      interaction.kind === "move"
        ? snapRect(
            { ...interaction.original, x: interaction.original.x + dx, y: interaction.original.y + dy },
            snapToGrid,
          )
        : {
            ...interaction.original,
            width: Math.max(24, snapValue(interaction.original.width + dx, snapToGrid)),
            height: Math.max(24, snapValue(interaction.original.height + dy, snapToGrid)),
          };
    setInteraction({ ...interaction, draft });
  }

  function endInteraction(event: React.PointerEvent<HTMLDivElement>): void {
    if (!interaction) {
      return;
    }
    event.stopPropagation();
    const draft = interaction.draft;
    setInteraction(null);
    void onUpdateNode(node.id, {
      x: Math.round(draft.x),
      y: Math.round(draft.y),
      width: Math.round(draft.width),
      height: Math.round(draft.height),
    });
  }

  if (!visible) {
    return <></>;
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Select ${node.name}`}
      className={cn(
        "absolute flex flex-col overflow-visible rounded-lg text-left shadow-sm ring-1",
        selected ? "ring-2 ring-ring" : "ring-border/70",
        locked && "cursor-default opacity-80",
        (node.type === "line" || node.type === "path" || node.type === "icon") && "shadow-none ring-transparent",
        node.type === "text" && "items-start justify-start rounded-md p-2 shadow-none ring-transparent",
        node.type === "prompt" &&
          "overflow-hidden bg-tone-warning/10 text-tone-warning-fg shadow-md ring-tone-warning/40",
        node.type === "component" && "ring-tone-info/60",
        node.type === "instance" && "ring-owner-violet/60",
      )}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        backgroundColor: node.type === "prompt" ? undefined : fill,
        borderRadius: node.type === "ellipse" ? "9999px" : cornerRadius,
        opacity,
        transform: nodeRotation(node) ? `rotate(${nodeRotation(node)}deg)` : undefined,
        transformOrigin: "center",
      }}
      onClick={(event) => {
        event.stopPropagation();
        onSelectNode(node.id);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelectNode(node.id);
        }
      }}
      onPointerDown={(event) => beginInteraction(event, "move")}
      onPointerMove={continueInteraction}
      onPointerUp={endInteraction}
      onPointerCancel={() => setInteraction(null)}
    >
      {(node.type === "component" || node.type === "instance") && (
        <div
          className={cn(
            "pointer-events-none absolute left-2 top-2 z-10 rounded-md px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide shadow-sm ring-1 ring-inset",
            node.type === "component" ? STATUS_TONES.info.pill : OWNER_HUES.violet.badge,
          )}
        >
          {componentBadgeLabel(node)}
        </div>
      )}
      {selected && (
        <div className="absolute -top-10 left-0 z-20 flex items-center gap-1 rounded-xl bg-background/95 p-1 text-xs shadow-xl shadow-black/10 ring-1 ring-border/70 backdrop-blur">
          <StageActionButton label="Fit selected" onClick={onFitSelected}>
            Fit
          </StageActionButton>
          <StageActionButton label="Duplicate selected" onClick={onDuplicateSelected}>
            <Copy className="size-3.5" />
          </StageActionButton>
          <StageActionButton
            label={locked ? "Unlock selected" : "Lock selected"}
            onClick={() => onUpdateNode(node.id, { locked: !locked })}
          >
            {locked ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
          </StageActionButton>
          <StageActionButton label="Delete selected" destructive onClick={onDeleteSelected}>
            <Trash2 className="size-3.5" />
          </StageActionButton>
        </div>
      )}
      {measurements && (
        <div className="pointer-events-none absolute -bottom-7 left-0 z-20 rounded-md bg-foreground px-2 py-1 text-xs font-semibold tabular-nums text-background shadow-lg ring-1 ring-border/70">
          {measurements.sizeLabel}
          {measurements.spacingLabel ? (
            <span className="ml-2 text-background/70">{measurements.spacingLabel}</span>
          ) : null}
        </div>
      )}
      {node.type === "text" ? (
        <div
          className="min-h-full w-full cursor-text text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
          role="textbox"
          tabIndex={0}
          contentEditable
          suppressContentEditableWarning
          style={{
            color: fill,
            fontSize: textFontSize(node),
            fontWeight: textFontWeight(node),
            textAlign: textAlign(node),
          }}
          onPointerDown={(event) => {
            event.stopPropagation();
            onSelectNode(node.id);
          }}
          onBlur={(event) => {
            const content = event.currentTarget.textContent ?? "";
            onUpdateNodeLocal(node.id, { content });
            void onUpdateNode(node.id, { content });
          }}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
        >
          {String(node.content ?? node.name)}
        </div>
      ) : node.type === "prompt" ? (
        <div className="flex size-full flex-col text-tone-warning-fg">
          <div className="flex h-8 items-center gap-2 border-b border-tone-warning/30 bg-tone-warning/15 px-2 text-sm font-semibold">
            <MessageSquare className="size-3.5" />
            <span className="pointer-events-none min-w-0 flex-1 truncate">Prompt</span>
            <button
              type="button"
              className="rounded-md bg-background/85 px-2 py-0.5 text-xs font-semibold text-tone-warning-fg shadow-sm ring-1 ring-tone-warning/35 hover:bg-background"
              onClick={(event) => {
                event.stopPropagation();
                void onRunPromptNode(node);
              }}
            >
              Run
            </button>
          </div>
          <div
            className="min-h-0 flex-1 cursor-text overflow-auto p-2 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-tone-warning/40"
            role="textbox"
            tabIndex={0}
            contentEditable
            suppressContentEditableWarning
            onPointerDown={(event) => {
              event.stopPropagation();
              onSelectNode(node.id);
            }}
            onBlur={(event) => {
              const prompt = event.currentTarget.textContent ?? "";
              onUpdateNodeLocal(node.id, { prompt });
              void onUpdateNode(node.id, { prompt });
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
                void onRunPromptNode(node);
              }
            }}
          >
            {String(node.prompt ?? node.content ?? "Describe the design change for Roder...")}
          </div>
        </div>
      ) : node.type === "line" ? (
        <svg className="pointer-events-none size-full overflow-visible" aria-hidden>
          <line
            x1="0"
            y1="0"
            x2={Math.max(1, rect.width)}
            y2={Math.max(1, rect.height)}
            stroke={stroke}
            strokeWidth={strokeWidth(node.stroke)}
            strokeLinecap="round"
          />
        </svg>
      ) : node.type === "path" ? (
        <svg className="pointer-events-none size-full overflow-visible" viewBox={pathViewBox(node, rect)} aria-hidden>
          <path
            d={pathData(node, rect)}
            fill={fill === "transparent" ? "none" : fill}
            stroke={stroke}
            strokeWidth={strokeWidth(node.stroke)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : node.type === "icon" ? (
        <div className="pointer-events-none grid size-full place-items-center text-foreground">
          {typeof node.svg === "string" && node.svg.trim() ? (
            <svg className="size-full" viewBox={iconViewBox(node)} aria-label={node.name}>
              <path d={node.svg} fill={fill === "transparent" ? "currentColor" : fill} />
            </svg>
          ) : (
            <PenTool className="size-1/2" />
          )}
        </div>
      ) : node.type === "image" ? (
        <div className="pointer-events-none grid size-full place-items-center overflow-hidden rounded-lg bg-muted/40 text-sm text-muted-foreground">
          {typeof node.src === "string" && node.src ? (
            <img src={node.src} alt={node.name} className="size-full object-cover" />
          ) : (
            <div className="flex flex-col items-center gap-2">
              <ImageIcon className="size-8" />
              <span>{node.name}</span>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="pointer-events-none flex h-8 items-center gap-2 border-b border-border/70 bg-muted/30 px-2 text-sm font-medium text-muted-foreground">
            {node.type === "ellipse" ? (
              <Circle className="size-3.5" />
            ) : node.type === "prompt" ? (
              <MessageSquare className="size-3.5" />
            ) : node.type === "line" ? (
              <Slash className="size-3.5" />
            ) : node.type === "path" || node.type === "icon" ? (
              <PenTool className="size-3.5" />
            ) : (
              <Frame className="size-3.5" />
            )}
            <span className="truncate">{node.name}</span>
          </div>
          <div className="pointer-events-none grid flex-1 place-items-center text-sm font-normal text-muted-foreground">
            {node.type}
          </div>
        </>
      )}
      {childNodes.map((child) => (
        <DesignNodePreview
          document={document}
          key={child.id}
          node={child}
          onDeleteSelected={onDeleteSelected}
          onDuplicateSelected={onDuplicateSelected}
          onFitSelected={onFitSelected}
          onUpdateNodeLocal={onUpdateNodeLocal}
          onUpdateNode={onUpdateNode}
          onRunPromptNode={onRunPromptNode}
          selected={selectedId === child.id}
          selectedId={selectedId}
          snapToGrid={snapToGrid}
          zoom={zoom}
          onSelectNode={onSelectNode}
        />
      ))}
      {selected && locked && (
        <div className="pointer-events-none absolute right-1 top-1 rounded-md bg-background/90 p-1 text-muted-foreground shadow-sm ring-1 ring-border/70">
          <Lock className="size-3.5" />
        </div>
      )}
      {selected && !locked && (
        <div
          className="absolute -bottom-1.5 -right-1.5 size-3 cursor-se-resize rounded-sm bg-ring ring-2 ring-background"
          role="button"
          tabIndex={0}
          aria-label={`Resize ${node.name}`}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            const step = event.shiftKey ? GRID_SIZE : snapToGrid ? GRID_SIZE : 4;
            const nudge = arrowKeyNudge(event.key, step);
            if (nudge) {
              event.preventDefault();
              event.stopPropagation();
              void onUpdateNode(node.id, {
                width: Math.max(24, Math.round(rect.width + nudge.x)),
                height: Math.max(24, Math.round(rect.height + nudge.y)),
              });
            }
          }}
          onPointerDown={(event) => beginInteraction(event, "resize")}
        />
      )}
    </div>
  );
}

function StageActionButton({
  children,
  destructive,
  label,
  onClick,
}: {
  children: React.ReactNode;
  destructive?: boolean;
  label: string;
  onClick: () => Promise<void> | void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={cn(
        "grid min-h-7 min-w-7 place-items-center rounded-lg px-2 font-semibold text-muted-foreground hover:bg-accent hover:text-foreground",
        destructive && "hover:bg-destructive/10 hover:text-destructive",
      )}
      aria-label={label}
      title={label}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        void onClick();
      }}
    >
      {children}
    </button>
  );
}
