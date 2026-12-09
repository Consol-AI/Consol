import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { findOnPath as resolveOnPath } from "@/lib/which";

/**
 * Local-dev probes for CLIs Consol can reuse without OAuth/API keys.
 * Hosted deploys skip shelling out. Coding agents no longer use host CLIs —
 * only `gh` is probed for GitHub PR helpers.
 */

const exec = promisify(execFile);

export type LocalCliKey = "gh";

export type LocalCliProbe = {
  key: LocalCliKey;
  name: string;
  bin: string | null;
  installed: boolean;
  authenticated: boolean;
  accountLabel: string | null;
  detail: string;
};

export type LocalCliEnv = {
  NODE_ENV?: string;
  VERCEL?: string;
  RAILWAY_ENVIRONMENT?: string;
  CONSOL_LOCAL_CLIS?: string;
  PATH?: string;
};

export function localCliDetectionEnabled(
  env: LocalCliEnv = process.env,
): boolean {
  const flag = env.CONSOL_LOCAL_CLIS?.trim().toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off") return false;
  if (flag === "1" || flag === "true" || flag === "on") return true;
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

export function ghCliPath(env: LocalCliEnv = process.env): string | null {
  return findOnPath(["gh"], env.PATH);
}

async function probeGh(bin: string | null): Promise<LocalCliProbe> {
  if (!bin || !existsSync(bin)) {
    return {
      key: "gh",
      name: "GitHub CLI",
      bin: null,
      installed: false,
      authenticated: false,
      accountLabel: null,
      detail: "Not installed",
    };
  }
  try {
    const { stdout } = await exec(bin, ["auth", "status"], {
      timeout: 8_000,
      env: process.env,
    });
    const login =
      stdout.match(/Logged in to github\.com account (\S+)/i)?.[1] ??
      stdout.match(/Logged in to github\.com as (\S+)/i)?.[1] ??
      null;
    const ok = /Logged in to github\.com/i.test(stdout);
    return {
      key: "gh",
      name: "GitHub CLI",
      bin,
      installed: true,
      authenticated: ok,
      accountLabel: login,
      detail: ok
        ? login
          ? `Signed in as ${login}`
          : "Signed in"
        : "Installed — run gh auth login",
    };
  } catch {
    return {
      key: "gh",
      name: "GitHub CLI",
      bin,
      installed: true,
      authenticated: false,
      accountLabel: null,
      detail: "Installed — run gh auth login",
    };
  }
}

export async function probeLocalClis(
  env: LocalCliEnv = process.env,
): Promise<LocalCliProbe[]> {
  if (!localCliDetectionEnabled(env)) return [];
  return [await probeGh(ghCliPath(env))];
}

export function connectorKeyForLocalCli(
  key: LocalCliKey,
): "github" {
  void key;
  return "github";
}

export async function localCliConnectedConnectors(
  env: LocalCliEnv = process.env,
): Promise<Partial<Record<"github", LocalCliProbe>>> {
  const probes = await probeLocalClis(env);
  const out: Partial<Record<"github", LocalCliProbe>> = {};
  for (const probe of probes) {
    if (probe.authenticated) out.github = probe;
  }
  return out;
}

/** No-op cache clear kept for Models / Connectors refresh actions. */
export function clearLocalCliProbeCache(): void {}

export function invalidateLocalCliProbes(): void {
  clearLocalCliProbeCache();
}
