import React, { type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { ChromeDetailScreen } from "../src/components/settings-computer-use-panel";
import { SettingsBrowserPanel } from "../src/components/settings-browser-panel";
import {
  CHROME_GLOBAL_POLICY_ORIGIN,
  approvalToChromeMode,
  buildChromePermissionsUpdatePayloads,
  chromeModeToApproval,
  defaultComputerUsePolicy,
  hydrateOrFlushComputerUsePolicy,
  parseChromePermissionsList,
  syncComputerUseMode,
  syncComputerUsePolicy,
  useComputerUseStore,
} from "../src/stores/computer-use-store";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    search: _search,
    ...props
  }: ComponentProps<"a"> & { to: string; params?: Record<string, string>; search?: unknown }) => {
    const href = params?.section ? to.replace("$section", params.section) : to;
    return React.createElement("a", { ...props, href });
  },
}));

beforeEach(() => {
  useComputerUseStore.setState({
    ...defaultComputerUsePolicy,
    permissions: { ...defaultComputerUsePolicy.permissions },
    chromeEnabled: false,
    pendingSync: false,
  });
});

describe("Computer use Chrome mode and permissions mapping", () => {
  test("maps approval permission to chrome/setMode wire values and back", () => {
    expect(approvalToChromeMode("allow")).toBe("control");
    expect(approvalToChromeMode("ask")).toBe("assist");
    expect(approvalToChromeMode("never")).toBe("observe");

    expect(chromeModeToApproval("control")).toBe("allow");
    expect(chromeModeToApproval("assist")).toBe("ask");
    expect(chromeModeToApproval("observe")).toBe("never");
    expect(chromeModeToApproval("unknown")).toBeNull();
  });

  test("builds chrome/permissions/update payloads for global policy, all 6 domain lists, and removed origins", () => {
    const payloads = buildChromePermissionsUpdatePayloads(
      {
        permissions: {
          approval: "allow",
          history: "never",
          downloads: "ask",
          uploads: "never",
        },
        blockedDomains: ["evil.example"],
        allowedDomains: ["docs.example"],
        blockedDownloadDomains: ["untrusted.example"],
        allowedDownloadDomains: ["artifacts.example"],
        blockedUploadDomains: ["public.example"],
        allowedUploadDomains: ["drive.example"],
      },
      ["removed.example"],
    );

    expect(payloads[0]).toEqual({
      origin: CHROME_GLOBAL_POLICY_ORIGIN,
      perms: {
        mode: "control",
        inspect: false,
        interact: true,
        download: true,
        upload: false,
        alwaysAllow: true,
        policy: {
          approval: "allow",
          history: "never",
          downloads: "ask",
          uploads: "never",
        },
        domainLists: {
          blockedDomains: ["evil.example"],
          allowedDomains: ["docs.example"],
          blockedDownloadDomains: ["untrusted.example"],
          allowedDownloadDomains: ["artifacts.example"],
          blockedUploadDomains: ["public.example"],
          allowedUploadDomains: ["drive.example"],
        },
      },
    });

    const byOrigin = new Map(payloads.slice(1).map((entry) => [entry.origin, entry.perms]));
    expect(byOrigin.get("evil.example")).toMatchObject({
      blocked: true,
      interact: false,
      download: false,
      upload: false,
    });
    expect(byOrigin.get("docs.example")).toMatchObject({ blocked: false, alwaysAllow: true, interact: true });
    expect(byOrigin.get("untrusted.example")).toMatchObject({ download: false, downloadRule: "never" });
    expect(byOrigin.get("artifacts.example")).toMatchObject({ download: true, downloadRule: "allow" });
    expect(byOrigin.get("public.example")).toMatchObject({ upload: false, uploadRule: "never" });
    expect(byOrigin.get("drive.example")).toMatchObject({ upload: true, uploadRule: "allow" });
    expect(byOrigin.get("removed.example")).toMatchObject({ cleared: true });
  });

  test("parses chrome/permissions/list responses across global and per-origin records", () => {
    const parsed = parseChromePermissionsList({
      permissions: [
        {
          origin: "*",
          perms: {
            policy: {
              approval: "never",
              history: "allow",
              downloads: "never",
              uploads: "ask",
            },
            domainLists: {
              blockedDomains: ["https://Bad.Example/path"],
              allowedDomains: ["docs.example"],
              blockedDownloadDomains: [],
              allowedDownloadDomains: ["releases.example"],
              blockedUploadDomains: ["paste.example"],
              allowedUploadDomains: [],
            },
          },
        },
        {
          origin: "extra.example",
          alwaysAllow: true,
        },
      ],
    });

    expect(parsed).toEqual({
      permissions: {
        approval: "never",
        history: "allow",
        downloads: "never",
        uploads: "ask",
      },
      blockedDomains: ["bad.example"],
      allowedDomains: ["docs.example", "extra.example"],
      blockedDownloadDomains: [],
      allowedDownloadDomains: ["releases.example"],
      blockedUploadDomains: ["paste.example"],
      allowedUploadDomains: [],
    });
  });
});

describe("Computer use sync and hydration lifecycle", () => {
  test("syncComputerUseMode calls chrome/setMode with mapped mode", async () => {
    const calls: Array<{ method: string; params: unknown }> = [];
    await syncComputerUseMode("allow", async (method, params) => {
      calls.push({ method, params });
      return {};
    });

    expect(calls).toEqual([{ method: "chrome/setMode", params: { mode: "control" } }]);
  });

  test("syncComputerUsePolicy sends chrome/setMode and chrome/permissions/update for global and domain entries", async () => {
    const calls: Array<{ method: string; params: unknown }> = [];
    await syncComputerUsePolicy(
      {
        ...defaultComputerUsePolicy,
        permissions: { approval: "never", history: "ask", downloads: "allow", uploads: "ask" },
        allowedDomains: ["docs.example"],
      },
      {
        request: async (method, params) => {
          calls.push({ method, params });
          return {};
        },
      },
    );

    expect(calls.map((call) => call.method)).toEqual([
      "chrome/setMode",
      "chrome/permissions/update",
      "chrome/permissions/update",
    ]);
    expect(calls[0]?.params).toEqual({ mode: "observe" });
    expect((calls[1]?.params as { origin?: string } | undefined)?.origin).toBe("*");
    expect((calls[2]?.params as { origin?: string } | undefined)?.origin).toBe("docs.example");
  });

  test("flushes offline local edits automatically when Chrome connects", async () => {
    useComputerUseStore.getState().setPermission("approval", "allow");
    useComputerUseStore.getState().addDomain("blockedDomains", "https://Tracker.Example/ads");
    expect(useComputerUseStore.getState().pendingSync).toBe(true);

    const calls: Array<{ method: string; params: unknown }> = [];
    const outcome = await hydrateOrFlushComputerUsePolicy({
      request: async (method, params) => {
        calls.push({ method, params });
        return {};
      },
    });

    expect(outcome.action).toBe("flushed");
    expect(useComputerUseStore.getState().pendingSync).toBe(false);
    expect(calls.map((call) => call.method)).toEqual([
      "chrome/setMode",
      "chrome/permissions/update",
      "chrome/permissions/update",
    ]);
    expect(calls[0]?.params).toEqual({ mode: "control" });
    expect((calls[2]?.params as { origin?: string } | undefined)?.origin).toBe("tracker.example");
  });

  test("hydrates remote permissions via chrome/permissions/list when no local edits are pending", async () => {
    const calls: Array<{ method: string; params: unknown }> = [];
    const outcome = await hydrateOrFlushComputerUsePolicy({
      request: async (method, params) => {
        calls.push({ method, params });
        if (method === "chrome/permissions/list") {
          return {
            permissions: [
              {
                origin: "*",
                perms: {
                  policy: { approval: "never", history: "never", downloads: "ask", uploads: "ask" },
                  domainLists: {
                    blockedDomains: ["blocked.example"],
                    allowedDomains: ["trusted.example"],
                    blockedDownloadDomains: [],
                    allowedDownloadDomains: [],
                    blockedUploadDomains: [],
                    allowedUploadDomains: [],
                  },
                },
              },
            ],
          };
        }
        return {};
      },
    });

    expect(outcome.action).toBe("hydrated");
    expect(calls.map((call) => call.method)).toEqual(["chrome/permissions/list", "chrome/setMode"]);
    expect(calls[1]?.params).toEqual({ mode: "observe" });
    expect(useComputerUseStore.getState().permissions.approval).toBe("never");
    expect(useComputerUseStore.getState().allowedDomains).toEqual(["trusted.example"]);
    expect(useComputerUseStore.getState().blockedDomains).toEqual(["blocked.example"]);
    expect(useComputerUseStore.getState().pendingSync).toBe(false);
  });
});

describe("ChromeDetailScreen and SettingsBrowserPanel UI", () => {
  test("shows calm offline sync hint when disconnected and inline error with Retry when connected", () => {
    const disconnectedHtml = renderToStaticMarkup(
      React.createElement(ChromeDetailScreen, {
        connected: false,
        busy: false,
        error: null,
        syncError: null,
        onBack: () => undefined,
        onReinstall: () => undefined,
        onRemove: () => undefined,
        onPermissionChange: () => undefined,
        onAddDomain: () => undefined,
        onRemoveDomain: () => undefined,
        onRetrySync: () => undefined,
      }),
    );
    expect(disconnectedHtml).toContain("Saved locally · syncs when Chrome connects");
    expect(disconnectedHtml).not.toContain('role="alert"');

    const connectedErrorHtml = renderToStaticMarkup(
      React.createElement(ChromeDetailScreen, {
        connected: true,
        busy: false,
        error: null,
        syncError: "Extension timed out",
        onBack: () => undefined,
        onReinstall: () => undefined,
        onRemove: () => undefined,
        onPermissionChange: () => undefined,
        onAddDomain: () => undefined,
        onRemoveDomain: () => undefined,
        onRetrySync: () => undefined,
      }),
    );
    expect(connectedErrorHtml).not.toContain("Saved locally · syncs when Chrome connects");
    expect(connectedErrorHtml).toContain("Extension timed out");
    expect(connectedErrorHtml).toContain(">Retry<");
  });

  test("SettingsBrowserPanel removes stale developer copy and links to Settings > Computer use", () => {
    const html = renderToStaticMarkup(React.createElement(SettingsBrowserPanel));
    expect(html).not.toContain("../roder-chrome/dist");
    expect(html).not.toContain("currently useful for debugging");
    expect(html).not.toContain("Claude Desktop connector pattern");
    expect(html).toContain('href="/settings/computer-use"');
    expect(html).toContain("Manage Chrome permissions");
  });
});
