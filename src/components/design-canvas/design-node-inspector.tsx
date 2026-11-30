import { MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OWNER_HUES, STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import type { DesignDocumentResult, RoderDesignNode } from "@/types/roder";
import type { ChildArrangeMode, ChildLayerMode, LayerOrderMode } from "./design-canvas-types";
import {
  canArrangeChildren,
  canContainChildren,
  canEditCornerRadius,
  canGroupNode,
  canMakeComponent,
  canReorderLayer,
  canUngroupNode,
  canUpdateChildLayers,
  clampCornerRadius,
  clampFontSize,
  clampFontWeight,
  clampOpacity,
  colorValue,
  componentIdForNode,
  importedSourceLabel,
  instanceOverrideFields,
  layerOrderOperation,
  nodeCornerRadius,
  nodeOpacity,
  nodeRotation,
  normalizeRotation,
  strokeWidth,
  templateSourceLabel,
  textAlign,
  textFontSize,
  textFontWeight,
} from "./design-canvas-helpers";
import {
  ImageUploadInput,
  InspectorColor,
  InspectorInput,
  InspectorNumber,
  InspectorSegmented,
  InspectorTextarea,
  InspectorToggle,
} from "./design-inspector-controls";
import { DesignSelectionBreadcrumbs } from "./design-inspector-diagnostics";

export function DesignNodeInspector({
  document,
  selectedNode,
  onSelectNode,
  onUpdateSelectedNode,
  onSpawnScopedAgent,
  onMakeComponent,
  onInsertInstance,
  onDetachInstance,
  onArrangeChildren,
  onChildLayerMode,
  onGroupSelected,
  onUngroupSelected,
  onLayerOrder,
  onRunPromptNode,
}: {
  document: DesignDocumentResult["document"];
  selectedNode: RoderDesignNode;
  onSelectNode: (id: string) => void;
  onUpdateSelectedNode: (patch: Partial<RoderDesignNode>) => Promise<void>;
  onSpawnScopedAgent: () => Promise<void>;
  onMakeComponent: () => Promise<void>;
  onInsertInstance: () => Promise<void>;
  onDetachInstance: () => Promise<void>;
  onArrangeChildren: (mode: ChildArrangeMode) => Promise<void>;
  onChildLayerMode: (mode: ChildLayerMode) => Promise<void>;
  onGroupSelected: () => Promise<void>;
  onUngroupSelected: () => Promise<void>;
  onLayerOrder: (mode: LayerOrderMode) => Promise<void>;
  onRunPromptNode: (node: RoderDesignNode) => Promise<void>;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      <DesignSelectionBreadcrumbs nodes={document.nodes} selectedNode={selectedNode} onSelectNode={onSelectNode} />
      <InspectorInput
        key={`${selectedNode.id}:name`}
        label="Name"
        value={selectedNode.name}
        onCommit={(name) => onUpdateSelectedNode({ name })}
      />
      <div className="grid grid-cols-2 gap-2">
        <InspectorToggle
          active={selectedNode.visible !== false}
          label="Visible"
          onCommit={(visible) => onUpdateSelectedNode({ visible })}
        />
        <InspectorToggle
          active={selectedNode.locked === true}
          label="Locked"
          onCommit={(locked) => onUpdateSelectedNode({ locked })}
        />
      </div>
      {importedSourceLabel(selectedNode) && (
        <div className={cn("rounded-md px-2 py-1 text-sm", STATUS_TONES.warning.pill)}>
          Imported from {importedSourceLabel(selectedNode)} · unsupported Pencil data preserved in node source
        </div>
      )}
      {templateSourceLabel(selectedNode) && (
        <div className={cn("rounded-md px-2 py-1 text-sm ring-1 ring-inset", OWNER_HUES.violet.badge)}>
          Template: {templateSourceLabel(selectedNode)} · customize or convert to a reusable component
        </div>
      )}
      {canContainChildren(selectedNode) && (
        <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
          <div className="px-1 text-sm font-semibold text-muted-foreground">Scoped agent</div>
          <div className="px-1 text-xs text-muted-foreground/80">
            Ask Roder to work only inside this container, using its child tree and active design context.
          </div>
          <Button type="button" size="sm" onClick={() => void onSpawnScopedAgent()}>
            Send scoped agent task
          </Button>
        </section>
      )}
      {(canGroupNode(document, selectedNode) || canUngroupNode(document, selectedNode)) && (
        <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
          <div className="px-1 text-sm font-semibold text-muted-foreground">Grouping</div>
          <div className="px-1 text-xs text-muted-foreground/80">
            Wrap child artwork in editable groups or release grouped children back to their parent.
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!canGroupNode(document, selectedNode)}
              onClick={() => void onGroupSelected()}
            >
              Group
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!canUngroupNode(document, selectedNode)}
              onClick={() => void onUngroupSelected()}
            >
              Ungroup
            </Button>
          </div>
        </section>
      )}
      {canReorderLayer(document, selectedNode) && (
        <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
          <div className="px-1 text-sm font-semibold text-muted-foreground">Layer order</div>
          <div className="px-1 text-xs text-muted-foreground/80">
            Move this layer among its siblings without changing its parent container.
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["front", "Front"],
                ["forward", "Forward"],
                ["backward", "Backward"],
                ["back", "Back"],
              ] as const
            ).map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                size="sm"
                variant="outline"
                disabled={!layerOrderOperation(document, selectedNode, mode)}
                onClick={() => void onLayerOrder(mode)}
              >
                {label}
              </Button>
            ))}
          </div>
        </section>
      )}
      {canArrangeChildren(document, selectedNode, "left") && (
        <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
          <div className="px-1 text-sm font-semibold text-muted-foreground">Arrange children</div>
          <div className="px-1 text-xs text-muted-foreground/80">
            Align or distribute direct children inside this container without changing their hierarchy.
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["left", "Left"],
                ["center", "Center"],
                ["right", "Right"],
                ["top", "Top"],
                ["middle", "Middle"],
                ["bottom", "Bottom"],
              ] as const
            ).map(([mode, label]) => (
              <Button key={mode} type="button" size="sm" variant="outline" onClick={() => void onArrangeChildren(mode)}>
                {label}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!canArrangeChildren(document, selectedNode, "space-x")}
              onClick={() => void onArrangeChildren("space-x")}
            >
              Space X
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!canArrangeChildren(document, selectedNode, "space-y")}
              onClick={() => void onArrangeChildren("space-y")}
            >
              Space Y
            </Button>
          </div>
        </section>
      )}
      {canUpdateChildLayers(document, selectedNode, "hide") && (
        <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
          <div className="px-1 text-sm font-semibold text-muted-foreground">Child layers</div>
          <div className="px-1 text-xs text-muted-foreground/80">
            Bulk show/hide or lock/unlock direct children while preserving each layer's geometry.
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["show", "Show all"],
                ["hide", "Hide all"],
                ["unlock", "Unlock all"],
                ["lock", "Lock all"],
              ] as const
            ).map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                size="sm"
                variant="outline"
                disabled={!canUpdateChildLayers(document, selectedNode, mode)}
                onClick={() => void onChildLayerMode(mode)}
              >
                {label}
              </Button>
            ))}
          </div>
        </section>
      )}
      {(canMakeComponent(selectedNode) || selectedNode.type === "component" || selectedNode.type === "instance") && (
        <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
          <div className="px-1 text-sm font-semibold text-muted-foreground">Reusable component</div>
          {selectedNode.type === "component" ? (
            <>
              <div className="rounded-md bg-background/70 px-2 py-1 text-sm text-muted-foreground">
                Component source · {componentIdForNode(selectedNode)}
              </div>
              <Button type="button" size="sm" onClick={() => void onInsertInstance()}>
                Create instance
              </Button>
            </>
          ) : selectedNode.type === "instance" ? (
            <>
              <div className="rounded-md bg-background/70 px-2 py-1 text-sm text-muted-foreground">
                Instance of {String(selectedNode.sourceComponentId ?? selectedNode.componentId ?? "component")}
              </div>
              {typeof selectedNode.sourceComponentId === "string" && document.nodes[selectedNode.sourceComponentId] && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => onSelectNode(String(selectedNode.sourceComponentId))}
                >
                  Select source component
                </Button>
              )}
              {instanceOverrideFields(selectedNode).length > 0 ? (
                <div className={cn("rounded-md px-2 py-1 text-sm ring-1 ring-inset", OWNER_HUES.violet.badge)}>
                  Overrides: {instanceOverrideFields(selectedNode).join(", ")}
                </div>
              ) : (
                <div className="rounded-md bg-background/70 px-2 py-1 text-sm text-muted-foreground">
                  No local overrides yet
                </div>
              )}
              <Button type="button" size="sm" onClick={() => void onDetachInstance()}>
                Detach instance
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" onClick={() => void onMakeComponent()}>
              Make component
            </Button>
          )}
        </section>
      )}
      <InspectorNumber
        key={`${selectedNode.id}:opacity`}
        label="Opacity %"
        value={Math.round(nodeOpacity(selectedNode) * 100)}
        onCommit={(opacity) => onUpdateSelectedNode({ opacity: clampOpacity(opacity / 100) })}
      />
      <InspectorNumber
        key={`${selectedNode.id}:rotation`}
        label="Rotation"
        value={nodeRotation(selectedNode)}
        onCommit={(rotation) => onUpdateSelectedNode({ rotation: normalizeRotation(rotation) })}
      />
      {canEditCornerRadius(selectedNode) && (
        <InspectorNumber
          key={`${selectedNode.id}:cornerRadius`}
          label="Corner radius"
          value={nodeCornerRadius(selectedNode)}
          onCommit={(cornerRadius) => onUpdateSelectedNode({ cornerRadius: clampCornerRadius(cornerRadius) })}
        />
      )}
      {selectedNode.type === "text" && (
        <>
          <InspectorInput
            key={`${selectedNode.id}:content`}
            label="Content"
            value={String(selectedNode.content ?? "")}
            onCommit={(content) => onUpdateSelectedNode({ content })}
          />
          <div className="grid grid-cols-2 gap-2">
            <InspectorNumber
              key={`${selectedNode.id}:fontSize`}
              label="Font size"
              value={textFontSize(selectedNode)}
              onCommit={(fontSize) => onUpdateSelectedNode({ fontSize: clampFontSize(fontSize) })}
            />
            <InspectorNumber
              key={`${selectedNode.id}:fontWeight`}
              label="Weight"
              value={textFontWeight(selectedNode)}
              onCommit={(fontWeight) => onUpdateSelectedNode({ fontWeight: clampFontWeight(fontWeight) })}
            />
          </div>
          <InspectorSegmented
            label="Align"
            value={textAlign(selectedNode)}
            options={[
              { label: "Left", value: "left" },
              { label: "Center", value: "center" },
              { label: "Right", value: "right" },
            ]}
            onCommit={(align) => onUpdateSelectedNode({ textAlign: align })}
          />
        </>
      )}
      {selectedNode.type === "prompt" && (
        <>
          <InspectorTextarea
            key={`${selectedNode.id}:prompt`}
            label="Prompt"
            value={String(selectedNode.prompt ?? selectedNode.content ?? "")}
            onCommit={(prompt) => onUpdateSelectedNode({ prompt })}
          />
          <Button type="button" size="sm" onClick={() => void onRunPromptNode(selectedNode)}>
            <MessageSquare className="size-4" />
            Send prompt to thread
          </Button>
        </>
      )}
      {selectedNode.type === "image" && (
        <>
          <InspectorInput
            key={`${selectedNode.id}:src`}
            label="Image URL"
            value={String(selectedNode.src ?? "")}
            onCommit={(src) => onUpdateSelectedNode({ src })}
          />
          <ImageUploadInput onCommit={(src) => onUpdateSelectedNode({ src })} />
        </>
      )}
      {selectedNode.type === "path" && (
        <InspectorTextarea
          key={`${selectedNode.id}:pathData`}
          label="SVG path"
          value={String(selectedNode.pathData ?? selectedNode.d ?? "")}
          onCommit={(pathData) => onUpdateSelectedNode({ pathData })}
        />
      )}
      {selectedNode.type === "icon" && (
        <>
          <InspectorTextarea
            key={`${selectedNode.id}:svg`}
            label="Icon path"
            value={String(selectedNode.svg ?? selectedNode.pathData ?? "")}
            onCommit={(svg) => onUpdateSelectedNode({ svg })}
          />
          <InspectorInput
            key={`${selectedNode.id}:viewBox`}
            label="ViewBox"
            value={String(selectedNode.viewBox ?? "0 0 24 24")}
            onCommit={(viewBox) => onUpdateSelectedNode({ viewBox })}
          />
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <InspectorColor
          key={`${selectedNode.id}:fill`}
          label={selectedNode.type === "text" ? "Text" : "Fill"}
          value={colorValue(selectedNode.fill) ?? (selectedNode.type === "text" ? "#18181b" : "#ffffff")}
          onCommit={(fill) => onUpdateSelectedNode({ fill: { kind: "color", value: fill } })}
        />
        <InspectorColor
          key={`${selectedNode.id}:stroke`}
          label="Stroke"
          value={colorValue(selectedNode.stroke) ?? "#d4d4d8"}
          onCommit={(stroke) =>
            onUpdateSelectedNode({
              stroke: { kind: "color", value: stroke, width: strokeWidth(selectedNode.stroke) },
            })
          }
        />
      </div>
      {(selectedNode.type === "line" || selectedNode.type === "path") && (
        <InspectorNumber
          key={`${selectedNode.id}:strokeWidth`}
          label="Stroke width"
          value={strokeWidth(selectedNode.stroke)}
          onCommit={(width) =>
            onUpdateSelectedNode({
              stroke: {
                kind: "color",
                value: colorValue(selectedNode.stroke) ?? "#18181b",
                width: Math.max(1, width),
              },
            })
          }
        />
      )}
      <div className="grid grid-cols-2 gap-2">
        <InspectorNumber
          key={`${selectedNode.id}:x`}
          label="X"
          value={Number(selectedNode.x ?? 0)}
          onCommit={(x) => onUpdateSelectedNode({ x })}
        />
        <InspectorNumber
          key={`${selectedNode.id}:y`}
          label="Y"
          value={Number(selectedNode.y ?? 0)}
          onCommit={(y) => onUpdateSelectedNode({ y })}
        />
        <InspectorNumber
          key={`${selectedNode.id}:width`}
          label="W"
          value={Number(selectedNode.width ?? 0)}
          onCommit={(width) => onUpdateSelectedNode({ width })}
        />
        <InspectorNumber
          key={`${selectedNode.id}:height`}
          label="H"
          value={Number(selectedNode.height ?? 0)}
          onCommit={(height) => onUpdateSelectedNode({ height })}
        />
      </div>
    </div>
  );
}
