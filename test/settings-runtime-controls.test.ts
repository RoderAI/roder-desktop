import React, { type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import {
  effectiveGeneralReasoning,
  formatSearchIndexSummary,
  generalReasoningOptionsFor,
  reasoningLabel,
} from "../src/components/settings-general-panel";
import { ModelVisibilityRow, parseContextWindowOverride } from "../src/components/settings-models-panel";
import { PlanLimitCard, isProviderSignInMessage } from "../src/components/settings-usage-panel";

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

type RoderRequest = (method: string, params?: Record<string, unknown>) => Promise<unknown>;

async function loadRoderIpc(request: RoderRequest) {
  vi.resetModules();
  globalThis.window = {
    roderDesktop: {
      request,
      onNotification: () => () => undefined,
      onStderr: () => () => undefined,
    },
  } as unknown as Window & typeof globalThis;
  return (await import("../src/lib/roder-ipc")).roderIpc;
}

describe("Engine runtime IPC wrappers", () => {
  test("send exact snake_case settings/set_* and camelCase search_index/* & chrome/* wire contracts", async () => {
    const calls: Array<{ method: string; params: unknown }> = [];
    const roderIpc = await loadRoderIpc(async (method, params) => {
      calls.push({ method, params });
      return {};
    });

    await roderIpc.setWebSearch({ mode: "live", externalProvider: "tavily" });
    await roderIpc.setSearchIndex(true);
    await roderIpc.setShell("/bin/zsh");
    await roderIpc.setFileBackedDynamicContext(true);
    await roderIpc.setModelContextWindow(200_000);
    await roderIpc.setModelContextWindow(null);
    await roderIpc.searchIndexStatus("/repo");
    await roderIpc.rebuildSearchIndex("/repo");
    await roderIpc.clearSearchIndex("/repo");
    await roderIpc.chromeSetMode("control");
    await roderIpc.chromeListPermissions("example.com");
    await roderIpc.chromeUpdatePermissions("*", { mode: "control" });

    expect(JSON.parse(JSON.stringify(calls))).toEqual([
      { method: "settings/set_web_search", params: { mode: "live", external_provider: "tavily" } },
      { method: "settings/set_search_index", params: { enabled: true } },
      { method: "settings/set_shell", params: { shell: "/bin/zsh" } },
      { method: "settings/set_file_backed_dynamic_context", params: { enabled: true } },
      { method: "settings/set_model_context_window", params: { model_context_window: 200_000 } },
      { method: "settings/set_model_context_window", params: { model_context_window: null } },
      { method: "search_index/status", params: { workspace: "/repo" } },
      { method: "search_index/rebuild", params: { workspace: "/repo" } },
      { method: "search_index/clear", params: { workspace: "/repo" } },
      { method: "chrome/setMode", params: { mode: "control" } },
      { method: "chrome/permissions/list", params: { origin: "example.com" } },
      { method: "chrome/permissions/update", params: { origin: "*", perms: { mode: "control" } } },
    ]);
  });
});

describe("General settings reasoning filtering & search index formatting", () => {
  test("filters reasoning efforts to the active default model and falls back when undeclared", () => {
    const model = {
      defaultReasoningEffort: "medium",
      reasoningEfforts: ["low", "medium", "high"],
    };
    expect(generalReasoningOptionsFor(model, "ultra")).toEqual(["low", "medium", "high"]);
    expect(effectiveGeneralReasoning(model, "ultra")).toBe("medium");
    expect(effectiveGeneralReasoning(model, "high")).toBe("high");

    expect(generalReasoningOptionsFor(undefined, "medium")).toEqual(["low", "medium", "high", "xhigh", "ultra"]);
    expect(generalReasoningOptionsFor({ reasoningEfforts: [] }, "minimal")).toEqual([
      "low",
      "medium",
      "high",
      "xhigh",
      "ultra",
      "minimal",
    ]);
    expect(reasoningLabel("xhigh")).toBe("Extra high");
    expect(reasoningLabel("none")).toBe("None");
  });

  test("formats semantic code index status cleanly", () => {
    expect(formatSearchIndexSummary(null)).toBe("Status unavailable");
    expect(
      formatSearchIndexSummary({
        state: "ready",
        enabled: true,
        workspace: "/repo",
        storeDir: "/repo/.roder/index",
        documentCount: 420,
        indexBytes: 2 * 1024 * 1024,
        stale: false,
      }),
    ).toBe("Ready · 420 docs · 2.0 MB");
    expect(
      formatSearchIndexSummary({
        state: "disabled",
        enabled: false,
        workspace: "/repo",
        storeDir: "/repo/.roder/index",
        stale: false,
      }),
    ).toBe("Disabled");
  });
});

describe("Models settings Base UI Switch & context window override", () => {
  test("parses model context window override values", () => {
    expect(parseContextWindowOverride("")).toEqual({ ok: true, value: null });
    expect(parseContextWindowOverride("   ")).toEqual({ ok: true, value: null });
    expect(parseContextWindowOverride("200000")).toEqual({ ok: true, value: 200_000 });
    expect(parseContextWindowOverride("0").ok).toBe(false);
    expect(parseContextWindowOverride("-100").ok).toBe(false);
    expect(parseContextWindowOverride("12.5").ok).toBe(false);
    expect(parseContextWindowOverride("abc").ok).toBe(false);
  });

  test("ModelVisibilityRow uses Base UI Switch without nested buttons", () => {
    const html = renderToStaticMarkup(
      React.createElement(ModelVisibilityRow, {
        model: {
          id: "claude-sonnet-4",
          name: "Claude Sonnet 4",
          modelProvider: "anthropic",
        },
        selected: true,
        visible: true,
        disabled: false,
        onToggle: () => undefined,
      }),
    );

    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-label="Show Claude Sonnet 4 in composer"');
    expect(html).not.toMatch(/<button[^>]*>.*<button/u);
  });
});

describe("Usage plan limits sign-in links", () => {
  test("renders sign-in messages as clickable links to /settings/providers", () => {
    expect(isProviderSignInMessage("Sign in to Claude Code to see its plan limits.")).toBe(true);
    expect(isProviderSignInMessage("Sign in to Codex to see its plan limits.")).toBe(true);
    expect(isProviderSignInMessage("API keys have no plan usage")).toBe(false);

    const signInHtml = renderToStaticMarkup(
      React.createElement(PlanLimitCard, {
        now: Date.parse("2026-11-30T12:00:00Z"),
        provider: {
          id: "claude-code",
          label: "Claude Code",
          plan: null,
          windows: [],
          source: null,
          readAt: null,
          message: "Sign in to Claude Code to see its plan limits.",
        },
      }),
    );
    expect(signInHtml).toContain("<a ");
    expect(signInHtml).toContain('href="/settings/providers"');
    expect(signInHtml).toContain("Sign in to Claude Code to see its plan limits.");

    const apiKeyHtml = renderToStaticMarkup(
      React.createElement(PlanLimitCard, {
        now: Date.parse("2026-11-30T12:00:00Z"),
        provider: {
          id: "codex",
          label: "Codex",
          plan: null,
          windows: [],
          source: null,
          readAt: null,
          message: "API keys have no plan usage",
        },
      }),
    );
    expect(apiKeyHtml).not.toContain('href="/settings/providers"');
    expect(apiKeyHtml).toContain("API keys have no plan usage");
  });
});
