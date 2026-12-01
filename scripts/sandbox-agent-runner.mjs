#!/usr/bin/env node
/**
 * Coding-agent runner for Consol sandboxes (Docker / future runners).
 *
 *   node /opt/consol/sandbox-agent-runner.mjs [/workspace/run]
 *
 * Clones the repo inside the sandbox, runs the configured harness headless,
 * then commits, pushes, and opens a PR. Progress: status.json + agent.log.
 */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Redact credentials that must never land in agent.log. */
export function redactSensitiveArg(value) {
  return String(value)
    .replace(/\/\/(?:x-access-token:)?[^/@\s]+@/gi, (match) =>
      /x-access-token:/i.test(match) ? "//x-access-token:***@" : "//***:***@",
    )
    .replace(/(Authorization:\s*Bearer)\s+\S+/gi, "$1 ***")
    .replace(/(Authorization:\s*Basic)\s+\S+/gi, "$1 ***");
}

/** Plain HTTPS remote — never embed tokens in the URL (logs / git remote -v). */
export function cloneUrl(owner, repo) {
  return `https://github.com/${owner}/${repo}.git`;
}

function formatArgsForLog(args) {
  return args
    .map((a) => {
      const redacted = redactSensitiveArg(a);
      return redacted.length > 80 ? `${redacted.slice(0, 77)}...` : redacted;
    })
    .join(" ");
}

async function main(runDir) {
  await mkdir(runDir, { recursive: true });
  const configPath = path.join(runDir, "config.json");
  const repoDir = path.join(runDir, "repo");
  const log = createWriteStream(path.join(runDir, "agent.log"), { flags: "a" });

  async function writeStatus(status) {
    const file = path.join(runDir, "status.json");
    const tmp = `${file}.tmp`;
    await writeFile(
      tmp,
      JSON.stringify(
        { pid: process.pid, updatedAt: new Date().toISOString(), ...status },
        null,
        2,
      ),
    );
    await rename(tmp, file);
  }

  function run(cmd, args, { cwd = repoDir, input, capture = false, env } = {}) {
    return new Promise((resolve, reject) => {
      log.write(`\n$ ${cmd} ${formatArgsForLog(args)}\n`);
      const child = spawn(cmd, args, {
        cwd,
        stdio: ["pipe", "pipe", "pipe"],
        env: env ?? process.env,
      });
      let out = "";
      child.stdout.on("data", (d) => {
        if (capture) out += d.toString();
        log.write(d);
      });
      child.stderr.on("data", (d) => log.write(d));
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0 ? resolve(out.trim()) : reject(new Error(`${cmd} exited with ${code}`)),
      );
      child.stdin.end(input ?? "");
    });
  }

  function githubToken() {
    return (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "").trim();
  }

  async function ensureGitAuth() {
    const token = githubToken();
    if (!token) return;
    // Wire git to gh's credential helper so clone/push use GH_TOKEN without
    // putting secrets in the remote URL or command log.
    await run("gh", ["auth", "setup-git"], { cwd: runDir });
  }

  let failed = false;
  try {
    const config = JSON.parse(await readFile(configPath, "utf8"));

    await writeStatus({
      status: "RUNNING",
      text: `${config.agentName} is preparing the sandbox…`,
    });

    await ensureGitAuth();

    await run(
      "git",
      [
        "clone",
        "--depth",
        "50",
        "--branch",
        config.baseBranch,
        cloneUrl(config.owner, config.repo),
        repoDir,
      ],
      { cwd: runDir },
    );

    await run("git", ["checkout", "-B", config.branch]);
    await writeStatus({ status: "RUNNING", text: `${config.agentName} is working…` });

    const harness = config.harness || "claude";
    const bin = config.bin || (harness === "claude" ? "claude" : harness);
    const allowedTools = Array.isArray(config.allowedTools) ? config.allowedTools : [];

    const agentArgs = [
      "-p",
      "--permission-mode",
      "dontAsk",
      "--allowedTools",
      ...allowedTools,
      "--append-system-prompt",
      [
        "You are running unattended inside an isolated Consol sandbox. Make the change, run the project's checks if you can, and leave your changes uncommitted in the working tree — Consol commits, pushes, and opens the pull request. End with a short summary of what you changed and how you verified it.",
        `Shell access is limited to these patterns: ${allowedTools.filter((t) => String(t).startsWith("Bash(")).join(", ") || "none"}. Run each command on its own from the repo root — no cd, &&, pipes, or redirects — or it will be denied.`,
      ].join("\n\n"),
      "--output-format",
      "text",
      "--no-session-persistence",
    ];
    if (config.model) agentArgs.push("--model", config.model);

    const summary = await run(bin, agentArgs, { input: config.prompt, capture: true });

    const changes = await run("git", ["status", "--porcelain"], { capture: true });
    if (!changes) {
      await writeStatus({
        status: "ERROR",
        text: `${config.agentName} made no changes.\n\n${summary}`,
      });
      return;
    }

    await run("git", ["add", "-A"]);
    await run("git", [
      "-c",
      "user.name=Consol",
      "-c",
      `user.email=${config.commitEmail || "consol@users.noreply.github.com"}`,
      "commit",
      "-m",
      `${config.title}\n\nConsol work item ${config.workItemId}`,
    ]);

    await run("git", ["push", "-u", "origin", `HEAD:refs/heads/${config.branch}`]);

    const body = [
      `Consol work item \`${config.workItemId}\`, built by ${config.agentName} (sandbox).`,
      "",
      "## Agent summary",
      "",
      summary || "_No summary._",
    ].join("\n");

    const prUrl = await run(
      "gh",
      [
        "pr",
        "create",
        "--repo",
        `${config.owner}/${config.repo}`,
        "--base",
        config.baseBranch,
        "--head",
        config.branch,
        "--title",
        config.title,
        "--body-file",
        "-",
      ],
      { input: body, capture: true },
    );

    await writeStatus({
      status: "FINISHED",
      prUrl: prUrl.split("\n").pop()?.trim() || null,
      branch: config.branch,
      text: summary.slice(0, 4000),
    });
  } catch (error) {
    failed = true;
    log.write(`\nERROR: ${error?.stack || error}\n`);
    await writeStatus({ status: "ERROR", text: String(error?.message || error) }).catch(
      () => undefined,
    );
  } finally {
    log.end();
  }
  if (failed) process.exitCode = 1;
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const runDir = path.resolve(process.argv[2] || "/workspace/run");
  await main(runDir);
}
