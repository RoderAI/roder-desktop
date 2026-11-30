import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { MarketplaceErrorBanner } from "../src/components/plugins/plugin-marketplace-views";
import { formatIpcError } from "../src/lib/ipc-error";

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
});

test("strips Electron IPC invocation prefixes and nested Error wrappers", () => {
  expect(
    formatIpcError(
      new Error(
        "Error invoking remote method 'roder:request': Error: Failed to refresh marketplace claude-plugins-official",
      ),
    ),
  ).toBe("Failed to refresh marketplace claude-plugins-official");

  expect(
    formatIpcError('Error invoking remote method "plugins:install": TypeError: Marketplace archive is corrupted'),
  ).toBe("Marketplace archive is corrupted");
});

test("strips verbose JSON-RPC prefixes and unwraps JSON-RPC error objects", () => {
  expect(
    formatIpcError(
      "Error invoking remote method 'roder:request': Error: JSON-RPC error -32603: Plugin source could not be cloned",
    ),
  ).toBe("Plugin source could not be cloned");

  expect(
    formatIpcError(
      'Error invoking remote method \'roder:request\': Error: {"error":{"code":-32601,"message":"Method not found: marketplaces/refresh"}}',
    ),
  ).toBe("Method not found: marketplaces/refresh");

  expect(formatIpcError('{"code":-32000,"message":"Rate limit exceeded"}')).toBe("Rate limit exceeded");
  expect(formatIpcError("RPC error (-32602): Invalid marketplace ID")).toBe("Invalid marketplace ID");
  expect(formatIpcError("[-32603]: Connection refused")).toBe("Connection refused");
});

test("preserves clean messages and handles non-Error values gracefully", () => {
  expect(formatIpcError("Connection failed: ECONNREFUSED")).toBe("Connection failed: ECONNREFUSED");
  expect(formatIpcError({ error: { message: "Error: Upstream timeout" } })).toBe("Upstream timeout");
  expect(formatIpcError({ message: "Error invoking remote method 'x': Error: Denied" })).toBe("Denied");
  expect(formatIpcError("")).toBe("An unexpected error occurred.");
  expect(formatIpcError(null)).toBe("An unexpected error occurred.");
  expect(formatIpcError(undefined)).toBe("An unexpected error occurred.");
});

test("plugins store formats Electron IPC errors via formatIpcError", async () => {
  const request = vi
    .fn<(method: string, params?: unknown) => Promise<unknown>>()
    .mockRejectedValue(
      new Error(
        "Error invoking remote method 'roder:request': Error: JSON-RPC error -32603: Network unreachable while syncing catalog",
      ),
    );
  globalThis.window = { roderDesktop: { request } } as unknown as Window & typeof globalThis;

  const { usePluginsStore } = await import("../src/stores/plugins-store");
  await usePluginsStore.getState().load();

  expect(usePluginsStore.getState().error).toBe("Network unreachable while syncing catalog");
  expect(usePluginsStore.getState().loading).toBe(false);
});

test("MarketplaceErrorBanner renders alert text with Retry and optional dismiss actions", () => {
  const html = renderToStaticMarkup(
    React.createElement(MarketplaceErrorBanner, {
      error: "Network unreachable while syncing catalog",
      loading: false,
      onRetry: () => {},
      onDismiss: () => {},
    }),
  );

  expect(html).toContain('role="alert"');
  expect(html).toContain("Network unreachable while syncing catalog");
  expect(html).toContain("Retry");
  expect(html).toContain('aria-label="Dismiss error"');
});
