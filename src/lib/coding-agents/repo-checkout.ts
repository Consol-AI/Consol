import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { CodingAgentRepo } from "@/lib/coding-agents/types";

/**
 * Consol-managed clones under .data/repos (never the user's own working
 * checkout). Coding agents get a branch worktree per run; stage agents get a
 * short-lived, detached read-only worktree at the tip of the base branch.
 */

const exec = promisify(execFile);

export function dataDir(...parts: string[]): string {
  return path.join(process.cwd(), ".data", ...parts);
}

export async function git(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await exec("git", args, {
    cwd,
    timeout: 300_000,
    windowsHide: true,
  });
  return stdout.trim();
}

/** Clone (once) and fetch the base branch with the gh login. */
export async function ensureClone(repo: CodingAgentRepo): Promise<string> {
  const dir = dataDir("repos", repo.owner, repo.repo);
  if (!existsSync(path.join(dir, ".git"))) {
    await mkdir(path.dirname(dir), { recursive: true });
    await exec("gh", ["repo", "clone", `${repo.owner}/${repo.repo}`, dir], {
      timeout: 600_000,
      windowsHide: true,
    });
  }
  await git(
    [
      "-c",
      "credential.helper=",
      "-c",
      "credential.helper=!gh auth git-credential",
      "fetch",
      "origin",
      repo.baseBranch,
    ],
    dir,
  );
  return dir;
}

/**
 * Check out origin/<baseBranch> into a temporary detached worktree, run `fn`
 * against it, then remove it. Each call gets its own directory, so concurrent
 * stages never share (or reset) a checkout.
 */
export async function withRepoCheckout<T>(
  repo: CodingAgentRepo,
  fn: (dir: string) => Promise<T>,
): Promise<T> {
  const repoDir = await ensureClone(repo);
  const dir = dataDir("stage-reads", `${repo.repo}-${randomUUID().slice(0, 8)}`);
  await mkdir(path.dirname(dir), { recursive: true });
  // Clear records of checkouts a crashed run never removed.
  await git(["worktree", "prune"], repoDir).catch(() => undefined);
  await git(
    ["worktree", "add", "--detach", dir, `origin/${repo.baseBranch}`],
    repoDir,
  );
  try {
    return await fn(dir);
  } finally {
    await git(["worktree", "remove", "--force", dir], repoDir).catch(() =>
      rm(dir, { recursive: true, force: true }),
    );
  }
}
