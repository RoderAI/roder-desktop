import type { SystemPreferences } from "electron";
import type { MacComputerUsePermissions } from "../../src/lib/macos-computer-use";

export function readMacComputerUsePermissions(
  platform: NodeJS.Platform,
  checks: Pick<SystemPreferences, "isTrustedAccessibilityClient" | "getMediaAccessStatus">,
): MacComputerUsePermissions {
  const result: MacComputerUsePermissions = { accessibility: null, screenRecording: null };
  if (platform !== "darwin") return result;
  try {
    result.accessibility = checks.isTrustedAccessibilityClient(false);
  } catch {
    // Screen Recording can still be checked independently.
  }
  try {
    const screen = checks.getMediaAccessStatus("screen");
    if (screen !== "unknown") result.screenRecording = screen === "granted";
  } catch {
    // Leave unavailable status unverified.
  }
  return result;
}

export async function openMacComputerUseSettings(
  platform: NodeJS.Platform,
  permission: unknown,
  open: (url: string) => Promise<void>,
): Promise<void> {
  if (platform !== "darwin") throw new Error("These privacy settings are only available on macOS.");
  const pane =
    permission === "accessibility"
      ? "Privacy_Accessibility"
      : permission === "screenRecording"
        ? "Privacy_ScreenCapture"
        : null;
  if (!pane) throw new Error("Unknown computer-use permission.");
  await open(`x-apple.systempreferences:com.apple.preference.security?${pane}`);
}

export async function openMacFullDiskAccessSettings(
  platform: NodeJS.Platform,
  systemVersion: string,
  open: (url: string) => Promise<void>,
): Promise<void> {
  if (platform !== "darwin") throw new Error("Full Disk Access is only available on macOS.");
  const pane =
    Number.parseInt(systemVersion, 10) < 13
      ? "com.apple.preference.security"
      : "com.apple.settings.PrivacySecurity.extension";
  await open(`x-apple.systempreferences:${pane}?Privacy_AllFiles`);
}
