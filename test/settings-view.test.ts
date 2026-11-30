import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RightWorkspacePanelShell } from "../src/components/right-workspace-panel-shell";
import { SettingsView } from "../src/components/settings-view";
import { Switch } from "../src/components/ui/switch";

describe("SettingsView, Switch, and RightWorkspacePanelShell a11y", () => {
  it("omits unbuilt placeholder tabs, applies pt-14 only on darwin, and uses lightweight active fill", () => {
    const linuxHtml = renderToStaticMarkup(
      React.createElement(SettingsView, {
        section: "appearance",
        platform: "linux",
        onClose: () => {},
        onSectionChange: () => {},
      }),
    );
    expect(linuxHtml).not.toContain(">Configuration</button>");
    expect(linuxHtml).not.toContain(">Personalization</button>");
    expect(linuxHtml).not.toContain(">Git</button>");
    expect(linuxHtml).toContain("bg-sidebar-active/20");
    expect(linuxHtml).toContain("pt-4");
    expect(linuxHtml).not.toContain("pt-14");

    const darwinHtml = renderToStaticMarkup(
      React.createElement(SettingsView, {
        section: "appearance",
        platform: "darwin",
        onClose: () => {},
        onSectionChange: () => {},
      }),
    );
    expect(darwinHtml).toContain("pt-14");
  });

  it("renders Switch with role=switch, aria-checked, and visible focus ring", () => {
    const checkedHtml = renderToStaticMarkup(
      React.createElement(Switch, {
        checked: true,
        "aria-label": "Enable feature",
        onCheckedChange: () => {},
      }),
    );
    expect(checkedHtml).toContain('role="switch"');
    expect(checkedHtml).toContain('aria-checked="true"');
    expect(checkedHtml).toContain("focus-visible:ring-2");
    expect(checkedHtml).toContain("focus-visible:ring-ring");

    const uncheckedHtml = renderToStaticMarkup(
      React.createElement(Switch, {
        checked: false,
        "aria-label": "Enable feature",
        onCheckedChange: () => {},
      }),
    );
    expect(uncheckedHtml).toContain('aria-checked="false"');
  });

  it("marks closed RightWorkspacePanelShell inert, aria-hidden, and invisible", () => {
    const closedHtml = renderToStaticMarkup(
      React.createElement(RightWorkspacePanelShell, {
        open: false,
        tabs: [],
        activePanel: null,
        entries: [],
        onAddPanel: () => {},
        onClosePanel: () => {},
        onSelectPanel: () => {},
        renderPanel: () => null,
      }),
    );
    expect(closedHtml).toContain('aria-hidden="true"');
    expect(closedHtml).toContain("inert");
    expect(closedHtml).toContain("invisible pointer-events-none");
  });
});
