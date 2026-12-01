/**
 * Pluggable sandbox runtime: create an isolated workspace, exec commands,
 * move files, destroy. Backends (docker today; k8s / hosted fleets later)
 * schedule the same consol-sandbox image.
 */

export type SandboxNetworkMode = "default" | "none";

export type SandboxCreateOptions = {
  /** Image to run (docker runner). */
  image?: string;
  /** Human-readable name prefix for the instance. */
  name?: string;
  /** Environment injected into the sandbox (scoped credentials only). */
  env?: Record<string, string>;
  /** Working directory inside the sandbox. */
  workdir?: string;
  /** Soft lifetime hint in ms (best-effort; docker runner uses container stop). */
  timeoutMs?: number;
  /** CPU limit in nano-cpus (docker: NanoCpus). */
  nanoCpus?: number;
  /** Memory limit in bytes. */
  memoryBytes?: number;
  network?: SandboxNetworkMode;
  /** Labels for metering / GC (runner-specific). */
  labels?: Record<string, string>;
};

export type SandboxExecResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

export type SandboxExecOptions = {
  cwd?: string;
  env?: Record<string, string>;
  /** Detach: start the process and return without waiting. */
  detached?: boolean;
  input?: string;
  timeoutMs?: number;
};

export type SandboxFile = {
  path: string;
  content: Buffer | string;
  mode?: number;
};

export type SandboxSessionMeta = {
  runner: string;
  image: string;
  externalId: string;
  startedAt: string;
};

export interface SandboxSession {
  readonly id: string;
  readonly meta: SandboxSessionMeta;
  exec(
    cmd: string,
    args?: string[],
    opts?: SandboxExecOptions,
  ): Promise<SandboxExecResult>;
  writeFiles(files: SandboxFile[]): Promise<void>;
  readFile(path: string): Promise<Buffer | null>;
  destroy(): Promise<void>;
}

export interface SandboxRuntime {
  readonly key: string;
  isConfigured(): boolean | Promise<boolean>;
  create(opts?: SandboxCreateOptions): Promise<SandboxSession>;
}
