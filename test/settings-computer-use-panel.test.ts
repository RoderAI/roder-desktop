import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test } from "vitest";
import {
  ComputerUseOverviewScreen,
  resolveChromeToggleEnabled,
  shouldDisableUnpairedChrome,
  type ChromeStatus,
} from "../src/components/settings-computer-use-panel";
import { useComputerUseStore } from "../src/stores/computer-use-store";

const unpaired: ChromeStatus = { enabled: true, connected: false, clientCount: 0 };
const paired: ChromeStatus = { enabled: true, connected: true, clientCount: 1 };

function renderOverview(status: ChromeStatus, userEnabled: boolean): string {
  const enabled = resolveChromeToggleEnabled({
    connected: status.connected,
    engineEnabled: status.enabled,
    userEnabled,
  });
  return renderToStaticMarkup(
    React.createElement(ComputerUseOverviewScreen, {
      connected: status.connected,
      enabled,
      bridgeRunning: false,
      loading: false,
      busy: false,
      error: null,
      onManage: () => undefined,
      onToggleEnabled: () => undefined,
    }),
  );
}

function switchChecked(html: string): string | undefined {
  const tag = /<[^>]*role="switch"[^>]*>/u.exec(html)?.[0];
  return tag ? /aria-checked="(true|false)"/u.exec(tag)?.[1] : undefined;
}

beforeEach(() => {
  useComputerUseStore.setState({ chromeEnabled: false });
});

test("an unpaired engine default of enabled renders the Chrome switch unchecked", () => {
  const html = renderOverview(unpaired, useComputerUseStore.getState().chromeEnabled);
  expect(switchChecked(html)).toBe("false");
  expect(html).toContain("Not connected");
});

test("an unpaired engine default is synced to chrome/disable until the user opts in", () => {
  expect(shouldDisableUnpairedChrome(unpaired, false)).toBe(true);
  expect(shouldDisableUnpairedChrome(unpaired, true)).toBe(false);
  expect(shouldDisableUnpairedChrome({ ...unpaired, enabled: false }, false)).toBe(false);
  expect(shouldDisableUnpairedChrome(paired, false)).toBe(false);
});

test("a paired extension renders the Chrome switch checked", () => {
  expect(switchChecked(renderOverview(paired, false))).toBe("true");
  expect(resolveChromeToggleEnabled({ connected: true, engineEnabled: false, userEnabled: true })).toBe(false);
});

test("explicit user toggles flip the switch for an unpaired extension", () => {
  const { setChromeEnabled } = useComputerUseStore.getState();

  setChromeEnabled(true);
  expect(useComputerUseStore.getState().chromeEnabled).toBe(true);
  const on = renderOverview(unpaired, useComputerUseStore.getState().chromeEnabled);
  expect(switchChecked(on)).toBe("true");
  expect(on).toContain("Extension not paired");

  setChromeEnabled(false);
  expect(useComputerUseStore.getState().chromeEnabled).toBe(false);
  expect(switchChecked(renderOverview(unpaired, useComputerUseStore.getState().chromeEnabled))).toBe("false");
  // The engine still reports enabled, so a later enable must read as on only after opt-in.
  expect(resolveChromeToggleEnabled({ connected: false, engineEnabled: false, userEnabled: true })).toBe(false);
});
