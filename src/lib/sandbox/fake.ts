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

/**
 * In-memory sandbox for unit tests. Not a security boundary.
 */
export function createFakeSandboxRuntime(
  handlers?: {
    exec?: (
      cmd: string,
      args: string[],
      opts: SandboxExecOptions,
    ) => Promise<SandboxExecResult> | SandboxExecResult;
  },
): SandboxRuntime {
  const files = new Map<string, Buffer>();

  class FakeSession implements SandboxSession {
    readonly id: string;
    readonly meta: SandboxSessionMeta;
    private destroyed = false;

    constructor(meta: SandboxSessionMeta) {
      this.id = meta.externalId;
      this.meta = meta;
    }

    async exec(
      cmd: string,
      args: string[] = [],
      opts: SandboxExecOptions = {},
    ): Promise<SandboxExecResult> {
      if (this.destroyed) throw new Error("destroyed");
      if (handlers?.exec) return handlers.exec(cmd, args, opts);
      if (cmd === "cat" && args[0]) {
        const buf = files.get(args[0]);
        if (!buf) return { exitCode: 1, stdout: "", stderr: "missing" };
        return { exitCode: 0, stdout: buf.toString("utf8"), stderr: "" };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    }

    async writeFiles(list: SandboxFile[]): Promise<void> {
      for (const file of list) {
        files.set(
          file.path,
          typeof file.content === "string"
            ? Buffer.from(file.content, "utf8")
            : file.content,
        );
      }
    }

    async readFile(path: string): Promise<Buffer | null> {
      return files.get(path) ?? null;
    }

    async destroy(): Promise<void> {
      this.destroyed = true;
      files.clear();
    }
  }

  return {
    key: "fake",
    isConfigured: () => true,
    async create(opts: SandboxCreateOptions = {}) {
      const id = `fake-${randomUUID().slice(0, 8)}`;
      return new FakeSession({
        runner: "fake",
        image: opts.image || "fake",
        externalId: id,
        startedAt: new Date().toISOString(),
      });
    },
  };
}
