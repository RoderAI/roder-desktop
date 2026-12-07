import { spawn } from "node:child_process";
import { constants as fsConstants, accessSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { locateClaudeCli } from "../onboarding/claude-cli";
import type { AgentBackendId, ExternalAgentBackendId } from "./desktop-backend";

export type AntigravitySetupMode = "login" | "install";

export type FindRuntimeOptions = {
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  platform?: NodeJS.Platform;
  arch?: string;
};

const LOGOUT_TIMEOUT_MS = 45_000;

export const BACKEND_META: Record<AgentBackendId, { name: string; description: string }> = {
  roder: {
    name: "Roder",
    description: "Native Roder runtime with all your configured model providers.",
  },
  codex: {
    name: "Codex",
    description: "OpenAI Codex agent backend via the Codex CLI app-server.",
  },
  antigravity: {
    name: "Antigravity",
    description: "Google Antigravity agent backend via the official agy CLI.",
  },
  "claude-code": {
    name: "Claude Code",
    description: "Interactive Claude Code CLI with its native tools, workflows, and subagents.",
  },
  pi: {
    name: "Pi",
    description: "Pi coding agent with its own providers, extensions, and saved sessions.",
  },
};

export function antigravityTargetsForPlatform(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string[] {
  const osName =
    platform === "darwin" ? "darwin" : platform === "linux" ? "linux" : platform === "win32" ? "windows" : null;
  const cpuName = arch === "x64" ? "amd64" : arch === "arm64" ? "arm64" : null;
  if (!osName || !cpuName) {
    return [];
  }
  if (osName === "linux") {
    return [`${osName}_${cpuName}`, `${osName}_${cpuName}_musl`];
  }
  return [`${osName}_${cpuName}`];
}

function isRunnableFile(filePath: string, platform: NodeJS.Platform): boolean {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile() || stat.size === 0) {
      return false;
    }
    if (platform === "win32") {
      return true;
    }
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function commonUserBinDirs(homeDir: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === "win32") {
    const appData = env.APPDATA?.trim();
    const localAppData = env.LOCALAPPDATA?.trim();
    return [
      ...(appData ? [join(appData, "npm")] : []),
      ...(localAppData ? [join(localAppData, "Programs", "antigravity"), join(localAppData, "Programs", "codex")] : []),
      join(homeDir, ".local", "bin"),
    ];
  }
  return [
    join(homeDir, ".local", "bin"),
    join(homeDir, ".local", "share", "mise", "shims"),
    join(homeDir, ".local", "share", "mise", "command-wrappers", "bin"),
    join(homeDir, ".npm-global", "bin"),
    join(homeDir, ".volta", "bin"),
    join(homeDir, ".bun", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
}

function searchExecutableInPath(names: string[], options: FindRuntimeOptions): string | null {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? homedir();
  const platform = options.platform ?? process.platform;

  const rawPath = env.PATH || env.Path || "";
  const pathDirs = rawPath
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const seen = new Set(pathDirs);
  const dirs = [...pathDirs];
  for (const dir of commonUserBinDirs(homeDir, platform, env)) {
    if (!seen.has(dir)) {
      seen.add(dir);
      dirs.push(dir);
    }
  }
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = join(dir, name);
      if (isRunnableFile(candidate, platform)) {
        return candidate;
      }
    }
  }
  return null;
}

function findManagedAntigravityRuntime(rootDir: string, platform: NodeJS.Platform, arch: string): string | null {
  const executable = platform === "win32" ? "agy.exe" : "antigravity";
  for (const target of antigravityTargetsForPlatform(platform, arch)) {
    const targetRoot = join(rootDir, "tools", "antigravity", target);
    const activePath = join(targetRoot, "active.json");
    try {
      const raw = readFileSync(activePath, "utf8");
      if (raw.length > 4096) {
        continue;
      }
      const parsed = JSON.parse(raw) as { release?: unknown };
      const release = typeof parsed?.release === "string" ? parsed.release : "";
      if (!release || release.startsWith(".") || !/^[A-Za-z0-9.-]+$/u.test(release)) {
        continue;
      }
      const candidate = join(targetRoot, "versions", release, executable);
      if (isRunnableFile(candidate, platform)) {
        return candidate;
      }
    } catch {
      // Missing or unreadable managed target — continue searching fallbacks.
    }
  }
  return null;
}

export function findAntigravityRuntime(options: FindRuntimeOptions = {}): string | null {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? homedir();
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;

  const roderRoot = env.RODER_CONFIG_DIR?.trim() || env.RODER_DATA_DIR?.trim() || join(homeDir, ".roder");
  const managed = findManagedAntigravityRuntime(roderRoot, platform, arch);
  if (managed) {
    return managed;
  }

  const names = platform === "win32" ? ["agy.exe", "agy.cmd", "agy.bat", "agy"] : ["agy"];
  return searchExecutableInPath(names, options);
}

export function findCodexRuntime(options: FindRuntimeOptions = {}): string | null {
  const platform = options.platform ?? process.platform;
  const names = platform === "win32" ? ["codex.exe", "codex.cmd", "codex.bat", "codex"] : ["codex"];
  return searchExecutableInPath(names, options);
}

export function findExternalBackendRuntime(
  backend: ExternalAgentBackendId,
  options: FindRuntimeOptions = {},
): string | null {
  if (backend === "claude-code") {
    const env = options.env ?? process.env;
    const platform = options.platform ?? process.platform;
    const override = env.RODER_CLAUDE_CODE_CLI_PATH?.trim();
    if (override) return isRunnableFile(override, platform) ? override : null;
    return locateClaudeCli({ env, platform, homeDir: options.homeDir ?? homedir() })?.path ?? null;
  }
  if (backend === "pi") {
    return searchExecutableInPath(
      (options.platform ?? process.platform) === "win32" ? ["pi.exe", "pi.cmd"] : ["pi"],
      options,
    );
  }
  return backend === "codex" ? findCodexRuntime(options) : findAntigravityRuntime(options);
}

/** Prepends a discovered CLI directory onto PATH so packaged Finder/Dock launches can spawn it. */
export function runtimePathExtraEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  runtimePath: string | null,
): Record<string, string> {
  if (!runtimePath) {
    return {};
  }
  const dir = dirname(runtimePath);
  const currentPath = baseEnv.PATH || baseEnv.Path || "";
  const entries = currentPath
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.includes(dir)) {
    return {};
  }
  return { PATH: currentPath ? `${dir}${delimiter}${currentPath}` : dir };
}

export function resolveAntigravitySetupCommand(options: {
  binaryPath: string;
  runtimePath: string | null;
  mode?: AntigravitySetupMode;
}): { executable: string; args: string[]; mode: AntigravitySetupMode } {
  const effectiveMode: AntigravitySetupMode = options.mode === "install" || !options.runtimePath ? "install" : "login";
  return {
    executable: options.binaryPath,
    args: effectiveMode === "install" ? ["--backend", "antigravity"] : ["auth", "login", "antigravity"],
    mode: effectiveMode,
  };
}

export function resolveCodexSetupCommand(options: { runtimePath: string | null }): {
  executable: string;
  args: string[];
} {
  if (!options.runtimePath) {
    throw new Error(
      "Codex CLI (`codex`) was not found on this machine. Install it first (e.g. `npm i -g @openai/codex`), then click Check connection.",
    );
  }
  return {
    executable: options.runtimePath,
    args: ["login"],
  };
}

export function runExternalBackendLogoutCli(
  backend: ExternalAgentBackendId,
  options: { roderBinaryPath: string; env?: NodeJS.ProcessEnv },
): Promise<void> {
  const env = options.env ?? process.env;
  const runtimePath = findExternalBackendRuntime(backend, { env });
  const command =
    backend === "antigravity"
      ? { executable: options.roderBinaryPath, args: ["auth", "logout", "antigravity"] }
      : runtimePath && { executable: runtimePath, args: backend === "claude-code" ? ["auth", "logout"] : ["logout"] };
  if (!command) {
    return Promise.resolve();
  }
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command.executable, command.args, {
      cwd: process.cwd(),
      env: { ...env, ...runtimePathExtraEnv(env, runtimePath), RODER_DESKTOP: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      child.kill();
      rejectPromise(new Error(`${BACKEND_META[backend].name} sign-out timed out.`));
    }, LOGOUT_TIMEOUT_MS);

    child.once("error", (error) => {
      clearTimeout(timer);
      rejectPromise(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolvePromise();
      } else {
        rejectPromise(
          new Error(stderr.trim() || `${BACKEND_META[backend].name} sign-out exited with code ${code ?? "unknown"}.`),
        );
      }
    });
  });
}
