import { isAbsolute, join } from "node:path";

/**
 * Dev and test override for the Chromium profile ("userData") directory. Only dev apps honour it
 * (live reload and the packaged dev build), and only as an absolute path. `scripts/e2e-roders.mjs`
 * sets it to a throwaway directory so a test run never reads or writes a real profile.
 */
export const userDataDirEnv = "RODER_DESKTOP_USER_DATA_DIR";

/** The profile directory to set, or null to keep Electron's default (the release app). */
export function resolveUserDataDir(options: {
  env: NodeJS.ProcessEnv;
  appData: string;
  devApp: boolean;
  packagedDev: boolean;
}): string | null {
  if (!options.devApp) return null;
  const override = options.env[userDataDirEnv]?.trim();
  if (override && isAbsolute(override)) return override;
  // Keep the live-reload, packaged dev, and release Chromium profiles separate.
  return join(options.appData, options.packagedDev ? "Roder Dev Build" : "Roder Dev");
}
