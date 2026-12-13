import type { SystemPreferences } from "electron";
import { expect, it, vi } from "vitest";
import {
  openMacComputerUseSettings,
  openMacFullDiskAccessSettings,
  readMacComputerUsePermissions,
} from "../electron/onboarding/macos-computer-use";

it("checks the Desktop host without prompting", () => {
  const checks = {
    isTrustedAccessibilityClient: vi.fn<SystemPreferences["isTrustedAccessibilityClient"]>(() => true),
    getMediaAccessStatus: vi.fn<SystemPreferences["getMediaAccessStatus"]>(() => "denied"),
  };
  expect(readMacComputerUsePermissions("darwin", checks)).toEqual({ accessibility: true, screenRecording: false });
  expect(checks.isTrustedAccessibilityClient).toHaveBeenCalledWith(false);
  expect(checks.getMediaAccessStatus).toHaveBeenCalledWith("screen");
});

it("preserves an independently verified screen grant if Accessibility is unavailable", () => {
  expect(
    readMacComputerUsePermissions("darwin", {
      isTrustedAccessibilityClient: () => {
        throw new Error("unavailable");
      },
      getMediaAccessStatus: () => "granted",
    }),
  ).toEqual({
    accessibility: null,
    screenRecording: true,
  });
});

it("never probes macOS permissions on other platforms", () => {
  const checks = {
    isTrustedAccessibilityClient: vi.fn<SystemPreferences["isTrustedAccessibilityClient"]>(),
    getMediaAccessStatus: vi.fn<SystemPreferences["getMediaAccessStatus"]>(),
  };
  expect(readMacComputerUsePermissions("linux", checks)).toEqual({
    accessibility: null,
    screenRecording: null,
  });
  expect(checks.isTrustedAccessibilityClient).not.toHaveBeenCalled();
  expect(checks.getMediaAccessStatus).not.toHaveBeenCalled();
});

it("opens only the two intended macOS settings panes", async () => {
  const urls: string[] = [];
  const open = async (url: string) => {
    urls.push(url);
  };
  await openMacComputerUseSettings("darwin", "accessibility", open);
  await openMacComputerUseSettings("darwin", "screenRecording", open);
  await expect(openMacComputerUseSettings("darwin", "other", open)).rejects.toThrow("Unknown computer-use permission");
  await expect(openMacComputerUseSettings("linux", "accessibility", open)).rejects.toThrow("only available on macOS");
  expect(urls).toEqual([
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
    "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
  ]);
});

it("opens the Full Disk Access pane only on macOS", async () => {
  const open = vi.fn<(url: string) => Promise<void>>(async () => {});
  await openMacFullDiskAccessSettings("darwin", "26.6.1", open);
  await openMacFullDiskAccessSettings("darwin", "12.7.6", open);
  await expect(openMacFullDiskAccessSettings("win32", "10.0.0", open)).rejects.toThrow("only available on macOS");
  expect(open.mock.calls).toEqual([
    ["x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_AllFiles"],
    ["x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"],
  ]);
});
