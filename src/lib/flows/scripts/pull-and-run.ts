import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { mockAssistantReply } from "@/lib/ai";
import { getAgent } from "@/lib/agents/registry";
import { getTextModel } from "@/lib/models";
import type { ScriptRunInput, ScriptRunResult } from "@/lib/flows/scripts/types";

/**
 * Optional post-merge step for people dogfooding Consol: fast-forward the
 * local checkout, install only when a lockfile changed, restart or start
 * the app, and smoke-check Home plus Forge.
 *
 * Hosted deploys refuse (skip the stage). CONSOL_PULL_RUN_DRY_RUN=1 reports
 * the plan without touching git or processes. CONSOL_PULL_RUN_SMOKE=0 skips
 * the smoke check. CONSOL_CHECKOUT overrides the checkout directory.
 */

const exec = promisify(execFile);

export const LOCKFILES = [
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
] as const;

const INSTALLERS: Record<string, [string, string[]]> = {
  "package-lock.json": ["npm", ["install"]],
  "pnpm-lock.yaml": ["pnpm", ["install"]],
  "yarn.lock": ["yarn", ["install"]],
  "bun.lock": ["bun", ["install"]],
};

export type CommandResult = { ok: boolean; summary: string };

export type ServerMode = "down" | "inline" | "external" | "busy";

export type PullAndRunDeps = {
  checkoutDir: string;
  gitPull: (cwd: string) => Promise<CommandResult>;
  lockfiles: (cwd: string) => Promise<Map<string, string>>;
  install: (cwd: string, changed: string[]) => Promise<CommandResult>;
  probe: () => Promise<ServerMode>;
  start: (cwd: string) => Promise<CommandResult>;
  restartExternal: (cwd: string) => Promise<CommandResult>;
  scheduleInlineRestart: (cwd: string) => Promise<CommandResult>;
  smoke: () => Promise<CommandResult>;
  smokeEnabled: boolean;
};

export function clip(text: string, max = 400): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

type PullRunEnv = {
  CONSOL_PULL_RUN?: string;
  CONSOL_PULL_RUN_DRY_RUN?: string;
  CONSOL_PULL_RUN_SMOKE?: string;
  CONSOL_PORT?: string;
  CONSOL_CHECKOUT?: string;
  VERCEL?: string;
  RAILWAY_ENVIRONMENT?: string;
  NODE_ENV?: string;
};

export function pullAndRunDryRun(env: PullRunEnv = process.env): boolean {
  const flag = env.CONSOL_PULL_RUN_DRY_RUN?.trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "on";
}

export function pullAndRunSmokeEnabled(env: PullRunEnv = process.env): boolean {
  const flag = env.CONSOL_PULL_RUN_SMOKE?.trim().toLowerCase();
  return flag !== "0" && flag !== "false" && flag !== "off";
}

/** Why this environment must not pull or restart, or null when it may. */
export function pullAndRunBlockedReason(env: PullRunEnv = process.env): string | null {
  const flag = env.CONSOL_PULL_RUN?.trim().toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off") {
    return "Pull & run is turned off (CONSOL_PULL_RUN=off). Skip this stage.";
  }
  const forced = flag === "1" || flag === "true" || flag === "on";
  if (forced) return null;
  if (env.VERCEL?.trim()) {
    return "Pull & run only works on a local Consol checkout, not on Vercel. Skip this stage.";
  }
  if (env.RAILWAY_ENVIRONMENT?.trim()) {
    return "Pull & run only works on a local Consol checkout, not on a hosted deploy. Skip this stage.";
  }
  if (env.NODE_ENV === "production") {
    return "Pull & run is for a local dev checkout. Skip this stage in production.";
  }
  return null;
}

export function consolListenPort(env: PullRunEnv = process.env): number {
  const raw = env.CONSOL_PORT?.trim() || "43123";
  const port = Number(raw);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : 43123;
}

export function isConsolPackageJson(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as { name?: unknown };
    return parsed.name === "consol";
  } catch {
    return false;
  }
}

export function changedLockfiles(
  before: Map<string, string>,
  after: Map<string, string>,
): string[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((name) => before.get(name) !== after.get(name)).sort();
}

/**
 * How to treat the process already bound to Consol's port.
 * `inline` is this worker (restart after the stage records its result).
 * `external` is another Consol/Next process we can restart and then probe.
 * `busy` is something else — leave it alone.
 */
export function classifyListener(input: {
  healthUp: boolean;
  pid: number | null;
  selfPid: number;
  ancestor: boolean;
  cmdline: string;
}): ServerMode {
  if (!input.healthUp) return "down";
  if (input.pid !== null && (input.pid === input.selfPid || input.ancestor)) {
    return "inline";
  }
  if (
    input.pid !== null &&
    input.pid > 1 &&
    /\b(next|node)\b/i.test(input.cmdline) &&
    /consol|next/i.test(input.cmdline)
  ) {
    return "external";
  }
  return "busy";
}

export function interpretSmoke(input: {
  healthOk: boolean;
  homeStatus: number;
  homeLocation?: string | null;
  forgeStatus?: number | null;
  forgeReply?: string | null;
  forgeFallback?: CommandResult | null;
}): CommandResult {
  if (!input.healthOk) {
    return { ok: false, summary: "Smoke check: Consol health check did not pass." };
  }
  const location = input.homeLocation ?? "";
  const homeRedirect =
    input.homeStatus >= 300 &&
    input.homeStatus < 400 &&
    location.includes("/login");
  const homeLoaded = input.homeStatus === 200;
  if (!homeLoaded && !homeRedirect) {
    return {
      ok: false,
      summary: `Smoke check: home returned ${input.homeStatus || "no response"}.`,
    };
  }
  const homeNote = homeLoaded
    ? "Home loaded."
    : "Home redirected to sign-in (the app is up).";
  if (input.forgeStatus === 200 && (input.forgeReply ?? "").trim()) {
    return { ok: true, summary: `Smoke check: ${homeNote} Forge responded.` };
  }
  const forgeHttpMiss =
    input.forgeStatus == null ||
    input.forgeStatus === 0 ||
    input.forgeStatus === 401 ||
    input.forgeStatus === 403;
  if (!forgeHttpMiss && input.forgeStatus !== 200) {
    return {
      ok: false,
      summary: `Smoke check: ${homeNote} Forge returned ${input.forgeStatus}.`,
    };
  }
  if (input.forgeFallback) {
    return input.forgeFallback.ok
      ? { ok: true, summary: `Smoke check: ${homeNote} ${input.forgeFallback.summary}` }
      : {
          ok: false,
          summary: `Smoke check: ${homeNote} ${input.forgeFallback.summary}`,
        };
  }
  return { ok: false, summary: `Smoke check: ${homeNote} Forge did not respond.` };
}

function joinNotes(notes: string[]): string {
  return clip(notes.filter(Boolean).join(" "), 1500);
}

export async function executePullAndRun(
  deps: PullAndRunDeps,
): Promise<ScriptRunResult> {
  if (!deps.checkoutDir) {
    return {
      ok: false,
      outcome: "failure",
      summary: "Pull & run needs a local Consol checkout.",
    };
  }

  const before = await deps.lockfiles(deps.checkoutDir);
  const pulled = await deps.gitPull(deps.checkoutDir);
  if (!pulled.ok) {
    return { ok: false, outcome: "failure", summary: pulled.summary };
  }

  const notes = [pulled.summary];
  const changed = changedLockfiles(
    before,
    await deps.lockfiles(deps.checkoutDir),
  );
  if (changed.length) {
    const installed = await deps.install(deps.checkoutDir, changed);
    notes.push(installed.summary);
    if (!installed.ok) {
      return { ok: false, outcome: "failure", summary: joinNotes(notes) };
    }
  } else {
    notes.push("Lockfile unchanged — skipped install.");
  }

  const mode = await deps.probe();
  if (mode === "down") {
    const started = await deps.start(deps.checkoutDir);
    notes.push(started.summary);
    if (!started.ok) {
      return { ok: false, outcome: "failure", summary: joinNotes(notes) };
    }
  } else if (mode === "external") {
    const restarted = await deps.restartExternal(deps.checkoutDir);
    notes.push(restarted.summary);
    if (!restarted.ok) {
      return { ok: false, outcome: "failure", summary: joinNotes(notes) };
    }
  } else if (mode === "busy") {
    notes.push("A process is already listening and was left running.");
  }

  if (deps.smokeEnabled) {
    const smoke = await deps.smoke();
    notes.push(smoke.summary);
    if (!smoke.ok) {
      return { ok: false, outcome: "failure", summary: joinNotes(notes) };
    }
  } else {
    notes.push("Smoke check skipped.");
  }

  // Restarting this process has to happen after the smoke check, and the
  // caller records the stage result before the delayed restart fires.
  if (mode === "inline") {
    const scheduled = await deps.scheduleInlineRestart(deps.checkoutDir);
    notes.push(scheduled.summary);
    if (!scheduled.ok) {
      return { ok: false, outcome: "failure", summary: joinNotes(notes) };
    }
  }

  return { ok: true, outcome: "success", summary: joinNotes(notes) };
}

type RunOutput = { ok: boolean; stdout: string; stderr: string };

async function runCommand(
  cmd: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
): Promise<RunOutput> {
  try {
    const { stdout, stderr } = await exec(cmd, args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      env: process.env,
      windowsHide: true,
    });
    return { ok: true, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") };
  } catch (err) {
    const error = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: String(error.stdout ?? ""),
      stderr: String(error.stderr ?? error.message ?? "command failed"),
    };
  }
}

async function gitPullFastForward(cwd: string): Promise<CommandResult> {
  const branch = await runCommand(
    "git",
    ["rev-parse", "--abbrev-ref", "HEAD"],
    cwd,
    10_000,
  );
  const name = branch.ok ? branch.stdout.trim() || "HEAD" : "HEAD";
  if (!branch.ok) {
    return { ok: false, summary: `git rev-parse failed: ${clip(branch.stderr)}` };
  }
  const status = await runCommand("git", ["status", "--porcelain"], cwd, 15_000);
  if (!status.ok) {
    return { ok: false, summary: `git status failed: ${clip(status.stderr)}` };
  }
  if (status.stdout.trim()) {
    return {
      ok: false,
      summary: `Pull stopped: ${name} has uncommitted changes. Commit or stash them, or skip this stage.`,
    };
  }
  const pulled = await runCommand("git", ["pull", "--ff-only"], cwd, 120_000);
  if (!pulled.ok) {
    return {
      ok: false,
      summary: `git pull --ff-only failed on ${name}: ${clip(pulled.stderr || pulled.stdout)}`,
    };
  }
  const detail = clip(pulled.stdout || "Already up to date.");
  return { ok: true, summary: `Pulled ${name}. ${detail}` };
}

export async function hashLockfiles(cwd: string): Promise<Map<string, string>> {
  const hashes = new Map<string, string>();
  for (const name of LOCKFILES) {
    try {
      // Runtime checkout paths; do not NFT-trace the whole project.
      const lockPath = path.join(/*turbopackIgnore: true*/ cwd, name);
      const buf = await readFile(/*turbopackIgnore: true*/ lockPath);
      hashes.set(name, createHash("sha256").update(buf).digest("hex"));
    } catch {
      // Absent lockfiles are not a hash, so adding or removing one counts.
    }
  }
  return hashes;
}

async function installChangedLockfiles(
  cwd: string,
  changed: string[],
): Promise<CommandResult> {
  const notes: string[] = [];
  for (const name of changed) {
    const spec = INSTALLERS[name];
    if (!spec) continue;
    const [cmd, args] = spec;
    const result = await runCommand(cmd, args, cwd, 600_000);
    if (!result.ok) {
      return {
        ok: false,
        summary: `${cmd} ${args.join(" ")} failed after ${name} changed: ${clip(result.stderr || result.stdout)}`,
      };
    }
    notes.push(`Installed dependencies (${name} changed).`);
  }
  if (!notes.length) {
    return {
      ok: true,
      summary: `Lockfile changed (${changed.join(", ")}) but no installer is configured for it.`,
    };
  }
  return { ok: true, summary: notes.join(" ") };
}

function originForPort(): string {
  return `http://127.0.0.1:${consolListenPort()}`;
}

async function healthOk(origin: string): Promise<boolean> {
  try {
    const response = await fetch(`${origin}/api/health`, {
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return false;
    const body = (await response.json().catch(() => null)) as { ok?: boolean } | null;
    return body?.ok === true;
  } catch {
    return false;
  }
}

async function waitForHealth(origin: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await healthOk(origin)) return true;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

async function listeningPid(port: number): Promise<number | null> {
  const ss = await runCommand(
    "ss",
    ["-H", "-ltnp", `sport = :${port}`],
    process.cwd(),
    3_000,
  );
  if (ss.ok) {
    const match = ss.stdout.match(/pid=(\d+)/);
    if (match) return Number(match[1]);
  }
  const lsof = await runCommand(
    "lsof",
    ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"],
    process.cwd(),
    3_000,
  );
  if (lsof.ok) {
    const pid = Number(lsof.stdout.trim().split(/\s+/)[0]);
    if (Number.isInteger(pid) && pid > 1) return pid;
  }
  return null;
}

async function processCommand(pid: number): Promise<string> {
  try {
    const raw = await readFile(/*turbopackIgnore: true*/ `/proc/${pid}/cmdline`);
    return raw.toString().replace(/\0/g, " ");
  } catch {
    return "";
  }
}

async function isProcessOrAncestor(pid: number): Promise<boolean> {
  let current = process.pid;
  const seen = new Set<number>();
  while (current > 0 && !seen.has(current) && seen.size < 25) {
    if (current === pid) return true;
    seen.add(current);
    try {
      const status = await readFile(
        /*turbopackIgnore: true*/ `/proc/${current}/status`,
        "utf8",
      );
      const match = status.match(/^PPid:\s+(\d+)/m);
      current = match ? Number(match[1]) : 0;
    } catch {
      return false;
    }
  }
  return false;
}

function startDev(cwd: string): void {
  const child = spawn("npm", ["run", "dev"], {
    cwd,
    detached: true,
    stdio: "ignore",
    env: process.env,
  });
  child.unref();
}

async function startConsol(cwd: string, origin: string): Promise<CommandResult> {
  startDev(cwd);
  const up = await waitForHealth(origin, 45_000);
  return up
    ? { ok: true, summary: `Started Consol at ${origin}.` }
    : {
        ok: false,
        summary: `Started Consol but ${origin}/api/health did not succeed.`,
      };
}

async function restartExternalConsol(
  cwd: string,
  origin: string,
  pid: number,
): Promise<CommandResult> {
  try {
    process.kill(pid, "SIGTERM");
  } catch (error) {
    const message = error instanceof Error ? error.message : "kill failed";
    return { ok: false, summary: `Could not stop Consol (pid ${pid}): ${message}` };
  }
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline && (await healthOk(origin))) {
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return startConsol(cwd, origin).then((result) => ({
    ...result,
    summary: result.ok
      ? `Restarted Consol at ${origin}.`
      : result.summary.replace("Started Consol", "Restarted Consol"),
  }));
}

const RESTART_SCRIPT = `
const { spawn } = require("child_process");
const pid = Number(process.env.CONSOL_RESTART_PID);
const cwd = process.env.CONSOL_RESTART_CWD;
const delay = Number(process.env.CONSOL_RESTART_DELAY_MS || 8000);
setTimeout(() => {
  if (pid > 1) {
    try { process.kill(pid, "SIGTERM"); } catch {}
  }
  setTimeout(() => {
    const child = spawn("npm", ["run", "dev"], {
      cwd,
      detached: true,
      stdio: "ignore",
      env: process.env,
    });
    child.unref();
    process.exit(0);
  }, 1500);
}, delay);
`;

function scheduleInlineRestartProcess(cwd: string, pid: number): void {
  const child = spawn(process.execPath, ["-e", RESTART_SCRIPT], {
    detached: true,
    stdio: "ignore",
    env: {
      ...process.env,
      CONSOL_RESTART_PID: String(pid),
      CONSOL_RESTART_CWD: cwd,
      CONSOL_RESTART_DELAY_MS: "8000",
    },
  });
  child.unref();
}

async function forgeInProcess(): Promise<CommandResult> {
  const forge = getAgent("forge");
  if (!forge) return { ok: false, summary: "Forge is not registered." };
  const model = getTextModel();
  if (!model) {
    const reply = mockAssistantReply({
      userMessage: "ping",
      contextLabel: "smoke check",
    });
    return reply.trim()
      ? { ok: true, summary: "Forge responded (sample reply; no model key set)." }
      : { ok: false, summary: "Forge returned an empty reply." };
  }
  try {
    const reply = await model.generate({
      system: "You are Forge. Reply with exactly: pong",
      prompt: "ping",
      effort: "low",
      abortSignal: AbortSignal.timeout(20_000),
    });
    return reply.trim()
      ? { ok: true, summary: "Forge responded." }
      : { ok: false, summary: "Forge returned an empty reply." };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Forge request failed.";
    return { ok: false, summary: `Forge did not respond: ${clip(message)}` };
  }
}

async function smokeCheck(
  origin: string,
  organizationId?: string,
): Promise<CommandResult> {
  const health = await healthOk(origin);
  let homeStatus = 0;
  let homeLocation: string | null = null;
  try {
    const home = await fetch(`${origin}/app`, {
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    homeStatus = home.status;
    homeLocation = home.headers.get("location");
  } catch {
    homeStatus = 0;
  }

  let forgeStatus: number | null = null;
  let forgeReply: string | null = null;
  if (organizationId) {
    try {
      const forge = await fetch(`${origin}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: "Smoke check. Reply with a short acknowledgement.",
          organizationId,
          skipProposal: true,
        }),
        signal: AbortSignal.timeout(25_000),
      });
      forgeStatus = forge.status;
      if (forge.ok) {
        const data = (await forge.json().catch(() => null)) as {
          reply?: string;
        } | null;
        forgeReply = data?.reply ?? "";
      }
    } catch {
      forgeStatus = 0;
    }
  }

  const httpForgeOk = forgeStatus === 200 && Boolean(forgeReply?.trim());
  const fallback = httpForgeOk ? null : await forgeInProcess();
  return interpretSmoke({
    healthOk: health,
    homeStatus,
    homeLocation,
    forgeStatus,
    forgeReply,
    forgeFallback: fallback,
  });
}

async function resolveCheckoutDir(): Promise<{ dir: string } | { error: string }> {
  const explicit = process.env.CONSOL_CHECKOUT?.trim();
  // Runtime checkout path; do not NFT-trace the whole project.
  const dir = path.resolve(/*turbopackIgnore: true*/ explicit || process.cwd());
  let raw = "";
  try {
    raw = await readFile(
      /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, "package.json"),
      "utf8",
    );
  } catch {
    raw = "";
  }
  if (!isConsolPackageJson(raw)) {
    return explicit
      ? {
          error: `CONSOL_CHECKOUT (${dir}) is not a Consol checkout. Skip this stage if you are not dogfooding locally.`,
        }
      : {
          error:
            "Pull & run needs a local Consol checkout. Run Consol from the repo, or set CONSOL_CHECKOUT. Skip this stage if you are not dogfooding locally.",
        };
  }
  try {
    await access(
      /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ dir, ".git"),
    );  } catch {
    return { error: `${dir} is not a git checkout.` };
  }
  return { dir };
}

export async function runPullAndRun(
  input: ScriptRunInput,
): Promise<ScriptRunResult> {
  if (pullAndRunDryRun()) {
    return {
      ok: true,
      outcome: "success",
      summary:
        "Dry-run: would git pull the local Consol checkout, install dependencies if a lockfile changed, restart or start Consol, and smoke-check Home and Forge.",
    };
  }
  const blocked = pullAndRunBlockedReason();
  if (blocked) return { ok: false, outcome: "failure", summary: blocked };

  const checkout = await resolveCheckoutDir();
  if ("error" in checkout) {
    return { ok: false, outcome: "failure", summary: checkout.error };
  }

  const origin = originForPort();
  let listenerPid: number | null = null;
  return executePullAndRun({
    checkoutDir: checkout.dir,
    gitPull: gitPullFastForward,
    lockfiles: hashLockfiles,
    install: installChangedLockfiles,
    probe: async () => {
      const up = await healthOk(origin);
      if (!up) {
        listenerPid = null;
        return "down";
      }
      listenerPid = await listeningPid(consolListenPort());
      const ancestor =
        listenerPid !== null && (await isProcessOrAncestor(listenerPid));
      const cmdline = listenerPid !== null ? await processCommand(listenerPid) : "";
      return classifyListener({
        healthUp: true,
        pid: listenerPid,
        selfPid: process.pid,
        ancestor,
        cmdline,
      });
    },
    start: (cwd) => startConsol(cwd, origin),
    restartExternal: async (cwd) => {
      if (listenerPid === null || listenerPid <= 1) {
        return {
          ok: false,
          summary: "Could not find the Consol process to restart.",
        };
      }
      return restartExternalConsol(cwd, origin, listenerPid);
    },
    scheduleInlineRestart: async (cwd) => {
      if (listenerPid === null || listenerPid <= 1) {
        return {
          ok: false,
          summary: "Could not find this Consol process to restart.",
        };
      }
      scheduleInlineRestartProcess(cwd, listenerPid);
      return {
        ok: true,
        summary: `Restart scheduled. Consol will reload at ${origin} in a few seconds.`,
      };
    },
    smoke: () => smokeCheck(origin, input.organizationId),
    smokeEnabled: pullAndRunSmokeEnabled(),
  });
}
