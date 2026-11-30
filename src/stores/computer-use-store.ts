import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ChromePermissionMode } from "@/lib/roder-ipc";

export type ComputerUsePermission = "allow" | "ask" | "never";

export type ComputerUsePermissionKey = "approval" | "history" | "downloads" | "uploads";

export type ComputerUseDomainList =
  | "blockedDomains"
  | "allowedDomains"
  | "blockedDownloadDomains"
  | "allowedDownloadDomains"
  | "blockedUploadDomains"
  | "allowedUploadDomains";

export const COMPUTER_USE_DOMAIN_LISTS: readonly ComputerUseDomainList[] = [
  "blockedDomains",
  "allowedDomains",
  "blockedDownloadDomains",
  "allowedDownloadDomains",
  "blockedUploadDomains",
  "allowedUploadDomains",
] as const;

export const CHROME_GLOBAL_POLICY_ORIGIN = "*";

export type ComputerUsePolicy = {
  permissions: Record<ComputerUsePermissionKey, ComputerUsePermission>;
  blockedDomains: string[];
  allowedDomains: string[];
  blockedDownloadDomains: string[];
  allowedDownloadDomains: string[];
  blockedUploadDomains: string[];
  allowedUploadDomains: string[];
};

export type ChromeRpcRequest = (method: string, params?: unknown) => Promise<unknown>;

type ComputerUseStore = ComputerUsePolicy & {
  // Whether the user has explicitly turned the Google Chrome integration on.
  // roder's `chrome/status` reports `enabled: true` by default even when the
  // extension was never paired, so the desktop keeps its own intent flag.
  chromeEnabled: boolean;
  // Local permission or domain edits waiting to be flushed once Chrome connects.
  pendingSync: boolean;
  setChromeEnabled: (enabled: boolean) => void;
  setPermission: (key: ComputerUsePermissionKey, value: ComputerUsePermission) => void;
  addDomain: (list: ComputerUseDomainList, domain: string) => void;
  removeDomain: (list: ComputerUseDomainList, domain: string) => void;
  hydratePolicy: (patch: Partial<ComputerUsePolicy>) => void;
  markSynced: () => void;
};

export const defaultComputerUsePolicy: ComputerUsePolicy = {
  permissions: {
    approval: "ask",
    history: "ask",
    downloads: "ask",
    uploads: "ask",
  },
  blockedDomains: [],
  allowedDomains: [],
  blockedDownloadDomains: [],
  allowedDownloadDomains: [],
  blockedUploadDomains: [],
  allowedUploadDomains: [],
};

export function normalizeComputerUseDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//u, "")
    .replace(/\/.*$/u, "");
}

export function approvalToChromeMode(approval: ComputerUsePermission): ChromePermissionMode {
  if (approval === "allow") return "control";
  if (approval === "never") return "observe";
  return "assist";
}

export function chromeModeToApproval(mode: unknown): ComputerUsePermission | null {
  if (mode === "control") return "allow";
  if (mode === "assist") return "ask";
  if (mode === "observe") return "never";
  return null;
}

export function hasCustomComputerUsePolicy(policy: ComputerUsePolicy): boolean {
  const { permissions } = policy;
  if (
    permissions.approval !== defaultComputerUsePolicy.permissions.approval ||
    permissions.history !== defaultComputerUsePolicy.permissions.history ||
    permissions.downloads !== defaultComputerUsePolicy.permissions.downloads ||
    permissions.uploads !== defaultComputerUsePolicy.permissions.uploads
  ) {
    return true;
  }
  return COMPUTER_USE_DOMAIN_LISTS.some((list) => policy[list].length > 0);
}

export function extractComputerUsePolicy(state: ComputerUsePolicy): ComputerUsePolicy {
  return {
    permissions: { ...state.permissions },
    blockedDomains: [...state.blockedDomains],
    allowedDomains: [...state.allowedDomains],
    blockedDownloadDomains: [...state.blockedDownloadDomains],
    allowedDownloadDomains: [...state.allowedDownloadDomains],
    blockedUploadDomains: [...state.blockedUploadDomains],
    allowedUploadDomains: [...state.allowedUploadDomains],
  };
}

export function buildGlobalChromePermissionsPayload(policy: ComputerUsePolicy): Record<string, unknown> {
  const { permissions } = policy;
  return {
    mode: approvalToChromeMode(permissions.approval),
    inspect: permissions.history !== "never",
    interact: permissions.approval !== "never",
    download: permissions.downloads !== "never",
    upload: permissions.uploads !== "never",
    alwaysAllow: permissions.approval === "allow",
    policy: {
      approval: permissions.approval,
      history: permissions.history,
      downloads: permissions.downloads,
      uploads: permissions.uploads,
    },
    domainLists: {
      blockedDomains: [...policy.blockedDomains],
      allowedDomains: [...policy.allowedDomains],
      blockedDownloadDomains: [...policy.blockedDownloadDomains],
      allowedDownloadDomains: [...policy.allowedDownloadDomains],
      blockedUploadDomains: [...policy.blockedUploadDomains],
      allowedUploadDomains: [...policy.allowedUploadDomains],
    },
  };
}

export function buildDomainChromePermissionsPayload(
  domain: string,
  policy: ComputerUsePolicy,
): Record<string, unknown> {
  const blocked = policy.blockedDomains.includes(domain);
  const allowed = !blocked && policy.allowedDomains.includes(domain);
  const blockedDownload = policy.blockedDownloadDomains.includes(domain);
  const allowedDownload = !blockedDownload && policy.allowedDownloadDomains.includes(domain);
  const blockedUpload = policy.blockedUploadDomains.includes(domain);
  const allowedUpload = !blockedUpload && policy.allowedUploadDomains.includes(domain);
  const presentInAnyList = blocked || allowed || blockedDownload || allowedDownload || blockedUpload || allowedUpload;

  return {
    blocked,
    alwaysAllow: allowed,
    inspect: !blocked && (allowed || policy.permissions.history !== "never"),
    interact: !blocked && (allowed || policy.permissions.approval !== "never"),
    download: !blocked && !blockedDownload && (allowedDownload || policy.permissions.downloads !== "never"),
    upload: !blocked && !blockedUpload && (allowedUpload || policy.permissions.uploads !== "never"),
    downloadRule: blockedDownload ? "never" : allowedDownload ? "allow" : policy.permissions.downloads,
    uploadRule: blockedUpload ? "never" : allowedUpload ? "allow" : policy.permissions.uploads,
    ...(presentInAnyList ? {} : { cleared: true }),
  };
}

export function buildChromePermissionsUpdatePayloads(
  policy: ComputerUsePolicy,
  extraOrigins: readonly string[] = [],
): Array<{ origin: string; perms: Record<string, unknown> }> {
  const domains = new Set<string>();
  for (const list of COMPUTER_USE_DOMAIN_LISTS) {
    for (const domain of policy[list]) {
      const normalized = normalizeComputerUseDomain(domain);
      if (normalized) {
        domains.add(normalized);
      }
    }
  }
  for (const extra of extraOrigins) {
    const normalized = normalizeComputerUseDomain(extra);
    if (normalized) {
      domains.add(normalized);
    }
  }

  const payloads: Array<{ origin: string; perms: Record<string, unknown> }> = [
    {
      origin: CHROME_GLOBAL_POLICY_ORIGIN,
      perms: buildGlobalChromePermissionsPayload(policy),
    },
  ];
  for (const domain of [...domains].toSorted()) {
    payloads.push({
      origin: domain,
      perms: buildDomainChromePermissionsPayload(domain, policy),
    });
  }
  return payloads;
}

function isComputerUsePermission(value: unknown): value is ComputerUsePermission {
  return value === "allow" || value === "ask" || value === "never";
}

function normalizeDomainArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const normalized = normalizeComputerUseDomain(entry);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

function collectPermissionRecords(raw: unknown): Array<{ origin: string; record: Record<string, unknown> }> {
  if (!raw || typeof raw !== "object") {
    return [];
  }
  if (Array.isArray(raw)) {
    return raw.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const record = item as Record<string, unknown>;
      const origin = typeof record.origin === "string" ? record.origin.trim() : "";
      if (!origin) return [];
      const nestedPerms =
        record.perms && typeof record.perms === "object" ? (record.perms as Record<string, unknown>) : null;
      return [{ origin, record: nestedPerms ? { ...record, ...nestedPerms } : record }];
    });
  }

  const obj = raw as Record<string, unknown>;
  for (const arrayKey of ["permissions", "sites", "items", "entries"]) {
    if (Array.isArray(obj[arrayKey])) {
      return collectPermissionRecords(obj[arrayKey]);
    }
    if (obj[arrayKey] && typeof obj[arrayKey] === "object") {
      return Object.entries(obj[arrayKey] as Record<string, unknown>).flatMap(([origin, value]) => {
        if (!value || typeof value !== "object") return [];
        return [{ origin, record: value as Record<string, unknown> }];
      });
    }
  }
  if (obj.origins && typeof obj.origins === "object" && !Array.isArray(obj.origins)) {
    return Object.entries(obj.origins as Record<string, unknown>).flatMap(([origin, value]) => {
      if (!value || typeof value !== "object") return [];
      return [{ origin, record: value as Record<string, unknown> }];
    });
  }
  if (typeof obj.origin === "string") {
    const nestedPerms = obj.perms && typeof obj.perms === "object" ? (obj.perms as Record<string, unknown>) : null;
    return [{ origin: obj.origin, record: nestedPerms ? { ...obj, ...nestedPerms } : obj }];
  }
  return [];
}

export function parseChromePermissionsList(raw: unknown): Partial<ComputerUsePolicy> | null {
  const entries = collectPermissionRecords(raw);
  if (entries.length === 0) {
    return null;
  }

  let hasAnyData = false;
  const permissions: Partial<Record<ComputerUsePermissionKey, ComputerUsePermission>> = {};
  const lists: Record<ComputerUseDomainList, Set<string>> = {
    blockedDomains: new Set(),
    allowedDomains: new Set(),
    blockedDownloadDomains: new Set(),
    allowedDownloadDomains: new Set(),
    blockedUploadDomains: new Set(),
    allowedUploadDomains: new Set(),
  };
  let hasExplicitDomainLists = false;

  for (const { origin, record } of entries) {
    if (origin === CHROME_GLOBAL_POLICY_ORIGIN) {
      const policyObj =
        record.policy && typeof record.policy === "object" ? (record.policy as Record<string, unknown>) : null;
      if (policyObj) {
        for (const key of ["approval", "history", "downloads", "uploads"] as const) {
          if (isComputerUsePermission(policyObj[key])) {
            permissions[key] = policyObj[key];
            hasAnyData = true;
          }
        }
      } else {
        const modeApproval = chromeModeToApproval(record.mode);
        if (modeApproval) {
          permissions.approval = modeApproval;
          hasAnyData = true;
        } else if (record.alwaysAllow === true) {
          permissions.approval = "allow";
          hasAnyData = true;
        } else if (record.interact === false) {
          permissions.approval = "never";
          hasAnyData = true;
        }
        if (record.inspect === false) {
          permissions.history = "never";
          hasAnyData = true;
        }
        if (record.download === false) {
          permissions.downloads = "never";
          hasAnyData = true;
        }
        if (record.upload === false) {
          permissions.uploads = "never";
          hasAnyData = true;
        }
      }

      const domainListsObj =
        record.domainLists && typeof record.domainLists === "object"
          ? (record.domainLists as Record<string, unknown>)
          : null;
      if (domainListsObj) {
        for (const list of COMPUTER_USE_DOMAIN_LISTS) {
          const parsed = normalizeDomainArray(domainListsObj[list]);
          if (parsed) {
            hasExplicitDomainLists = true;
            hasAnyData = true;
            for (const domain of parsed) {
              lists[list].add(domain);
            }
          }
        }
      }
      continue;
    }

    if (record.cleared === true) {
      continue;
    }
    const normalizedOrigin = normalizeComputerUseDomain(origin);
    if (!normalizedOrigin) {
      continue;
    }

    if (record.blocked === true) {
      lists.blockedDomains.add(normalizedOrigin);
      hasExplicitDomainLists = true;
      hasAnyData = true;
    } else if (record.alwaysAllow === true) {
      lists.allowedDomains.add(normalizedOrigin);
      hasExplicitDomainLists = true;
      hasAnyData = true;
    }

    if (record.downloadRule === "never" || record.download === false) {
      if (record.blocked !== true) {
        lists.blockedDownloadDomains.add(normalizedOrigin);
        hasExplicitDomainLists = true;
        hasAnyData = true;
      }
    } else if (record.downloadRule === "allow") {
      lists.allowedDownloadDomains.add(normalizedOrigin);
      hasExplicitDomainLists = true;
      hasAnyData = true;
    }

    if (record.uploadRule === "never" || record.upload === false) {
      if (record.blocked !== true) {
        lists.blockedUploadDomains.add(normalizedOrigin);
        hasExplicitDomainLists = true;
        hasAnyData = true;
      }
    } else if (record.uploadRule === "allow") {
      lists.allowedUploadDomains.add(normalizedOrigin);
      hasExplicitDomainLists = true;
      hasAnyData = true;
    }
  }

  if (!hasAnyData) {
    return null;
  }

  const patch: Partial<ComputerUsePolicy> = {};
  if (Object.keys(permissions).length > 0) {
    patch.permissions = {
      ...defaultComputerUsePolicy.permissions,
      ...permissions,
    };
  }
  if (hasExplicitDomainLists) {
    for (const list of COMPUTER_USE_DOMAIN_LISTS) {
      patch[list] = [...lists[list]];
    }
  }
  return patch;
}

export function isChromeDisconnectedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /not connected|no chrome extension|disconnected|chrome tools are not enabled|-32010|-32011|-32014/iu.test(
    message,
  );
}

function defaultChromeRequest(): ChromeRpcRequest {
  return (method, params) => window.roderDesktop.request(method, params);
}

export async function syncComputerUseMode(
  approval: ComputerUsePermission,
  request: ChromeRpcRequest = defaultChromeRequest(),
): Promise<void> {
  await request("chrome/setMode", { mode: approvalToChromeMode(approval) });
}

export async function syncComputerUsePolicy(
  policy: ComputerUsePolicy,
  options: { request?: ChromeRpcRequest; extraOrigins?: readonly string[] } = {},
): Promise<void> {
  const request = options.request ?? defaultChromeRequest();
  await request("chrome/setMode", { mode: approvalToChromeMode(policy.permissions.approval) });
  const payloads = buildChromePermissionsUpdatePayloads(policy, options.extraOrigins);
  for (const payload of payloads) {
    await request("chrome/permissions/update", payload);
  }
}

export async function hydrateOrFlushComputerUsePolicy(
  options: { request?: ChromeRpcRequest } = {},
): Promise<{ action: "flushed" | "hydrated" | "noop"; policy: ComputerUsePolicy }> {
  const request = options.request ?? defaultChromeRequest();
  const state = useComputerUseStore.getState();
  const localPolicy = extractComputerUsePolicy(state);

  if (state.pendingSync) {
    await syncComputerUsePolicy(localPolicy, { request });
    useComputerUseStore.getState().markSynced();
    return { action: "flushed", policy: localPolicy };
  }

  const remoteRaw = await request("chrome/permissions/list", {});
  const remotePatch = parseChromePermissionsList(remoteRaw);
  if (remotePatch) {
    useComputerUseStore.getState().hydratePolicy(remotePatch);
    const hydratedPolicy = extractComputerUsePolicy(useComputerUseStore.getState());
    await syncComputerUseMode(hydratedPolicy.permissions.approval, request);
    return { action: "hydrated", policy: hydratedPolicy };
  }

  if (hasCustomComputerUsePolicy(localPolicy)) {
    await syncComputerUsePolicy(localPolicy, { request });
    useComputerUseStore.getState().markSynced();
    return { action: "flushed", policy: localPolicy };
  }

  await syncComputerUseMode(localPolicy.permissions.approval, request);
  return { action: "noop", policy: localPolicy };
}

export const useComputerUseStore = create<ComputerUseStore>()(
  persist(
    (set) => ({
      ...defaultComputerUsePolicy,
      chromeEnabled: false,
      pendingSync: false,
      setChromeEnabled: (enabled) => set({ chromeEnabled: enabled }),
      setPermission: (key, value) =>
        set((state) => ({
          permissions: { ...state.permissions, [key]: value },
          pendingSync: true,
        })),
      addDomain: (list, domain) =>
        set((state) => {
          const normalized = normalizeComputerUseDomain(domain);
          if (!normalized || state[list].includes(normalized)) {
            return {};
          }
          return {
            [list]: [...state[list], normalized],
            pendingSync: true,
          } as Partial<ComputerUseStore>;
        }),
      removeDomain: (list, domain) =>
        set(
          (state) =>
            ({
              [list]: state[list].filter((item) => item !== domain),
              pendingSync: true,
            }) as Partial<ComputerUseStore>,
        ),
      hydratePolicy: (patch) =>
        set((state) => ({
          permissions: patch.permissions ? { ...state.permissions, ...patch.permissions } : state.permissions,
          blockedDomains: patch.blockedDomains ?? state.blockedDomains,
          allowedDomains: patch.allowedDomains ?? state.allowedDomains,
          blockedDownloadDomains: patch.blockedDownloadDomains ?? state.blockedDownloadDomains,
          allowedDownloadDomains: patch.allowedDownloadDomains ?? state.allowedDownloadDomains,
          blockedUploadDomains: patch.blockedUploadDomains ?? state.blockedUploadDomains,
          allowedUploadDomains: patch.allowedUploadDomains ?? state.allowedUploadDomains,
          pendingSync: false,
        })),
      markSynced: () => set({ pendingSync: false }),
    }),
    {
      name: "computer-use-store",
      version: 2,
      partialize: (state) => ({
        chromeEnabled: state.chromeEnabled,
        pendingSync: state.pendingSync,
        permissions: state.permissions,
        blockedDomains: state.blockedDomains,
        allowedDomains: state.allowedDomains,
        blockedDownloadDomains: state.blockedDownloadDomains,
        allowedDownloadDomains: state.allowedDownloadDomains,
        blockedUploadDomains: state.blockedUploadDomains,
        allowedUploadDomains: state.allowedUploadDomains,
      }),
      merge: (persisted, current) => {
        const value = persisted as
          | (Partial<ComputerUsePolicy> & { chromeEnabled?: boolean; pendingSync?: boolean })
          | undefined;
        return {
          ...current,
          ...value,
          chromeEnabled: value?.chromeEnabled === true,
          pendingSync: value?.pendingSync === true,
          permissions: { ...current.permissions, ...value?.permissions },
        };
      },
    },
  ),
);
