import { randomUUID } from "node:crypto";
import {
  attachDockerSandbox,
  dockerContainerRunning,
} from "@/lib/sandbox/docker";
import {
  getSandboxRuntime,
  sandboxImage,
  sandboxRuntimeReady,
} from "@/lib/sandbox";
import type { SandboxSession } from "@/lib/sandbox/types";
import { getGithubToken } from "@/lib/integrations/local";
import type {
  CodingAgentProvider,
  CodingAgentRunState,
} from "@/lib/coding-agents/types";

/**
 * Coding agent that runs inside an isolated Consol sandbox container.
 * Harness + model are config (default: Claude Code CLI in the sandbox image).
 */

const RUN_DIR = "/workspace/run";
const RUNNER = "/opt/consol/sandbox-agent-runner.mjs";

const DEFAULT_ALLOWED_TOOLS = [
  "Read",
  "Edit",
  "Write",
  "Glob",
  "Grep",
  "Bash(git status:*)",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(npm ci:*)",
  "Bash(npm install:*)",
  "Bash(npm run lint:*)",
  "Bash(npm test:*)",
  "Bash(npx tsc:*)",
];

function dryRunForced(): boolean {
  const flag = process.env.CONSOL_SANDBOX_DRY_RUN?.trim().toLowerCase();
  return flag === "1" || flag === "true";
}

function harnessName(): string {
  return process.env.CONSOL_SANDBOX_HARNESS?.trim() || "claude";
}

function harnessBin(harness: string): string {
  const explicit = process.env.CONSOL_SANDBOX_HARNESS_BIN?.trim();
  if (explicit) return explicit;
  if (harness === "claude") return "claude";
  return harness;
}

function allowedTools(): string[] {
  return (
    process.env.CONSOL_AGENT_ALLOWED_TOOLS?.split(",")
      .map((t) => t.trim())
      .filter(Boolean) ?? DEFAULT_ALLOWED_TOOLS
  );
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "change"
  );
}

function scopedEnv(githubToken: string | null): Record<string, string> {
  const env: Record<string, string> = {
    CONSOL_SANDBOX: "1",
  };
  if (githubToken) {
    env.GITHUB_TOKEN = githubToken;
    env.GH_TOKEN = githubToken;
  }
  for (const key of [
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "AI_GATEWAY_API_KEY",
    "CONSOL_CODING_AGENT_MODEL",
  ] as const) {
    const value = process.env[key]?.trim();
    if (value) env[key] = value;
  }
  return env;
}

function parseStatus(raw: string | null): CodingAgentRunState | null {
  if (!raw?.trim()) return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    return {
      status: String(data.status ?? "RUNNING"),
      prUrl: typeof data.prUrl === "string" ? data.prUrl : null,
      branch: typeof data.branch === "string" ? data.branch : null,
      text: typeof data.text === "string" ? data.text : null,
    };
  } catch {
    return null;
  }
}

async function readStatus(session: SandboxSession): Promise<CodingAgentRunState | null> {
  const buf = await session.readFile(`${RUN_DIR}/status.json`);
  return parseStatus(buf?.toString("utf8") ?? null);
}

export const sandboxCodingAgent: CodingAgentProvider = {
  key: "sandbox",
  name: "Sandbox",

  async launch({ organizationId, workItemId, prompt, title, repo }) {
    if (dryRunForced()) {
      const runId = `sandbox-dry-${randomUUID().slice(0, 8)}`;
      const branch = `consol/${slug(title)}-${runId.slice(-8)}`;
      return {
        externalAgentId: runId,
        externalRunId: runId,
        agentUrl: `sandbox://dry-run/${runId}`,
        status: "FINISHED",
        prUrl: `https://github.com/${repo.owner}/${repo.repo}/pull/0`,
        branch,
        text: "Sandbox dry-run: skipped container launch.",
        dryRun: true,
        metadata: {
          sandbox: {
            runner: "dry-run",
            image: sandboxImage(),
            externalId: runId,
            startedAt: new Date().toISOString(),
            stoppedAt: new Date().toISOString(),
          },
        },
      };
    }

    const runtime = getSandboxRuntime();
    if (!runtime) {
      throw new Error(
        "Sandbox coding agent requires CONSOL_SANDBOX_RUNNER (e.g. docker).",
      );
    }
    if (!(await sandboxRuntimeReady())) {
      throw new Error(
        `Sandbox runner "${runtime.key}" is not ready. For docker: install Docker, build the image (docker build -f Dockerfile.sandbox -t ${sandboxImage()} .), and ensure the worker can reach the Docker API.`,
      );
    }

    const githubToken = await getGithubToken(organizationId);
    const harness = harnessName();
    const runId = `sandbox-${randomUUID().slice(0, 8)}`;
    const branch = `consol/${slug(title)}-${runId.slice(-8)}`;
    const timeoutRaw = process.env.CONSOL_SANDBOX_TIMEOUT_MS?.trim();
    const timeoutMs = timeoutRaw ? Number(timeoutRaw) : 2 * 60 * 60 * 1000;

    const session = await runtime.create({
      name: runId,
      image: sandboxImage(),
      env: scopedEnv(githubToken),
      timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : undefined,
      labels: {
        "consol.work_item": workItemId,
        "consol.run": runId,
      },
    });

    const config = {
      agentName: `Sandbox (${harness})`,
      harness,
      bin: harnessBin(harness),
      model: process.env.CONSOL_CODING_AGENT_MODEL?.trim() || null,
      allowedTools: allowedTools(),
      prompt,
      title,
      workItemId,
      owner: repo.owner,
      repo: repo.repo,
      baseBranch: repo.baseBranch,
      branch,
      commitEmail: "consol@users.noreply.github.com",
    };

    try {
      await session.writeFiles([
        {
          path: `${RUN_DIR}/config.json`,
          content: JSON.stringify(config, null, 2),
        },
        {
          path: `${RUN_DIR}/status.json`,
          content: JSON.stringify({
            status: "RUNNING",
            text: "Starting sandbox agent…",
            updatedAt: new Date().toISOString(),
          }),
        },
      ]);

      const started = await session.exec(
        "node",
        [RUNNER, RUN_DIR],
        { detached: true, cwd: RUN_DIR },
      );
      if (started.exitCode !== 0) {
        throw new Error(
          started.stderr.trim() ||
            started.stdout.trim() ||
            `Failed to start sandbox runner (exit ${started.exitCode})`,
        );
      }
    } catch (error) {
      await session.destroy().catch(() => undefined);
      throw error;
    }

    return {
      externalAgentId: session.id,
      externalRunId: session.id,
      agentUrl: `sandbox://${runtime.key}/${session.id}`,
      status: "RUNNING",
      prUrl: null,
      branch,
      text: `Sandbox agent started on ${branch} (${runtime.key}).`,
      dryRun: false,
      metadata: {
        sandbox: {
          ...session.meta,
          harness,
          workItemId,
        },
      },
    };
  },

  async poll({ externalRunId }): Promise<CodingAgentRunState> {
    if (externalRunId.startsWith("sandbox-dry-")) {
      return {
        status: "FINISHED",
        prUrl: null,
        branch: null,
        text: "Sandbox dry-run.",
      };
    }

    const running = await dockerContainerRunning(externalRunId);
    const session = attachDockerSandbox(externalRunId);
    const status = await readStatus(session).catch(() => null);

    if (status) {
      if (
        status.status === "FINISHED" ||
        status.status === "ERROR" ||
        status.status === "CANCELLED"
      ) {
        await session.destroy().catch(() => undefined);
      }
      return status;
    }

    if (!running) {
      return {
        status: "ERROR",
        prUrl: null,
        branch: null,
        text: "Sandbox container exited without reporting a result.",
      };
    }

    return {
      status: "RUNNING",
      prUrl: null,
      branch: null,
      text: "Sandbox agent is running…",
    };
  },

  async stop({ externalRunId }) {
    if (externalRunId.startsWith("sandbox-dry-")) {
      return { dryRun: true };
    }
    const session = attachDockerSandbox(externalRunId);
    try {
      await session.writeFiles([
        {
          path: `${RUN_DIR}/status.json`,
          content: JSON.stringify({
            status: "CANCELLED",
            text: "Stopped from Consol.",
            updatedAt: new Date().toISOString(),
          }),
        },
      ]);
    } catch {
      // Container may already be gone.
    }
    await session.destroy().catch(() => undefined);
    return { dryRun: false };
  },

  isTerminal: (status) =>
    status === "FINISHED" || status === "ERROR" || status === "CANCELLED",
  isSuccessful: (status) => status === "FINISHED",
};
