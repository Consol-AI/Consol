import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { claudeCliPath } from "@/lib/models/claude-cli";
import {
  grokCliPath,
  grokHomeDir,
  isGrokCliBinary,
} from "@/lib/models/grok-cli";
import { execTarget, findOnPath as resolveOnPath } from "@/lib/which";

/**
 * Local-dev probes for CLIs Consol can reuse without OAuth/API keys:
 * Claude Code (`claude`), Grok Build (`grok`), Cursor Agent
 * (`cursor-agent` / `agent`), and GitHub (`gh`). Hosted deploys skip
 * shelling out.
 */

const exec = promisify(execFile);

export type LocalCliKey = "claude" | "grok" | "cursor" | "gh";

export type LocalCliProbe = {
  key: LocalCliKey;
  name: string;
  /** Absolute path when found on PATH (or CONSOL_*_BIN). */
  bin: string | null;
  installed: boolean;
  authenticated: boolean;
  /** Short account / login label when known. */
  accountLabel: string | null;
  /** Human-readable status for the Connectors UI. */
  detail: string;
};

export type LocalCliEnv = {
  NODE_ENV?: string;
  VERCEL?: string;
  RAILWAY_ENVIRONMENT?: string;
  CONSOL_LOCAL_CLIS?: string;
  CONSOL_CLAUDE_BIN?: string;
  CONSOL_GROK_BIN?: string;
  CONSOL_CURSOR_BIN?: string;
  GROK_HOME?: string;
  XAI_API_KEY?: string;
  PATH?: string;
};

/** True when Consol should probe the host for installed CLIs. */
export function localCliDetectionEnabled(
  env: LocalCliEnv = process.env,
): boolean {
  const flag = env.CONSOL_LOCAL_CLIS?.trim().toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off") return false;
  if (flag === "1" || flag === "true" || flag === "on") return true;
  // Hosted/production-like: never shell out for CLI probes.
  if (env.NODE_ENV === "production") return false;
  if (env.VERCEL?.trim()) return false;
  if (env.RAILWAY_ENVIRONMENT?.trim()) return false;
  return true;
}

function findOnPath(
  names: string[],
  envPath: string | undefined = process.env.PATH,
): string | null {
  return resolveOnPath(names, { envPath });
}

export function cursorCliPath(env: LocalCliEnv = process.env): string | null {
  const explicit = env.CONSOL_CURSOR_BIN?.trim();
  if (explicit) return existsSync(explicit) ? explicit : null;
  const cursorAgent = findOnPath(["cursor-agent"], env.PATH);
  if (cursorAgent) return cursorAgent;
  // Grok Build also installs an `agent` symlink — skip that binary.
  const agent = findOnPath(["agent"], env.PATH);
  if (!agent || isGrokCliBinary(agent)) return null;
  return agent;
}

export function ghCliPath(env: LocalCliEnv = process.env): string | null {
  return findOnPath(["gh"], env.PATH);
}

type RunResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
  code: number | null;
};

async function run(
  bin: string,
  args: string[],
  timeoutMs = 5_000,
): Promise<RunResult> {
  try {
    const target = execTarget(bin, args);
    const { stdout, stderr } = await exec(target.file, target.args, {
      timeout: timeoutMs,
      env: process.env,
      maxBuffer: 256 * 1024,
      windowsVerbatimArguments: target.windowsVerbatimArguments,
      windowsHide: target.windowsHide,
    });
    return {
      ok: true,
      stdout: String(stdout ?? "").trim(),
      stderr: String(stderr ?? "").trim(),
      code: 0,
    };
  } catch (err) {
    const e = err as {
      code?: number | string;
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      killed?: boolean;
    };
    return {
      ok: false,
      stdout: String(e.stdout ?? "").trim(),
      stderr: String(e.stderr ?? "").trim(),
      code: typeof e.code === "number" ? e.code : null,
    };
  }
}

/** Parse `claude auth status` JSON (or tolerate text). */
export function parseClaudeAuthStatus(stdout: string, exitOk: boolean): {
  authenticated: boolean;
  accountLabel: string | null;
} {
  const text = stdout.trim();
  if (!text) {
    return { authenticated: exitOk, accountLabel: null };
  }
  try {
    const json = JSON.parse(text) as {
      loggedIn?: boolean;
      authenticated?: boolean;
      authMethod?: string;
      email?: string;
      account?: { email?: string; name?: string } | string;
      user?: { email?: string; name?: string };
    };
    const method = json.authMethod?.trim().toLowerCase();
    const authenticated =
      json.loggedIn === true ||
      json.authenticated === true ||
      (typeof method === "string" && method !== "" && method !== "none") ||
      exitOk;
    const account =
      typeof json.account === "string"
        ? json.account.trim()
        : json.account?.email?.trim() || json.account?.name?.trim() || null;
    const accountLabel =
      json.email?.trim() ||
      account ||
      json.user?.email?.trim() ||
      json.user?.name?.trim() ||
      (method && method !== "none" ? method : null);
    return { authenticated, accountLabel };
  } catch {
    const lower = text.toLowerCase();
    if (
      /\bnot (logged|signed) in\b/.test(lower) ||
      /\bunauthenticated\b/.test(lower)
    ) {
      return { authenticated: false, accountLabel: null };
    }
    const email = text.match(/[\w.+-]+@[\w.-]+\.\w+/)?.[0] ?? null;
    return { authenticated: exitOk || Boolean(email), accountLabel: email };
  }
}

/** Parse `agent status --format json` / text. */
export function parseCursorAuthStatus(stdout: string, exitOk: boolean): {
  authenticated: boolean;
  accountLabel: string | null;
} {
  const text = stdout.trim();
  if (!text) {
    return { authenticated: exitOk, accountLabel: null };
  }
  try {
    const json = JSON.parse(text) as {
      authenticated?: boolean;
      loggedIn?: boolean;
      email?: string;
      user?: { email?: string; name?: string; username?: string };
      account?: { email?: string; name?: string; username?: string } | string;
    };
    const authenticated =
      json.authenticated === true || json.loggedIn === true || exitOk;
    const account =
      typeof json.account === "string"
        ? json.account.trim()
        : json.account?.email?.trim() ||
          json.account?.username?.trim() ||
          json.account?.name?.trim() ||
          null;
    const accountLabel =
      json.email?.trim() ||
      account ||
      json.user?.email?.trim() ||
      json.user?.username?.trim() ||
      json.user?.name?.trim() ||
      null;
    return { authenticated, accountLabel };
  } catch {
    const lower = text.toLowerCase();
    if (
      /\bnot (logged|signed) in\b/.test(lower) ||
      /\bunauthenticated\b/.test(lower)
    ) {
      return { authenticated: false, accountLabel: null };
    }
    const email = text.match(/[\w.+-]+@[\w.-]+\.\w+/)?.[0] ?? null;
    const user = text.match(/@([\w-]+)/)?.[1] ?? null;
    return {
      authenticated: exitOk || Boolean(email) || /\blogged in\b/.test(lower),
      accountLabel: email ?? (user ? `@${user}` : null),
    };
  }
}

/** Parse `grok models` text / auth.json / XAI_API_KEY. */
export function parseGrokAuthStatus(input: {
  modelsOutput: string;
  hasApiKey: boolean;
  authJson: string | null;
}): {
  authenticated: boolean;
  accountLabel: string | null;
} {
  if (input.hasApiKey) {
    return { authenticated: true, accountLabel: "XAI_API_KEY" };
  }
  const text = input.modelsOutput.trim();
  const lower = text.toLowerCase();
  if (
    /\byou are not authenticated\b/.test(lower) ||
    /\bnot signed in\b/.test(lower) ||
    /\bnot logged in\b/.test(lower)
  ) {
    return { authenticated: false, accountLabel: null };
  }
  if (/\byou are using xai_api_key\b/.test(lower)) {
    return { authenticated: true, accountLabel: "XAI_API_KEY" };
  }
  if (input.authJson) {
    try {
      const json = JSON.parse(input.authJson) as {
        email?: string;
        user?: { email?: string; name?: string };
        account?: { email?: string; name?: string } | string;
        access_token?: string;
        refresh_token?: string;
      };
      const account =
        typeof json.account === "string"
          ? json.account.trim()
          : json.account?.email?.trim() || json.account?.name?.trim() || null;
      const accountLabel =
        json.email?.trim() ||
        account ||
        json.user?.email?.trim() ||
        json.user?.name?.trim() ||
        null;
      if (
        accountLabel ||
        Boolean(json.access_token?.trim()) ||
        Boolean(json.refresh_token?.trim())
      ) {
        return {
          authenticated: true,
          accountLabel: accountLabel || "grok login",
        };
      }
    } catch {
      // Fall through.
    }
  }
  // `grok models` succeeded without the unauthenticated banner.
  if (text && !/\berror\b/.test(lower)) {
    return { authenticated: true, accountLabel: null };
  }
  return { authenticated: false, accountLabel: null };
}

async function probeClaude(): Promise<LocalCliProbe> {
  const bin = claudeCliPath();
  if (!bin) {
    return {
      key: "claude",
      name: "Claude Code",
      bin: null,
      installed: false,
      authenticated: false,
      accountLabel: null,
      detail: "claude CLI not found on PATH. Install Claude Code, then run claude auth login.",
    };
  }
  const result = await run(bin, ["auth", "status"]);
  const parsed = parseClaudeAuthStatus(
    result.stdout || result.stderr,
    result.ok,
  );
  if (!parsed.authenticated) {
    return {
      key: "claude",
      name: "Claude Code",
      bin,
      installed: true,
      authenticated: false,
      accountLabel: null,
      detail: "Installed — run claude auth login to use it for models and local builds.",
    };
  }
  return {
    key: "claude",
    name: "Claude Code",
    bin,
    installed: true,
    authenticated: true,
    accountLabel: parsed.accountLabel,
    detail: parsed.accountLabel
      ? `Authenticated as ${parsed.accountLabel}`
      : "Authenticated via local claude CLI login",
  };
}

async function probeGrok(env: LocalCliEnv = process.env): Promise<LocalCliProbe> {
  const pathEnv = {
    CONSOL_GROK_BIN: env.CONSOL_GROK_BIN,
    GROK_HOME: env.GROK_HOME,
    PATH: env.PATH,
  };
  const bin = grokCliPath(pathEnv);
  if (!bin) {
    return {
      key: "grok",
      name: "Grok CLI",
      bin: null,
      installed: false,
      authenticated: false,
      accountLabel: null,
      detail:
        "grok CLI not found. Install from https://x.ai/cli, then run grok login.",
    };
  }
  const authPath = join(grokHomeDir(pathEnv), "auth.json");
  let authJson: string | null = null;
  if (existsSync(authPath)) {
    try {
      authJson = readFileSync(authPath, "utf8");
    } catch {
      authJson = null;
    }
  }
  const models = await run(bin, ["models"]);
  const parsed = parseGrokAuthStatus({
    modelsOutput: `${models.stdout}\n${models.stderr}`,
    hasApiKey: Boolean(env.XAI_API_KEY?.trim()),
    authJson,
  });
  if (!parsed.authenticated) {
    return {
      key: "grok",
      name: "Grok CLI",
      bin,
      installed: true,
      authenticated: false,
      accountLabel: null,
      detail:
        "Installed — run grok login (or set XAI_API_KEY) to use it for models.",
    };
  }
  return {
    key: "grok",
    name: "Grok CLI",
    bin,
    installed: true,
    authenticated: true,
    accountLabel: parsed.accountLabel,
    detail: parsed.accountLabel
      ? `Authenticated as ${parsed.accountLabel}`
      : "Authenticated via local grok CLI login",
  };
}

async function probeCursor(): Promise<LocalCliProbe> {
  const bin = cursorCliPath();
  if (!bin) {
    return {
      key: "cursor",
      name: "Cursor CLI",
      bin: null,
      installed: false,
      authenticated: false,
      accountLabel: null,
      detail:
        "agent / cursor-agent not found on PATH. Install the Cursor CLI, then run agent login.",
    };
  }
  // Prefer JSON; fall back to plain status if the flag is unsupported.
  let result = await run(bin, ["status", "--format", "json"]);
  if (!result.ok && /unknown|unexpected|invalid/i.test(result.stderr)) {
    result = await run(bin, ["status"]);
  }
  const parsed = parseCursorAuthStatus(
    result.stdout || result.stderr,
    result.ok,
  );
  if (!parsed.authenticated) {
    return {
      key: "cursor",
      name: "Cursor CLI",
      bin,
      installed: true,
      authenticated: false,
      accountLabel: null,
      detail: "Installed — run agent login (or set CURSOR_API_KEY) to use Cursor locally.",
    };
  }
  return {
    key: "cursor",
    name: "Cursor CLI",
    bin,
    installed: true,
    authenticated: true,
    accountLabel: parsed.accountLabel,
    detail: parsed.accountLabel
      ? `Authenticated as ${parsed.accountLabel}`
      : "Authenticated via local Cursor CLI login",
  };
}

async function probeGh(): Promise<LocalCliProbe> {
  const bin = ghCliPath();
  if (!bin) {
    return {
      key: "gh",
      name: "GitHub CLI",
      bin: null,
      installed: false,
      authenticated: false,
      accountLabel: null,
      detail: "gh not found on PATH. Install GitHub CLI, then run gh auth login.",
    };
  }
  const token = await run(bin, ["auth", "token"]);
  if (!token.ok || !token.stdout) {
    return {
      key: "gh",
      name: "GitHub CLI",
      bin,
      installed: true,
      authenticated: false,
      accountLabel: null,
      detail: "Installed — run gh auth login to open PRs with your local login.",
    };
  }
  // Prefer auth status text — `gh api user` can 403 for some integration tokens.
  const status = await run(bin, ["auth", "status"]);
  const statusText = `${status.stdout}\n${status.stderr}`;
  const login =
    statusText.match(/Logged in to github\.com account (\S+)/i)?.[1] ??
    statusText.match(/account (\S+)/i)?.[1] ??
    null;
  const clean = login?.replace(/^@/, "").replace(/\s.*/, "") || null;
  return {
    key: "gh",
    name: "GitHub CLI",
    bin,
    installed: true,
    authenticated: true,
    accountLabel: clean ? `@${clean}` : null,
    detail: clean
      ? `Authenticated as @${clean}`
      : "Authenticated via local gh CLI login",
  };
}

let probeCache: Promise<LocalCliProbe[]> | null = null;

/** Probe installed + authenticated local CLIs (cached per process). */
export async function probeLocalClis(
  env: LocalCliEnv = process.env,
): Promise<LocalCliProbe[]> {
  if (!localCliDetectionEnabled(env)) return [];
  probeCache ??= Promise.all([
    probeClaude(),
    probeGrok(env),
    probeCursor(),
    probeGh(),
  ]);
  return probeCache;
}

/**
 * Drop cached probe results so the next `probeLocalClis()` re-runs them,
 * e.g. after the user signs in to a CLI in a terminal.
 */
export function invalidateLocalCliProbes(): void {
  probeCache = null;
}

/** Test helper — clear the in-process probe cache. */
export function clearLocalCliProbeCache(): void {
  invalidateLocalCliProbes();
}

/** Map a CLI probe onto the connector catalog key it unlocks. */
export function connectorKeyForLocalCli(
  key: LocalCliKey,
): "models" | "cursor" | "github" {
  if (key === "claude" || key === "grok") return "models";
  if (key === "cursor") return "cursor";
  return "github";
}

/** Connectors that have an authenticated local CLI ready to use. */
export async function localCliConnectedConnectors(
  env: LocalCliEnv = process.env,
): Promise<Partial<Record<"models" | "cursor" | "github", LocalCliProbe>>> {
  const probes = await probeLocalClis(env);
  const out: Partial<
    Record<"models" | "cursor" | "github", LocalCliProbe>
  > = {};
  for (const probe of probes) {
    if (!probe.authenticated) continue;
    out[connectorKeyForLocalCli(probe.key)] = probe;
  }
  return out;
}
