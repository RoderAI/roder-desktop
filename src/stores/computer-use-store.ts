import { create } from "zustand";
import { persist } from "zustand/middleware";

// NOTE: This store holds the user's *desktop-side* computer-use policy for the
// Google Chrome integration. The four permission settings and the six domain
// allow/deny lists are persisted locally and surfaced in the Computer use
// settings screens. Wiring these values into roder's actual enforcement
// (e.g. via `chrome/permissions/update`) is a follow-up — today they are stored
// preferences only.

export type ComputerUsePermission = "allow" | "ask" | "never";

export type ComputerUsePermissionKey = "approval" | "history" | "downloads" | "uploads";

export type ComputerUseDomainList =
  | "blockedDomains"
  | "allowedDomains"
  | "blockedDownloadDomains"
  | "allowedDownloadDomains"
  | "blockedUploadDomains"
  | "allowedUploadDomains";

export type ComputerUsePolicy = {
  permissions: Record<ComputerUsePermissionKey, ComputerUsePermission>;
  blockedDomains: string[];
  allowedDomains: string[];
  blockedDownloadDomains: string[];
  allowedDownloadDomains: string[];
  blockedUploadDomains: string[];
  allowedUploadDomains: string[];
};

type ComputerUseStore = ComputerUsePolicy & {
  // Whether the user has explicitly turned the Google Chrome integration on.
  // roder's `chrome/status` reports `enabled: true` by default even when the
  // extension was never paired, so the desktop keeps its own intent flag.
  chromeEnabled: boolean;
  setChromeEnabled: (enabled: boolean) => void;
  setPermission: (key: ComputerUsePermissionKey, value: ComputerUsePermission) => void;
  addDomain: (list: ComputerUseDomainList, domain: string) => void;
  removeDomain: (list: ComputerUseDomainList, domain: string) => void;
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

function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//u, "")
    .replace(/\/.*$/u, "");
}

export const useComputerUseStore = create<ComputerUseStore>()(
  persist(
    (set) => ({
      ...defaultComputerUsePolicy,
      chromeEnabled: false,
      setChromeEnabled: (enabled) => set({ chromeEnabled: enabled }),
      setPermission: (key, value) => set((state) => ({ permissions: { ...state.permissions, [key]: value } })),
      addDomain: (list, domain) =>
        set((state) => {
          const normalized = normalizeDomain(domain);
          if (!normalized || state[list].includes(normalized)) {
            return {};
          }
          return { [list]: [...state[list], normalized] } as Pick<ComputerUsePolicy, ComputerUseDomainList>;
        }),
      removeDomain: (list, domain) =>
        set(
          (state) =>
            ({ [list]: state[list].filter((item) => item !== domain) }) as Pick<
              ComputerUsePolicy,
              ComputerUseDomainList
            >,
        ),
    }),
    {
      name: "computer-use-store",
      version: 1,
      partialize: (state) => ({
        chromeEnabled: state.chromeEnabled,
        permissions: state.permissions,
        blockedDomains: state.blockedDomains,
        allowedDomains: state.allowedDomains,
        blockedDownloadDomains: state.blockedDownloadDomains,
        allowedDownloadDomains: state.allowedDownloadDomains,
        blockedUploadDomains: state.blockedUploadDomains,
        allowedUploadDomains: state.allowedUploadDomains,
      }),
      merge: (persisted, current) => {
        const value = persisted as (Partial<ComputerUsePolicy> & { chromeEnabled?: boolean }) | undefined;
        return {
          ...current,
          ...value,
          chromeEnabled: value?.chromeEnabled === true,
          permissions: { ...current.permissions, ...value?.permissions },
        };
      },
    },
  ),
);
