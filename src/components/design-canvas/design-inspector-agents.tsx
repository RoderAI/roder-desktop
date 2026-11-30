import { Button } from "@/components/ui/button";
import { STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import type { RoderDesignNode } from "@/types/roder";
import {
  AGENT_PERMISSION_PRESETS,
  type DesignAgentActivity,
  type DesignAgentLaunchPlanItem,
  type DesignAgentPermissions,
} from "./design-canvas-types";
import {
  agentActivityKindLabel,
  agentActivityLanes,
  agentActivityStatusClass,
  agentPermissionSummary,
  canContainChildren,
} from "./design-canvas-helpers";
import { InspectorToggle } from "./design-inspector-controls";

export function DesignAgentActivityPanel({
  activities,
  onClear,
  onSelectNode,
  selectedId,
}: {
  activities: DesignAgentActivity[];
  selectedId: string | null;
  onClear: () => void;
  onSelectNode: (id: string) => void;
}): React.JSX.Element {
  const recentActivities = activities.slice(-6).reverse();
  const lanes = agentActivityLanes(activities);
  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <div>
          <div className="text-sm font-semibold text-muted-foreground">Agent activity</div>
          <div className="text-xs text-muted-foreground/80">
            Scoped lanes for prompt, review, and container agent work.
          </div>
        </div>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"
          disabled={activities.length === 0}
          onClick={onClear}
        >
          Clear
        </button>
      </div>
      {recentActivities.length === 0 ? (
        <div className="rounded-md border border-dashed border-border px-2 py-2 text-xs text-muted-foreground">
          Run a prompt node, request a design review, or spawn a scoped agent to see lanes here.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {lanes.map((lane) => (
            <div key={lane.scopeId} className="rounded-lg border border-border bg-background p-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className={cn(
                    "min-w-0 truncate text-left text-sm font-semibold hover:text-foreground",
                    selectedId === lane.scopeId ? "text-foreground" : "text-muted-foreground",
                  )}
                  onClick={() => onSelectNode(lane.scopeId)}
                >
                  {lane.scopeName}
                </button>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide",
                    lane.running > 0 ? STATUS_TONES.info.pill : STATUS_TONES.neutral.pill,
                  )}
                >
                  {lane.running > 0
                    ? `${lane.running} running`
                    : `${lane.activities.length} task${lane.activities.length === 1 ? "" : "s"}`}
                </span>
              </div>
              <div className="mt-2 flex flex-col gap-1">
                {lane.activities.slice(0, 3).map((activity) => (
                  <button
                    key={activity.id}
                    type="button"
                    className={cn(
                      "rounded-md px-2 py-1 text-left text-xs hover:bg-accent/60",
                      selectedId === activity.nodeId && "bg-accent text-accent-foreground",
                    )}
                    onClick={() => onSelectNode(activity.nodeId)}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-medium">
                        {agentActivityKindLabel(activity.kind)} · {activity.nodeName}
                      </span>
                      <span className={agentActivityStatusClass(activity.status)}>{activity.status}</span>
                    </div>
                    <div className="mt-0.5 line-clamp-1 text-muted-foreground">{activity.message}</div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function DesignAgentPermissionsPanel({
  onChange,
  onSendExternalAgentManifest,
  permissions,
}: {
  permissions: DesignAgentPermissions;
  onChange: (permissions: DesignAgentPermissions) => void;
  onSendExternalAgentManifest: () => Promise<void>;
}): React.JSX.Element {
  function update(patch: Partial<DesignAgentPermissions>): void {
    onChange({ ...permissions, ...patch, preset: patch.preset ?? "custom" });
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div className="px-1">
        <div className="text-sm font-semibold text-muted-foreground">Agent safety</div>
        <div className="text-xs text-muted-foreground/80">
          Controls included in prompt, scoped-agent, and review handoffs.
        </div>
      </div>
      <div className="flex items-center gap-0.5 rounded-lg bg-background p-0.5 ring-1 ring-border/70">
        {AGENT_PERMISSION_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={permissions.preset === preset.id}
            className={cn(
              "min-w-0 flex-auto whitespace-nowrap rounded-md px-1.5 py-1 text-center text-xs font-medium transition",
              permissions.preset === preset.id
                ? "bg-accent text-accent-foreground ring-1 ring-ring/40"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
            onClick={() => onChange({ ...preset.permissions, preset: preset.id })}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <div className="grid gap-2">
        <InspectorToggle
          active={permissions.allowPatch}
          label="Allow design patches"
          onCommit={(allowPatch) => {
            update({ allowPatch });
            return Promise.resolve();
          }}
        />
        <InspectorToggle
          active={permissions.allowExport}
          label="Allow SVG export"
          onCommit={(allowExport) => {
            update({ allowExport });
            return Promise.resolve();
          }}
        />
        <InspectorToggle
          active={permissions.requireReview}
          label="Require review before changes"
          onCommit={(requireReview) => {
            update({ requireReview });
            return Promise.resolve();
          }}
        />
      </div>
      <div className="rounded-md bg-background/70 px-2 py-1 text-xs text-muted-foreground">
        {agentPermissionSummary(permissions)}
      </div>
      <Button type="button" size="sm" variant="secondary" onClick={() => void onSendExternalAgentManifest()}>
        Send external-agent manifest
      </Button>
    </section>
  );
}

export function DesignScopedAgentPlanPanel({
  items,
  onAddSelected,
  onClear,
  onRemove,
  onSelectNode,
  onSend,
  permissions,
  selectedNode,
}: {
  items: DesignAgentLaunchPlanItem[];
  permissions: DesignAgentPermissions;
  selectedNode: RoderDesignNode | null;
  onAddSelected: () => void;
  onClear: () => void;
  onRemove: (itemId: string) => void;
  onSelectNode: (id: string) => void;
  onSend: () => Promise<void>;
}): React.JSX.Element {
  const canAddSelected = Boolean(selectedNode && canContainChildren(selectedNode));
  return (
    <section className="flex flex-col gap-2 rounded-lg bg-muted/30 p-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <div>
          <div className="text-sm font-semibold text-muted-foreground">Scoped agent plan</div>
          <div className="text-xs text-muted-foreground/80">
            Queue containers, then send a multi-scope agent handoff.
          </div>
        </div>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-40"
          disabled={items.length === 0}
          onClick={onClear}
        >
          Clear
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!canAddSelected} onClick={onAddSelected}>
          Add selected
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled={items.length === 0} onClick={() => void onSend()}>
          Send {items.length || "plan"}
        </Button>
      </div>
      {items.length === 0 ? (
        <div className="rounded-md border border-dashed border-border px-2 py-2 text-xs text-muted-foreground">
          Select a frame, group, component, or instance, then add it as a scoped agent lane.
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {items.map((item) => (
            <div
              key={item.id}
              className="grid grid-cols-[1fr_auto] items-center gap-1 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            >
              <button
                type="button"
                className="min-w-0 text-left hover:text-foreground"
                onClick={() => onSelectNode(item.nodeId)}
              >
                <div className="truncate font-medium">{item.nodeName}</div>
                <div className="truncate text-xs text-muted-foreground">Scope · {item.scopeName}</div>
              </button>
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => onRemove(item.id)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="rounded-md bg-background/70 px-2 py-1 text-xs text-muted-foreground">
        {agentPermissionSummary(permissions)}
      </div>
    </section>
  );
}
