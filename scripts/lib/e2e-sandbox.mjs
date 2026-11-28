// Isolation for scripts/e2e-roders.mjs: a throwaway home, Chromium profile, engine state
// directory and scratch git repository, all under one temp directory, plus the evidence that
// the real profiles were left alone.

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "./roder-distro.mjs";

/** The real profile directories a run must never touch. */
export function realProfileDirs(home = homedir()) {
  const appSupport = join(home, "Library", "Application Support");
  return ["Roder", "Roder Dev", "Roder Dev Build"].map((name) => join(appSupport, name));
}

/**
 * A fingerprint of a directory tree from file metadata only (relative path, size, modification
 * time). No file content is read.
 */
export function snapshotDir(root) {
  if (!existsSync(root)) return { exists: false, entries: 0, newestMtime: null, listingSha256: null };
  const lines = [];
  let newest = 0;
  const walk = (dir, relative) => {
    let names;
    try {
      names = readdirSync(dir).sort();
    } catch {
      lines.push(`${relative}/\tunreadable`);
      return;
    }
    for (const name of names) {
      const path = join(dir, name);
      const rel = relative ? `${relative}/${name}` : name;
      let stat;
      try {
        stat = lstatSync(path);
      } catch {
        continue; // Removed while walking: a running app owns this profile.
      }
      if (stat.isDirectory()) {
        walk(path, rel);
      } else {
        lines.push(`${rel}\t${stat.size}\t${Math.round(stat.mtimeMs)}`);
        newest = Math.max(newest, stat.mtimeMs);
      }
    }
  };
  walk(root, "");
  return {
    exists: true,
    entries: lines.length,
    newestMtime: newest ? new Date(newest).toISOString() : null,
    listingSha256: createHash("sha256").update(lines.join("\n")).digest("hex"),
  };
}

/** Process ids whose command line mentions `needle`. */
export function processesMatching(needle) {
  try {
    return execFileSync("pgrep", ["-f", needle], { encoding: "utf8" })
      .split("\n")
      .map((line) => Number(line.trim()))
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** A process and everything it started, however deep (Electron helpers, the engine, tools). */
export function processTree(rootPid) {
  let table = "";
  try {
    table = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" });
  } catch {
    return [rootPid];
  }
  const children = new Map();
  for (const line of table.split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (pid && ppid) children.set(ppid, [...(children.get(ppid) ?? []), pid]);
  }
  const tree = [];
  for (const queue = [rootPid]; queue.length;) {
    const pid = queue.shift();
    tree.push(pid);
    queue.push(...(children.get(pid) ?? []));
  }
  return tree;
}

/** Open files of the given processes that sit under any of `roots`. */
export function openFilesUnder(pids, roots) {
  if (!pids.length) return [];
  let output = "";
  try {
    output = execFileSync("lsof", ["-Fn", "-p", pids.join(",")], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    output = String(error.stdout ?? "");
  }
  return output
    .split("\n")
    .filter((line) => line.startsWith("n"))
    .map((line) => line.slice(1))
    .filter((path) => roots.some((root) => path === root || path.startsWith(`${root}/`)));
}

export function git(cwd, args, options = {}) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      // Never read the user's git configuration (signing, hooks, templates).
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_TERMINAL_PROMPT: "0",
    },
    ...options,
  }).trim();
}

/**
 * Lays out the sandbox:
 *
 *   <root>/home                              HOME for the app and everything it starts
 *   <root>/home/.roder                       the engine's state (RODER_DATA_DIR / RODER_CONFIG_DIR)
 *   <root>/home/.roder/auth -> authDir       the engine's sign-in store, linked, never copied
 *   <root>/home/Library/Keychains -> ...     only with keychainDir, for the Claude Code CLI
 *   <root>/home/projects/roders-e2e-scratch  the project
 *   <root>/origin.git                        its bare origin
 *   <root>/userData                          the Chromium profile (RODER_DESKTOP_USER_DATA_DIR)
 */
export function createSandbox({ authDir, keychainDir }) {
  // /tmp rather than the per-user temp directory, whose name would show in screenshots of paths.
  const root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "roders-e2e-")));
  const home = join(root, "home");
  const engineDir = join(home, ".roder");
  const userData = join(root, "userData");
  const origin = join(root, "origin.git");
  const scratch = join(home, "projects", "roders-e2e-scratch");
  for (const dir of [engineDir, userData, scratch]) mkdirSync(dir, { recursive: true });

  if (authDir && existsSync(authDir)) symlinkSync(authDir, join(engineDir, "auth"), "dir");
  // The Claude Code CLI keeps its sign-in in the macOS login keychain, which is found through
  // HOME. Linking the keychain directory lets the CLI in the sandbox use that sign-in.
  if (keychainDir && existsSync(keychainDir)) {
    mkdirSync(join(home, "Library"), { recursive: true });
    symlinkSync(keychainDir, join(home, "Library", "Keychains"), "dir");
  }
  // Skip first-run onboarding; the flow under test starts at the project picker.
  writeFileSync(
    join(engineDir, "desktop-onboarding.json"),
    `${JSON.stringify({ version: 1, onboarded: true, completed_at: new Date().toISOString() }, null, 2)}\n`,
    { mode: 0o600 },
  );

  git(root, ["init", "--bare", "--initial-branch=main", origin]);
  git(scratch, ["init", "--initial-branch=main"]);
  git(scratch, ["config", "user.name", "Roders E2E"]);
  git(scratch, ["config", "user.email", "roders-e2e@example.invalid"]);
  git(scratch, ["config", "commit.gpgsign", "false"]);
  writeFileSync(
    join(scratch, "README.md"),
    "# Roders e2e scratch\n\nA throwaway project for scripts/e2e-roders.mjs.\n",
  );
  git(scratch, ["add", "README.md"]);
  git(scratch, ["commit", "-m", "Initial commit"]);
  git(scratch, ["remote", "add", "origin", origin]);
  git(scratch, ["push", "-u", "origin", "main"]);
  git(scratch, ["remote", "set-head", "origin", "main"]);

  return { root, home, engineDir, userData, origin, scratch };
}

/** HEAD, branch, status and file list of a checkout, to prove it did not change. */
export function checkoutState(path) {
  return {
    head: git(path, ["rev-parse", "HEAD"]),
    branch: git(path, ["rev-parse", "--abbrev-ref", "HEAD"]),
    status: git(path, ["status", "--porcelain"]),
    files: git(path, ["ls-files"]),
    untracked: readdirSync(path)
      .filter((name) => name !== ".git")
      .sort()
      .join("\n"),
  };
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * Starts the dev app (`electron-forge start`) against the sandbox. HOME points at the sandbox so
 * nothing the app derives from the home directory (the engine's `~/.roder`, the project picker's
 * root, git and CLI configuration) reaches the real one.
 */
export function launchApp({ sandbox, cdpPort, logPath }) {
  const env = {
    ...process.env,
    HOME: sandbox.home,
    RODER_DESKTOP_USER_DATA_DIR: sandbox.userData,
    RODER_DESKTOP_CDP_PORT: String(cdpPort),
    RODER_DATA_DIR: sandbox.engineDir,
    RODER_CONFIG_DIR: sandbox.engineDir,
    GIT_TERMINAL_PROMPT: "0",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const log = logPath ? openSync(logPath, "w") : "ignore";
  const child = spawn(
    "pnpm",
    // The mock keychain keeps Chromium's safeStorage away from the real "Roder Dev" keychain item.
    // The other two keep a covered or minimised window painting, so screenshots still work.
    [
      "exec",
      "electron-forge",
      "start",
      "--",
      "--use-mock-keychain",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
    ],
    { cwd: repoRoot, env, detached: true, stdio: ["ignore", log, log] },
  );
  return {
    child,
    stop: async () => {
      if (child.exitCode !== null) return;
      const tree = processTree(child.pid);
      const exited = new Promise((resolve) => child.once("exit", resolve));
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        return;
      }
      const timer = setTimeout(() => {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // Already gone.
        }
      }, 15_000);
      await exited;
      clearTimeout(timer);
      // Anything that left the process group (a detached helper) goes too.
      for (const pid of tree) {
        try {
          process.kill(pid, "SIGTERM");
        } catch {
          // Already gone.
        }
      }
    },
  };
}
