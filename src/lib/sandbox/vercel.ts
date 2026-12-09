import { Sandbox } from "@vercel/sandbox";
import type {
  SandboxCreateOptions,
  SandboxExecOptions,
  SandboxExecResult,
  SandboxFile,
  SandboxRuntime,
  SandboxSession,
  SandboxSessionMeta,
} from "@/lib/sandbox/types";

const DEFAULT_WORKDIR = "/vercel/sandbox";

function timeoutMs(opts?: SandboxCreateOptions): number {
  if (opts?.timeoutMs && opts.timeoutMs > 0) return opts.timeoutMs;
  const raw = process.env.CONSOL_SANDBOX_TIMEOUT_MS?.trim();
  const n = raw ? Number(raw) : 45 * 60 * 1000;
  return Number.isFinite(n) && n > 0 ? n : 45 * 60 * 1000;
}

function vercelReady(): boolean {
  // Sandbox SDK uses Vercel OIDC on Vercel deploys, or a token locally.
  // AI_GATEWAY_API_KEY alone is not enough to create sandboxes.
  return Boolean(
    process.env.VERCEL_OIDC_TOKEN?.trim() ||
      process.env.VERCEL_TOKEN?.trim() ||
      process.env.VERCEL?.trim(),
  );
}

class VercelSandboxSession implements SandboxSession {
  readonly id: string;
  readonly meta: SandboxSessionMeta;
  private box: Sandbox;
  private workdir: string;

  constructor(box: Sandbox, meta: SandboxSessionMeta, workdir: string) {
    this.box = box;
    this.id = meta.externalId;
    this.meta = meta;
    this.workdir = workdir;
  }

  async exec(
    cmd: string,
    args: string[] = [],
    opts: SandboxExecOptions = {},
  ): Promise<SandboxExecResult> {
    const cwd = opts.cwd ?? this.workdir;
    const result = await this.box.runCommand({
      cmd,
      args,
      cwd,
      env: opts.env,
      timeoutMs: opts.timeoutMs,
    });
    const stdout = await result.stdout();
    const stderr = await result.stderr();
    return {
      exitCode: result.exitCode,
      stdout,
      stderr,
    };
  }

  async writeFiles(files: SandboxFile[]): Promise<void> {
    await this.box.writeFiles(
      files.map((f) => ({
        path: f.path,
        content: typeof f.content === "string" ? Buffer.from(f.content) : f.content,
      })),
    );
  }

  async readFile(path: string): Promise<Buffer | null> {
    try {
      const buf = await this.box.readFileToBuffer({ path });
      return buf ?? null;
    } catch {
      return null;
    }
  }

  async destroy(): Promise<void> {
    await this.box.stop().catch(() => undefined);
  }
}

/**
 * Attach to an existing named Vercel sandbox (for poll/stop).
 */
export async function attachVercelSandbox(
  name: string,
): Promise<SandboxSession | null> {
  try {
    const box = await Sandbox.get({ name });
    const meta: SandboxSessionMeta = {
      runner: "vercel",
      image: "vercel-sandbox",
      externalId: name,
      startedAt: new Date().toISOString(),
    };
    return new VercelSandboxSession(box, meta, DEFAULT_WORKDIR);
  } catch {
    return null;
  }
}

export const vercelSandboxRuntime: SandboxRuntime = {
  key: "vercel",

  isConfigured() {
    return vercelReady();
  },

  async create(opts: SandboxCreateOptions = {}) {
    if (!vercelReady()) {
      throw new Error(
        "Vercel Sandbox is not configured. Set VERCEL_OIDC_TOKEN / VERCEL_TOKEN (or deploy on Vercel) and AI_GATEWAY_API_KEY.",
      );
    }

    const name =
      opts.name?.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 63) ||
      `consol-${Date.now()}`;
    const persistent = false;
    const box = await Sandbox.create({
      name,
      timeout: timeoutMs(opts),
      persistent,
      env: opts.env,
      resources: opts.nanoCpus
        ? { vcpus: Math.max(1, Math.round(opts.nanoCpus / 1e9)) }
        : undefined,
    });

    const workdir = opts.workdir?.trim() || DEFAULT_WORKDIR;
    const meta: SandboxSessionMeta = {
      runner: "vercel",
      image: "vercel-sandbox",
      externalId: name,
      startedAt: new Date().toISOString(),
    };
    return new VercelSandboxSession(box, meta, workdir);
  },
};
