import { Frame } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OWNER_HUES, STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import type { RoderDesignNode } from "@/types/roder";
import { DESIGN_TEMPLATES, type DesignLibraryEntry, type DesignTemplateId } from "./design-canvas-types";

export function ComponentLibraryPanel({
  nodes,
  onInsertInstance,
  onSelectNode,
  selectedId,
}: {
  nodes: Record<string, RoderDesignNode>;
  selectedId: string | null;
  onInsertInstance: (componentNodeId: string) => Promise<void>;
  onSelectNode: (id: string) => void;
}): React.JSX.Element | null {
  const components = Object.values(nodes)
    .filter((node) => node.type === "component")
    .sort((a, b) => a.name.localeCompare(b.name));

  if (components.length === 0) {
    return null;
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="text-sm font-semibold text-muted-foreground">Component library</div>
        <div className="text-xs text-muted-foreground">{components.length}</div>
      </div>
      <div className="flex max-h-44 flex-col gap-1 overflow-auto">
        {components.map((component) => (
          <div
            key={component.id}
            className={cn(
              "flex items-center gap-1 rounded-md bg-background/70 p-1 ring-1 ring-border/60",
              selectedId === component.id && "ring-ring",
            )}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left hover:bg-accent/60"
              onClick={() => onSelectNode(component.id)}
            >
              <Frame className={cn("size-3.5 shrink-0", STATUS_TONES.info.text)} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{component.name}</span>
            </button>
            <Button
              type="button"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => void onInsertInstance(component.id)}
            >
              Insert
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function WorkspaceDesignLibraryPanel({
  libraries,
  onInsertLibraryNode,
  onImportLibraryTokens,
  onScanLibraries,
  scanStatus,
}: {
  libraries: DesignLibraryEntry[];
  scanStatus: string | null;
  onInsertLibraryNode: (libraryId: string, nodeId: string) => Promise<void>;
  onImportLibraryTokens: (libraryId: string) => Promise<void>;
  onScanLibraries: () => Promise<void>;
}): React.JSX.Element {
  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <div>
          <div className="text-sm font-semibold text-muted-foreground">Workspace libraries</div>
          <div className="text-xs text-muted-foreground">Scan common project-specific .roderdesign library paths.</div>
        </div>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-background hover:text-foreground"
          onClick={() => void onScanLibraries()}
        >
          Scan
        </button>
      </div>
      {scanStatus && <div className="px-1 text-xs text-muted-foreground">{scanStatus}</div>}
      {libraries.length > 0 && (
        <div className="flex max-h-56 flex-col gap-2 overflow-auto">
          {libraries.map((library) => (
            <div key={library.id} className="rounded-md bg-background/70 p-2 ring-1 ring-border/60">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-foreground">{library.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {library.nodeCount} node{library.nodeCount === 1 ? "" : "s"} · {library.path}
                  </div>
                </div>
                {Object.keys(library.variables).length > 0 && (
                  <button
                    type="button"
                    className={cn(
                      "shrink-0 rounded-full px-1.5 py-0.5 text-xs font-semibold hover:opacity-85",
                      STATUS_TONES.info.pill,
                    )}
                    onClick={() => void onImportLibraryTokens(library.id)}
                  >
                    Import {Object.keys(library.variables).length} tokens
                  </button>
                )}
              </div>
              <div className="mt-2 flex flex-col gap-1">
                {library.rootNodes.slice(0, 5).map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    className="flex items-center gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-accent/60"
                    onClick={() => void onInsertLibraryNode(library.id, node.id)}
                  >
                    <Frame className={cn("size-3.5 shrink-0", OWNER_HUES.indigo.text)} />
                    <span className="min-w-0 flex-1 truncate">{node.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{node.type}</span>
                  </button>
                ))}
                {library.rootNodes.length > 5 && (
                  <div className="px-1 text-xs text-muted-foreground">
                    +{library.rootNodes.length - 5} more root node(s)
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function TemplateLibraryPanel({
  onInsertTemplate,
}: {
  onInsertTemplate: (templateId: DesignTemplateId) => Promise<void>;
}): React.JSX.Element {
  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="text-sm font-semibold text-muted-foreground">Built-in templates</div>
        <div className="text-xs text-muted-foreground">{DESIGN_TEMPLATES.length}</div>
      </div>
      <div className="grid grid-cols-1 gap-1">
        {DESIGN_TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            className="flex items-center gap-2 rounded-md bg-background/70 p-2 text-left ring-1 ring-border/60 hover:bg-accent/60"
            onClick={() => void onInsertTemplate(template.id)}
          >
            <Frame className={cn("size-4 shrink-0", OWNER_HUES.violet.text)} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-foreground">{template.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{template.description}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
