import { STATUS_TONES } from "@/lib/status-tones";
import { cn } from "@/lib/utils";
import type { DesignDocumentResult, DesignSpawnAgentsResult, RoderDesignNode } from "@/types/roder";
import type { DesignAgentActivity, DesignAgentLaunchPlanItem, DesignAgentPermissions } from "./design-canvas-types";
import { canContainChildren, nodeAbsoluteBounds, nodeAncestry, nodeRect } from "./design-viewport";

export function promptText(node: RoderDesignNode): string {
  return String(node.prompt ?? node.content ?? "").trim();
}

export function formatPromptNodeRequest(
  document: DesignDocumentResult["document"],
  node: RoderDesignNode,
  prompt: string,
  selectedId: string | null,
  permissions: DesignAgentPermissions,
): string {
  const rect = nodeRect(node);
  const parent = node.parentId ? document.nodes[node.parentId] : null;
  const selected = selectedId ? document.nodes[selectedId] : null;
  const contextLines = [
    parent ? `Container: ${parent.name || parent.id} (${parent.type}, ${parent.id})` : "Container: root canvas",
    selected && selected.id !== node.id
      ? `Current selection: ${selected.name || selected.id} (${selected.type}, ${selected.id})`
      : null,
  ].filter((line): line is string => Boolean(line));
  return [
    "Run this Design Canvas prompt node against the active .roderdesign document.",
    "",
    `Node: ${node.name || node.id} (${node.id})`,
    `Bounds: x=${Math.round(rect.x)}, y=${Math.round(rect.y)}, w=${Math.round(rect.width)}, h=${Math.round(rect.height)}`,
    ...contextLines,
    "",
    formatAgentPermissions(permissions),
    "",
    prompt,
  ].join("\n");
}

export function formatDesignReviewRequest(
  document: DesignDocumentResult["document"],
  node: RoderDesignNode,
  exportedPath: string,
  permissions: DesignAgentPermissions,
): string {
  const rect = nodeAbsoluteBounds(document, node);
  const parent = node.parentId ? document.nodes[node.parentId] : null;
  const childNodes = (node.childIds ?? [])
    .map((id) => document.nodes[id])
    .filter((child): child is RoderDesignNode => Boolean(child));
  const childSummary = childNodes.length
    ? childNodes
        .slice(0, 12)
        .map((child) => `- ${child.name || child.id}: ${child.type} (${child.id})`)
        .join("\n")
    : "- No child nodes";
  return [
    "Review this Design Canvas selection using the attached SVG export and the current .roderdesign context.",
    "Suggest concrete improvements, and if changes are appropriate, use design/patch typed operations rather than editing source files directly.",
    "After any structural edits, run design/snapshot_layout and summarize the visual impact.",
    "",
    `Node: ${node.name || node.id} (${node.type}, ${node.id})`,
    `Exported SVG path: ${exportedPath}`,
    `Bounds: x=${Math.round(rect.x)}, y=${Math.round(rect.y)}, w=${Math.round(rect.width)}, h=${Math.round(rect.height)}`,
    parent ? `Container: ${parent.name || parent.id} (${parent.type}, ${parent.id})` : "Container: root canvas",
    "",
    formatAgentPermissions(permissions),
    "",
    "Child summary:",
    childSummary,
  ].join("\n");
}

export function formatScopedAgentRequest(
  document: DesignDocumentResult["document"],
  node: RoderDesignNode,
  permissions: DesignAgentPermissions,
): string {
  const rect = nodeRect(node);
  const childNodes = (node.childIds ?? [])
    .map((id) => document.nodes[id])
    .filter((child): child is RoderDesignNode => Boolean(child));
  const visibleChildren = childNodes.filter((child) => child.visible !== false);
  const childSummary = visibleChildren.length
    ? visibleChildren
        .slice(0, 12)
        .map((child) => `- ${child.name || child.id} (${child.type}, ${child.id})`)
        .join("\n")
    : "- No visible direct children yet";
  const variables = Object.keys(document.variables ?? {}).slice(0, 16);
  return [
    "Act as a scoped Design Canvas agent for this .roderdesign document.",
    "Only propose or apply changes inside the container node below unless explicitly asked otherwise.",
    "Use design/get_editor_state or design/batch_get to inspect before mutating, then use typed design/patch operations.",
    "After structural edits, run design/snapshot_layout and report any layout issues.",
    "",
    `Container: ${node.name || node.id} (${node.type}, ${node.id})`,
    `Bounds: x=${Math.round(rect.x)}, y=${Math.round(rect.y)}, w=${Math.round(rect.width)}, h=${Math.round(rect.height)}`,
    `Direct visible children (${visibleChildren.length}):`,
    childSummary,
    variables.length ? `Design tokens available: ${variables.join(", ")}` : "Design tokens available: none",
    "",
    formatAgentPermissions(permissions),
    "",
    "Start by describing the best scoped improvement you will make, then perform it if enough context is available.",
  ].join("\n");
}

export function formatScopedAgentPlanRequest(
  document: DesignDocumentResult["document"],
  nodes: RoderDesignNode[],
  permissions: DesignAgentPermissions,
  spawnPlan: DesignSpawnAgentsResult | null,
): string {
  const variables = Object.keys(document.variables ?? {}).slice(0, 16);
  const scopes = nodes.map((node, index) => {
    const rect = nodeRect(node);
    const childNodes = (node.childIds ?? [])
      .map((id) => document.nodes[id])
      .filter((child): child is RoderDesignNode => Boolean(child));
    const visibleChildren = childNodes.filter((child) => child.visible !== false);
    return [
      `${index + 1}. ${node.name || node.id} (${node.type}, ${node.id})`,
      `   Bounds: x=${Math.round(rect.x)}, y=${Math.round(rect.y)}, w=${Math.round(rect.width)}, h=${Math.round(rect.height)}`,
      `   Direct visible children: ${visibleChildren.length}`,
      ...visibleChildren.slice(0, 6).map((child) => `   - ${child.name || child.id} (${child.type}, ${child.id})`),
      visibleChildren.length > 6 ? `   - +${visibleChildren.length - 6} more child node(s)` : null,
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n");
  });
  return [
    "Create a scoped Design Canvas multi-agent plan for the active .roderdesign document.",
    spawnPlan
      ? "Backend design/spawn_agents returned a validated scoped-agent launch plan below. Treat it as the source of truth for scope ids and permissions."
      : "Backend design/spawn_agents is unavailable in this bundled app-server, so this is a desktop-generated scoped-agent plan.",
    "Treat each listed container as an independent lane. Work should stay inside each lane unless explicitly requested otherwise.",
    "Use design/get_editor_state or design/batch_get before mutating, then use typed design/patch operations only.",
    "After structural edits, run design/snapshot_layout and report per-lane issues.",
    "If true parallel subagents are unavailable, execute the lanes sequentially and summarize lane-by-lane progress.",
    "",
    formatAgentPermissions(permissions),
    "",
    `Queued scoped lanes (${nodes.length}):`,
    ...scopes,
    ...(spawnPlan
      ? [
          "",
          `Validated backend launch scopes (${spawnPlan.planned.length}):`,
          ...spawnPlan.planned.map(
            (scope, index) =>
              `${index + 1}. ${scope.scopeName} (${scope.type}, ${scope.scopeNodeId}) · ${scope.childCount} child node(s)`,
          ),
          `Backend permissions: allowPatch=${spawnPlan.allowPatch}, allowExport=${spawnPlan.allowExport}, requireReview=${spawnPlan.requireReview}`,
          `Backend instructions: ${spawnPlan.instructions}`,
        ]
      : []),
    "",
    variables.length ? `Design tokens available: ${variables.join(", ")}` : "Design tokens available: none",
    "",
    "Start by assigning one concrete improvement/check to each lane, then proceed according to the permission mode.",
  ].join("\n");
}

export function formatExternalAgentManifest(
  result: DesignDocumentResult,
  selected: RoderDesignNode | null,
  scope: RoderDesignNode | null,
  launchPlan: DesignAgentLaunchPlanItem[],
  permissions: DesignAgentPermissions,
): string {
  const document = result.document;
  const rootNodes = document.rootIds
    .map((id) => document.nodes[id])
    .filter((node): node is RoderDesignNode => Boolean(node));
  const components = Object.values(document.nodes).filter(
    (node) => node.type === "component" || node.reusable === true,
  );
  const variables = Object.keys(document.variables ?? {}).slice(0, 20);
  const scopeNode = scope ?? selected;
  const scopeChildren = scopeNode
    ? (scopeNode.childIds ?? [])
        .map((id) => document.nodes[id])
        .filter((node): node is RoderDesignNode => Boolean(node))
    : rootNodes;
  const scopeSummary = scopeNode
    ? `${scopeNode.name || scopeNode.id} (${scopeNode.type}, ${scopeNode.id})`
    : "Canvas root";
  const queuedLanes = launchPlan
    .map((item) => document.nodes[item.nodeId])
    .filter((node): node is RoderDesignNode => Boolean(node) && canContainChildren(node));
  const queuedLaneSummary = queuedLanes.length
    ? queuedLanes.flatMap((node, index) => {
        const childCount = (node.childIds ?? []).filter((id) => Boolean(document.nodes[id])).length;
        return [
          `${index + 1}. ${node.name || node.id}: ${node.type} (${node.id}) · ${childCount} direct child node(s)`,
        ];
      })
    : ["No queued scoped lanes. Use the Scoped agent plan panel to queue containers before handoff."];
  return [
    "External Design Canvas agent manifest for Roder Desktop.",
    "Use this as a safe handoff for MCP-style or external-agent work against the current .roderdesign document.",
    "Do not assume direct filesystem edit access to the design document; inspect with design tools and mutate only with typed design/patch operations.",
    "If external MCP wiring is unavailable, continue in the active Roder thread using the same tool sequence.",
    "",
    `Workspace id: ${document.metadata?.workspaceId ?? "unknown"}`,
    `Design path: ${result.path}`,
    `Document: ${document.title || document.documentId} (${document.documentId})`,
    `Scope: ${scopeSummary}`,
    selected
      ? `Current selection: ${selected.name || selected.id} (${selected.type}, ${selected.id})`
      : "Current selection: none",
    "",
    formatAgentPermissions(permissions),
    "",
    "Required tool workflow:",
    "1. Start with design/get_editor_state or design/batch_get for the target scope.",
    "2. Read only the nodes needed for the change; prefer read_depth/search_depth bounds.",
    "3. Mutate only through design/patch typed operations.",
    "4. Run design/snapshot_layout after structural edits.",
    "5. Export with design/export_nodes only when permissions allow or the user explicitly asks.",
    "",
    "Useful methods expected from the app-server/tool surface:",
    "- design/read",
    "- design/batch_get",
    "- design/patch",
    "- design/snapshot_layout",
    "- design/export_nodes",
    "- design/get_variables",
    "",
    `Root nodes (${rootNodes.length}):`,
    ...rootNodes.slice(0, 10).map((node) => `- ${node.name || node.id}: ${node.type} (${node.id})`),
    rootNodes.length > 10 ? `- +${rootNodes.length - 10} more root node(s)` : null,
    "",
    `Scope children (${scopeChildren.length}):`,
    ...scopeChildren.slice(0, 12).map((node) => `- ${node.name || node.id}: ${node.type} (${node.id})`),
    scopeChildren.length > 12 ? `- +${scopeChildren.length - 12} more child node(s)` : null,
    "",
    `Queued scoped lanes (${queuedLanes.length}):`,
    ...queuedLaneSummary,
    queuedLanes.length
      ? "External agents should treat queued lanes as independent scoped workstreams and avoid cross-lane edits unless explicitly requested."
      : null,
    "",
    components.length
      ? `Reusable components: ${components
          .slice(0, 12)
          .map((node) => node.name || node.id)
          .join(", ")}`
      : "Reusable components: none",
    variables.length ? `Design tokens: ${variables.join(", ")}` : "Design tokens: none",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

export function formatAgentPermissions(permissions: DesignAgentPermissions): string {
  return [
    "Design-agent permissions:",
    `- Mode: ${agentPermissionPresetLabel(permissions.preset)}`,
    `- Typed design/patch mutations: ${permissions.allowPatch ? "allowed" : "not allowed; propose changes only"}`,
    `- SVG export/attachments: ${permissions.allowExport ? "allowed" : "not allowed unless user explicitly asks"}`,
    `- Review gate: ${permissions.requireReview ? "summarize intended changes before mutating" : "direct edits allowed within scope"}`,
  ].join("\n");
}

export function agentPermissionSummary(permissions: DesignAgentPermissions): string {
  const preset = agentPermissionPresetLabel(permissions.preset);
  const patch = permissions.allowPatch ? "patches allowed" : "proposal-only";
  const exportMode = permissions.allowExport ? "exports allowed" : "exports restricted";
  const review = permissions.requireReview ? "review first" : "direct edit";
  return `${preset} · ${patch} · ${exportMode} · ${review}`;
}

export function agentPermissionPresetLabel(preset: DesignAgentPermissions["preset"]): string {
  if (preset === "observe") {
    return "Observe only";
  }
  if (preset === "autonomous") {
    return "Autonomous";
  }
  if (preset === "review") {
    return "Review gated";
  }
  return "Custom";
}

export function agentActivityScope(
  document: DesignDocumentResult["document"],
  node: RoderDesignNode,
): { id: string; name: string } {
  const ancestry = nodeAncestry(document.nodes, node);
  const container = ancestry.findLast((candidate) => canContainChildren(candidate)) ?? node;
  return { id: container.id, name: container.name?.trim() || `${container.type} ${container.id.slice(0, 6)}` };
}

export function agentActivityLanes(activities: DesignAgentActivity[]): Array<{
  scopeId: string;
  scopeName: string;
  running: number;
  activities: DesignAgentActivity[];
}> {
  const lanes = new Map<
    string,
    { scopeId: string; scopeName: string; running: number; activities: DesignAgentActivity[] }
  >();
  for (const activity of activities.slice().reverse()) {
    const lane = lanes.get(activity.scopeId) ?? {
      scopeId: activity.scopeId,
      scopeName: activity.scopeName,
      running: 0,
      activities: [],
    };
    if (activity.status === "running") {
      lane.running += 1;
    }
    lane.activities.push(activity);
    lanes.set(activity.scopeId, lane);
  }
  return Array.from(lanes.values()).slice(0, 4);
}

export function agentActivityKindLabel(kind: DesignAgentActivity["kind"]): string {
  switch (kind) {
    case "review":
      return "Review";
    case "scoped":
      return "Scoped agent";
    case "prompt":
      return "Prompt";
  }
}

export function agentActivityStatusClass(status: DesignAgentActivity["status"]): string {
  return cn(
    "shrink-0 rounded-full px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide",
    status === "running" && STATUS_TONES.info.pill,
    status === "sent" && STATUS_TONES.success.pill,
    status === "error" && STATUS_TONES.danger.pill,
  );
}
