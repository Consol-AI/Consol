import { randomUUID } from "node:crypto";
import { runHarness } from "@/lib/harness";
import { getGithubToken } from "@/lib/integrations/local";
import { gatewayConfigured } from "@/lib/models/gateway";
import {
  getSandboxRuntime,
  sandboxRuntimeReady,
} from "@/lib/sandbox";
import { attachVercelSandbox } from "@/lib/sandbox/vercel";
import type { SandboxSession } from "@/lib/sandbox/types";
import type {
  CodingAgentProvider,
  CodingAgentRunState,
} from "@/lib/coding-agents/types";

const REPO_DIR = "/vercel/sandbox/repo";
const STATUS_PATH = "/vercel/sandbox/run/status.json";

const inFlight = new Map<string, AbortController>();

function dryRunForced(): boolean {
  const flag = process.env.CONSOL_SANDBOX_DRY_RUN?.trim().toLowerCase();
  return flag === "1" || flag === "true";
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

async function writeStatus(
  session: SandboxSession,
  status: Record<string, unknown>,
): Promise<void> {
  await session.exec("mkdir", ["-p", "/vercel/sandbox/run"]).catch(() => undefined);
  await session.writeFiles([
    {
      path: STATUS_PATH,
      content: JSON.stringify(
        { updatedAt: new Date().toISOString(), ...status },
        null,
        2,
      ),
    },
  ]);
}

async function readStatus(
  session: SandboxSession,
): Promise<CodingAgentRunState | null> {
  const buf = await session.readFile(STATUS_PATH);
  if (!buf) return null;
  try {
    const data = JSON.parse(buf.toString("utf8")) as Record<string, unknown>;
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

async function ensureGitAuth(session: SandboxSession, token: string | null) {
  if (!token) return;
  await session.exec(
    "bash",
    [
      "-lc",
      [
        `git config --global credential.helper store`,
        `printf 'https://x-access-token:${token}@github.com\\n' > "$HOME/.git-credentials"`,
        `git config --global user.name Consol`,
        `git config --global user.email consol@users.noreply.github.com`,
      ].join(" && "),
    ],
    { timeoutMs: 30_000 },
  );
}

const BUILD_SYSTEM = [
  "You are Consol's coding agent running unattended inside an isolated Vercel Sandbox.",
  "Make the requested change in the repository working tree.",
  "Use the provided tools (bash, read_file, write_file, glob, grep) as needed.",
  "Run project checks when practical (lint/test/typecheck).",
  "Leave your changes uncommitted — Consol will commit, push, and open the pull request.",
  "End with a short summary of what you changed and how you verified it.",
].join("\n");

async function finishBuild(input: {
  session: SandboxSession;
  branch: string;
  title: string;
  workItemId: string;
  owner: string;
  repo: string;
  baseBranch: string;
  summary: string;
}): Promise<{ prUrl: string | null; text: string }> {
  const { session } = input;
  const changes = await session.exec(
    "bash",
    ["-lc", "git status --porcelain"],
    { cwd: REPO_DIR },
  );
  if (!changes.stdout.trim()) {
    return {
      prUrl: null,
      text: `No changes were made.\n\n${input.summary}`,
    };
  }

  await session.exec("bash", ["-lc", "git add -A"], { cwd: REPO_DIR });
  const commitMsg = `${input.title.replace(/"/g, '\\"')}\n\nConsol work item ${input.workItemId}`;
  await session.exec(
    "bash",
    ["-lc", `git commit -m ${JSON.stringify(commitMsg)}`],
    { cwd: REPO_DIR },
  );
  await session.exec(
    "bash",
    ["-lc", `git push -u origin HEAD:refs/heads/${input.branch}`],
    { cwd: REPO_DIR, timeoutMs: 120_000 },
  );

  const body = [
    `Consol work item \`${input.workItemId}\`, built by Consol harness (Vercel Sandbox).`,
    "",
    "## Agent summary",
    "",
    input.summary || "_No summary._",
  ].join("\n");

  const pr = await session.exec(
    "bash",
    [
      "-lc",
      [
        "gh pr create",
        `--repo ${input.owner}/${input.repo}`,
        `--base ${input.baseBranch}`,
        `--head ${input.branch}`,
        `--title ${JSON.stringify(input.title)}`,
        `--body ${JSON.stringify(body)}`,
      ].join(" "),
    ],
    { cwd: REPO_DIR, timeoutMs: 120_000 },
  );

  const prUrl =
    pr.stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .pop()
      ?.trim() || null;

  return { prUrl, text: input.summary };
}

/**
 * Sole coding-agent provider: Consol harness + Vercel Sandbox.
 */
export const consolCodingAgent: CodingAgentProvider = {
  key: "consol",
  name: "Consol",

  async launch({ organizationId, workItemId, prompt, title, repo }) {
    if (dryRunForced()) {
      const runId = `consol-dry-${randomUUID().slice(0, 8)}`;
      const branch = `consol/${slug(title)}-${runId.slice(-8)}`;
      return {
        externalAgentId: runId,
        externalRunId: runId,
        agentUrl: `consol://dry-run/${runId}`,
        status: "FINISHED",
        prUrl: `https://github.com/${repo.owner}/${repo.repo}/pull/0`,
        branch,
        text: "Consol dry-run: skipped Vercel Sandbox launch.",
        dryRun: true,
        metadata: {
          sandbox: {
            runner: "dry-run",
            externalId: runId,
            startedAt: new Date().toISOString(),
          },
        },
      };
    }

    if (!gatewayConfigured()) {
      throw new Error(
        "Consol coding agent requires AI_GATEWAY_API_KEY for the harness.",
      );
    }

    const runtime = getSandboxRuntime();
    if (!runtime || runtime.key !== "vercel") {
      throw new Error(
        'Consol coding agent requires CONSOL_SANDBOX_RUNNER=vercel.',
      );
    }
    if (!(await sandboxRuntimeReady())) {
      throw new Error(
        "Vercel Sandbox is not ready. Configure Vercel credentials (OIDC/token) for this deployment.",
      );
    }

    const githubToken = await getGithubToken(organizationId);
    const runId = `consol-${randomUUID().slice(0, 8)}`;
    const branch = `consol/${slug(title)}-${runId.slice(-8)}`;
    const abort = new AbortController();
    inFlight.set(runId, abort);

    const session = await runtime.create({
      name: runId,
      env: {
        CONSOL_SANDBOX: "1",
        ...(githubToken
          ? { GITHUB_TOKEN: githubToken, GH_TOKEN: githubToken }
          : {}),
      },
      labels: {
        "consol.work_item": workItemId,
        "consol.run": runId,
      },
    });

    try {
      await writeStatus(session, {
        status: "RUNNING",
        text: "Preparing sandbox…",
        branch,
      });

      await ensureGitAuth(session, githubToken);

      // Ensure git + gh exist (Vercel sandbox base image may vary).
      await session.exec(
        "bash",
        [
          "-lc",
          "command -v git >/dev/null || (sudo apt-get update -qq && sudo apt-get install -y -qq git); command -v gh >/dev/null || true",
        ],
        { timeoutMs: 180_000 },
      );

      const cloneUrl = `https://github.com/${repo.owner}/${repo.repo}.git`;
      await session.exec(
        "bash",
        [
          "-lc",
          `rm -rf ${REPO_DIR} && git clone --depth 50 --branch ${JSON.stringify(repo.baseBranch)} ${JSON.stringify(cloneUrl)} ${REPO_DIR}`,
        ],
        { timeoutMs: 180_000 },
      );
      await session.exec(
        "bash",
        ["-lc", `git checkout -B ${JSON.stringify(branch)}`],
        { cwd: REPO_DIR },
      );

      await writeStatus(session, {
        status: "RUNNING",
        text: "Consol harness is working…",
        branch,
      });

      const harness = await runHarness({
        sandbox: session,
        cwd: REPO_DIR,
        system: BUILD_SYSTEM,
        prompt,
        abortSignal: abort.signal,
        onEvent: (event) => {
          if (event.type === "status" || event.type === "tool") {
            void writeStatus(session, {
              status: "RUNNING",
              text:
                event.type === "tool"
                  ? `Running ${event.name}…`
                  : event.text,
              branch,
            });
          }
        },
      });

      const finished = await finishBuild({
        session,
        branch,
        title,
        workItemId,
        owner: repo.owner,
        repo: repo.repo,
        baseBranch: repo.baseBranch,
        summary: harness.text,
      });

      if (!finished.prUrl) {
        await writeStatus(session, {
          status: "ERROR",
          text: finished.text,
          branch,
        });
        await session.destroy().catch(() => undefined);
        inFlight.delete(runId);
        return {
          externalAgentId: runId,
          externalRunId: runId,
          agentUrl: `consol://vercel/${runId}`,
          status: "ERROR",
          prUrl: null,
          branch,
          text: finished.text,
          dryRun: false,
          metadata: { sandbox: session.meta },
        };
      }

      await writeStatus(session, {
        status: "FINISHED",
        prUrl: finished.prUrl,
        branch,
        text: finished.text.slice(0, 4000),
      });
      await session.destroy().catch(() => undefined);
      inFlight.delete(runId);

      return {
        externalAgentId: runId,
        externalRunId: runId,
        agentUrl: `consol://vercel/${runId}`,
        status: "FINISHED",
        prUrl: finished.prUrl,
        branch,
        text: finished.text.slice(0, 4000),
        dryRun: false,
        metadata: { sandbox: session.meta },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await writeStatus(session, {
        status: "ERROR",
        text: message,
        branch,
      }).catch(() => undefined);
      await session.destroy().catch(() => undefined);
      inFlight.delete(runId);
      throw error;
    }
  },

  async poll({ externalRunId }): Promise<CodingAgentRunState> {
    if (externalRunId.startsWith("consol-dry-")) {
      return {
        status: "FINISHED",
        prUrl: null,
        branch: null,
        text: "Consol dry-run.",
      };
    }
    const session = await attachVercelSandbox(externalRunId);
    if (!session) {
      // Sandbox already destroyed — treat missing status as done unknown.
      return {
        status: "ERROR",
        prUrl: null,
        branch: null,
        text: "Sandbox no longer available and no status was recorded.",
      };
    }
    const status = await readStatus(session);
    if (
      status &&
      (status.status === "FINISHED" ||
        status.status === "ERROR" ||
        status.status === "CANCELLED")
    ) {
      await session.destroy().catch(() => undefined);
      return status;
    }
    return (
      status ?? {
        status: "RUNNING",
        prUrl: null,
        branch: null,
        text: "Consol harness is running…",
      }
    );
  },

  async stop({ externalRunId }) {
    if (externalRunId.startsWith("consol-dry-")) {
      return { dryRun: true };
    }
    inFlight.get(externalRunId)?.abort();
    inFlight.delete(externalRunId);
    const session = await attachVercelSandbox(externalRunId);
    if (session) {
      await writeStatus(session, {
        status: "CANCELLED",
        text: "Stopped from Consol.",
      }).catch(() => undefined);
      await session.destroy().catch(() => undefined);
    }
    return { dryRun: false };
  },

  isTerminal: (status) =>
    status === "FINISHED" || status === "ERROR" || status === "CANCELLED",
  isSuccessful: (status) => status === "FINISHED",
};
