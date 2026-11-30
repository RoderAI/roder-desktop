export interface PiSessionEntry {
  id: string;
  parentId: string | null;
  kind: string;
  role?: string;
  labelUpdate?: { targetId: string; label: string | null };
}

export interface PiSessionPage {
  entries: PiSessionEntry[];
  leafId: string | null;
  nextCursor: string | null;
}

interface PiSessionRow {
  entry: PiSessionEntry;
  branchDepth: number;
  label: string | null;
  active: boolean;
}

export function piSessionRows({ entries, leafId }: PiSessionPage): PiSessionRow[] {
  const byId = new Map<string, PiSessionEntry>();
  const children = new Map<string | null, PiSessionEntry[]>();
  const labels = new Map<string, string | null>();
  for (const entry of entries) {
    if (byId.has(entry.id)) continue;
    byId.set(entry.id, entry);
    if (entry.labelUpdate) labels.set(entry.labelUpdate.targetId, entry.labelUpdate.label);
  }
  for (const entry of byId.values()) {
    const parent = entry.parentId !== null && byId.has(entry.parentId) ? entry.parentId : null;
    const siblings = children.get(parent) ?? [];
    siblings.push(entry);
    children.set(parent, siblings);
  }

  const activePath = new Set<string>();
  for (let id = leafId; id !== null && !activePath.has(id); id = byId.get(id)?.parentId ?? null) {
    activePath.add(id);
  }

  const rows: PiSessionRow[] = [];
  const visited = new Set<string>();
  const visit = (root: PiSessionEntry) => {
    const pending = [{ entry: root, branchDepth: 0 }];
    for (let node = pending.pop(); node; node = pending.pop()) {
      const { entry, branchDepth } = node;
      if (visited.has(entry.id)) continue;
      visited.add(entry.id);
      rows.push({ entry, branchDepth, label: labels.get(entry.id) ?? null, active: activePath.has(entry.id) });
      const descendants = children.get(entry.id) ?? [];
      // A long conversation within a single branch should not drift offscreen.
      const childBranchDepth = branchDepth + (descendants.length > 1 ? 1 : 0);
      for (let i = descendants.length - 1; i >= 0; i--) {
        pending.push({ entry: descendants[i], branchDepth: childBranchDepth });
      }
    }
  };
  for (const root of children.get(null) ?? []) visit(root);
  // Keep malformed or cyclic components inspectable without looping.
  for (const entry of byId.values()) {
    if (!visited.has(entry.id)) visit(entry);
  }
  return rows;
}
