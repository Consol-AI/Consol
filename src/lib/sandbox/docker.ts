import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type {
  SandboxCreateOptions,
  SandboxExecOptions,
  SandboxExecResult,
  SandboxFile,
  SandboxRuntime,
  SandboxSession,
  SandboxSessionMeta,
} from "@/lib/sandbox/types";

const DEFAULT_IMAGE = "consol-sandbox:local";
const DEFAULT_WORKDIR = "/workspace";

function dockerBin(): string {
  return process.env.CONSOL_DOCKER_BIN?.trim() || "docker";
}

export function sandboxImage(): string {
  return process.env.CONSOL_SANDBOX_IMAGE?.trim() || DEFAULT_IMAGE;
}

function runDocker(
  args: string[],
  opts?: { input?: string | Buffer; timeoutMs?: number },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(dockerBin(), args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer =
      opts?.timeoutMs && opts.timeoutMs > 0
        ? setTimeout(() => {
            child.kill("SIGKILL");
            if (!settled) {
              settled = true;
              reject(new Error(`docker ${args[0]} timed out after ${opts.timeoutMs}ms`));
            }
          }, opts.timeoutMs)
        : null;

    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve({ exitCode: code ?? 1, stdout, stderr });
      }
    });

    if (opts?.input != null) {
      child.stdin.end(opts.input);
    } else {
      child.stdin.end();
    }
  });
}

async function assertDocker(): Promise<void> {
  const result = await runDocker(["version", "--format", "{{.Server.Version}}"], {
    timeoutMs: 8_000,
  }).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Docker is not available for Consol sandboxes (${message}). Install Docker and ensure the worker can reach the Docker API, or unset CONSOL_SANDBOX_RUNNER.`,
    );
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Docker is not available for Consol sandboxes: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.exitCode}`}`,
    );
  }
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

class DockerSandboxSession implements SandboxSession {
  readonly id: string;
  readonly meta: SandboxSessionMeta;
  private destroyed = false;

  constructor(
    private readonly containerId: string,
    meta: SandboxSessionMeta,
  ) {
    this.id = containerId;
    this.meta = meta;
  }

  async exec(
    cmd: string,
    args: string[] = [],
    opts: SandboxExecOptions = {},
  ): Promise<SandboxExecResult> {
    this.ensureAlive();
    const execArgs = ["exec"];
    if (opts.detached) execArgs.push("-d");
    if (opts.cwd) execArgs.push("-w", opts.cwd);
    if (opts.env) {
      for (const [key, value] of Object.entries(opts.env)) {
        execArgs.push("-e", `${key}=${value}`);
      }
    }
    // Use a shell only when we need stdin piping for non-detached commands
    // with input; otherwise pass argv directly.
    if (opts.input != null && !opts.detached) {
      const quoted = [cmd, ...args].map(shellQuote).join(" ");
      execArgs.push("-i", this.containerId, "bash", "-lc", quoted);
      const result = await runDocker(execArgs, {
        input: opts.input,
        timeoutMs: opts.timeoutMs,
      });
      return {
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    }

    execArgs.push(this.containerId, cmd, ...args);
    const result = await runDocker(execArgs, { timeoutMs: opts.timeoutMs });
    return {
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  }

  async writeFiles(files: SandboxFile[]): Promise<void> {
    this.ensureAlive();
    for (const file of files) {
      const dir = file.path.includes("/")
        ? file.path.slice(0, file.path.lastIndexOf("/"))
        : "";
      if (dir) {
        const mkdir = await this.exec("mkdir", ["-p", dir]);
        if (mkdir.exitCode !== 0) {
          throw new Error(
            `sandbox mkdir failed for ${dir}: ${mkdir.stderr || mkdir.stdout}`,
          );
        }
      }
      const content =
        typeof file.content === "string"
          ? Buffer.from(file.content, "utf8")
          : file.content;
      // docker exec -i … tee writes stdin to the path.
      const teeArgs = ["exec", "-i", this.containerId, "tee", file.path];
      const written = await runDocker(teeArgs, { input: content, timeoutMs: 60_000 });
      if (written.exitCode !== 0) {
        throw new Error(
          `sandbox write failed for ${file.path}: ${written.stderr || written.stdout}`,
        );
      }
      if (file.mode != null) {
        const mode = (file.mode & 0o777).toString(8).padStart(3, "0");
        const chmod = await this.exec("chmod", [mode, file.path]);
        if (chmod.exitCode !== 0) {
          throw new Error(
            `sandbox chmod failed for ${file.path}: ${chmod.stderr || chmod.stdout}`,
          );
        }
      }
    }
  }

  async readFile(filePath: string): Promise<Buffer | null> {
    this.ensureAlive();
    const result = await this.exec("cat", [filePath]);
    if (result.exitCode !== 0) return null;
    return Buffer.from(result.stdout, "utf8");
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    await runDocker(["rm", "-f", this.containerId], { timeoutMs: 30_000 }).catch(
      () => undefined,
    );
  }

  private ensureAlive() {
    if (this.destroyed) {
      throw new Error(`Sandbox ${this.id} has already been destroyed`);
    }
  }
}

/** Re-attach to an existing container (poll / stop after worker restart). */
export function attachDockerSandbox(
  containerId: string,
  meta?: Partial<SandboxSessionMeta>,
): SandboxSession {
  const id = containerId.trim();
  if (!id) throw new Error("container id required");
  return new DockerSandboxSession(id, {
    runner: meta?.runner ?? "docker",
    image: meta?.image ?? sandboxImage(),
    externalId: id,
    startedAt: meta?.startedAt ?? new Date().toISOString(),
  });
}

export async function dockerContainerRunning(containerId: string): Promise<boolean> {
  const result = await runDocker(
    ["inspect", "-f", "{{.State.Running}}", containerId],
    { timeoutMs: 10_000 },
  ).catch(() => null);
  if (!result || result.exitCode !== 0) return false;
  return result.stdout.trim() === "true";
}

export const dockerSandboxRuntime: SandboxRuntime = {
  key: "docker",

  async isConfigured() {
    try {
      await assertDocker();
      return true;
    } catch {
      return false;
    }
  },

  async create(opts: SandboxCreateOptions = {}) {
    await assertDocker();
    const image = opts.image?.trim() || sandboxImage();
    const workdir = opts.workdir?.trim() || DEFAULT_WORKDIR;
    const name = `consol-sbx-${opts.name?.trim() || randomUUID().slice(0, 8)}`;
    const startedAt = new Date().toISOString();

    const args = ["run", "-d", "--name", name, "--workdir", workdir];
    if (opts.network === "none") args.push("--network", "none");
    if (opts.memoryBytes && opts.memoryBytes > 0) {
      args.push("--memory", String(opts.memoryBytes));
    }
    if (opts.nanoCpus && opts.nanoCpus > 0) {
      args.push("--cpus", String(opts.nanoCpus / 1e9));
    }
    if (opts.env) {
      for (const [key, value] of Object.entries(opts.env)) {
        args.push("-e", `${key}=${value}`);
      }
    }
    const labels = {
      "consol.sandbox": "1",
      ...(opts.labels ?? {}),
    };
    for (const [key, value] of Object.entries(labels)) {
      args.push("--label", `${key}=${value}`);
    }
    args.push(image);

    const created = await runDocker(args, { timeoutMs: 120_000 });
    if (created.exitCode !== 0) {
      throw new Error(
        `Failed to create sandbox container from ${image}: ${created.stderr.trim() || created.stdout.trim() || `exit ${created.exitCode}`}`,
      );
    }
    const containerId = created.stdout.trim();
    if (!containerId) {
      throw new Error(`Docker run returned no container id for image ${image}`);
    }

    const meta: SandboxSessionMeta = {
      runner: "docker",
      image,
      externalId: containerId,
      startedAt,
    };

    const session = new DockerSandboxSession(containerId, meta);

    if (opts.timeoutMs && opts.timeoutMs > 0) {
      const stopAfter = opts.timeoutMs;
      setTimeout(() => {
        void session.destroy();
      }, stopAfter).unref?.();
    }

    return session;
  },
};
