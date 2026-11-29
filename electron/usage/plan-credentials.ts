import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { join } from "node:path";

/**
 * The active CLI login, read where the CLI keeps it. The token is held only for the one usage
 * request it is read for: it is never copied, saved, logged or refreshed.
 */
export type LiveLogin = {
  token: string;
  /** Codex's ChatGPT account, sent back as `chatgpt-account-id`. */
  accountId?: string | null;
  /** Claude Code's subscription from its own credential blob, for example "Max 20×". */
  plan?: string | null;
};

/**
 * `keychain-denied`: a Claude Code login is in the Keychain but macOS would not hand it over.
 * `keychain-unreadable`: the Keychain entry is not JSON. `api-key`: Codex signed in with an API
 * key, which has no plan windows.
 */
export type LoginProblem = "keychain-denied" | "keychain-unreadable" | "api-key";

export type LoginRead = { login: LiveLogin | null; problem: LoginProblem | null };

/** Runs `/usr/bin/security`; resolves with its exit status and stdout. */
export type SecurityExec = (args: string[]) => Promise<{ ok: boolean; stdout: string }>;

export type CredentialEnvironment = {
  env: NodeJS.ProcessEnv;
  home: string;
  platform: NodeJS.Platform;
  security?: SecurityExec;
  readText?: (path: string) => Promise<string | null>;
};

/** An unanswered Keychain dialog blocks `security` until it is answered; give up after this. */
const securityTimeoutMs = 15_000;

/** The absolute path, so a `security` planted earlier on PATH never sees a secret. */
export const runSecurity: SecurityExec = (args) =>
  new Promise((resolve) => {
    const child = execFile(
      "/usr/bin/security",
      args,
      { timeout: securityTimeoutMs, encoding: "utf8", maxBuffer: 1024 * 1024 },
      (error, stdout) => resolve({ ok: !error, stdout: error ? "" : stdout }),
    );
    child.stdin?.end();
  });

const readTextFile = (path: string) => readFile(path, "utf8").catch(() => null);

function envDir(env: NodeJS.ProcessEnv, name: string): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}

/**
 * Claude Code's Keychain service: `Claude Code-credentials`, with the first 8 hex digits of the
 * SHA-256 of the config folder appended when `CLAUDE_CONFIG_DIR` moves it (each folder is its
 * own login).
 */
export function claudeKeychainService(configDir: string | null): string {
  if (!configDir) return "Claude Code-credentials";
  return `Claude Code-credentials-${createHash("sha256").update(configDir).digest("hex").slice(0, 8)}`;
}

function parseJson(text: string | null): Record<string, unknown> | null {
  if (!text?.trim()) return null;
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function field(value: unknown, key: string): string | null {
  const found = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
  return typeof found === "string" && found.trim() ? found : null;
}

/** "max" with tier "default_claude_max_20x" reads "Max 20×". */
export function claudePlanLabel(subscription: string | null, tier: string | null): string | null {
  const base = subscription?.replace(/^claude_/, "");
  const names: Record<string, string> = { max: "Max", pro: "Pro", team: "Team", enterprise: "Enterprise" };
  const name = base ? names[base] : undefined;
  if (!name) return null;
  const multiplier = tier?.match(/_(\d+)x$/)?.[1];
  return multiplier ? `${name} ${multiplier}×` : name;
}

function claudeLogin(blob: Record<string, unknown> | null): LiveLogin | null {
  const oauth = blob?.claudeAiOauth;
  const token = field(oauth, "accessToken");
  if (!token) return null;
  return { token, plan: claudePlanLabel(field(oauth, "subscriptionType"), field(oauth, "rateLimitTier")) };
}

/**
 * Claude Code's active login, in Claude Code's own order: on macOS the Keychain first, and the
 * `.credentials.json` file only when the Keychain has nothing usable. Claude Code leaves that
 * file behind after it moves a login into the Keychain, so a stale copy often sits beside the
 * live login; reading the file first sends a token that expired days ago and every request
 * comes back 401.
 */
export async function readClaudeLogin(context: CredentialEnvironment): Promise<LoginRead> {
  const configDir = envDir(context.env, "CLAUDE_CONFIG_DIR");
  const file = join(configDir ?? join(context.home, ".claude"), ".credentials.json");
  const readText = context.readText ?? readTextFile;
  const fromFile = async () => claudeLogin(parseJson(await readText(file)));
  if (context.platform !== "darwin") return { login: await fromFile(), problem: null };

  const security = context.security ?? runSecurity;
  const service = claudeKeychainService(configDir);
  // The existence check reads metadata only and needs no permission, so a denial below can be
  // told apart from "not signed in".
  if (!(await security(["find-generic-password", "-s", service])).ok) {
    return { login: await fromFile(), problem: null };
  }
  const account = context.env.USER?.trim() || safeUsername();
  const secret = await security(["find-generic-password", "-a", account, "-s", service, "-w"]);
  if (!secret.ok) return { login: await fromFile(), problem: "keychain-denied" };
  const login = claudeLogin(parseJson(secret.stdout.trim()));
  if (login) return { login, problem: null };
  return { login: await fromFile(), problem: "keychain-unreadable" };
}

function safeUsername(): string {
  try {
    return userInfo().username;
  } catch {
    return "unknown";
  }
}

/** Codex's ChatGPT login from `$CODEX_HOME/auth.json` (default `~/.codex`). */
export async function readCodexLogin(context: CredentialEnvironment): Promise<LoginRead> {
  const home = envDir(context.env, "CODEX_HOME") ?? join(context.home, ".codex");
  const auth = parseJson(await (context.readText ?? readTextFile)(join(home, "auth.json")));
  const tokens = auth?.tokens;
  const token = field(tokens, "access_token");
  if (token) return { login: { token, accountId: field(tokens, "account_id") }, problem: null };
  return { login: null, problem: field(auth, "OPENAI_API_KEY") ? "api-key" : null };
}

/** Where Codex writes its session logs, for the log-derived fallback. */
export function codexSessionRoots(env: NodeJS.ProcessEnv, home: string): string[] {
  const codexHome = envDir(env, "CODEX_HOME") ?? join(home, ".codex");
  return [join(codexHome, "sessions"), join(codexHome, "archived_sessions")];
}
