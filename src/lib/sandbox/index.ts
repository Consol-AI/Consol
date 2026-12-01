import { dockerSandboxRuntime, sandboxImage } from "@/lib/sandbox/docker";
import type { SandboxRuntime } from "@/lib/sandbox/types";

export type * from "@/lib/sandbox/types";
export { createFakeSandboxRuntime } from "@/lib/sandbox/fake";
export { sandboxImage };

const RUNTIMES: Record<string, SandboxRuntime> = {
  [dockerSandboxRuntime.key]: dockerSandboxRuntime,
};

/**
 * Which sandbox runner to use:
 *   CONSOL_SANDBOX_RUNNER=docker|none
 * Unset / none → sandboxes disabled (coding agent falls back to Cursor / local).
 */
export function configuredSandboxRunnerKey(): string | null {
  const raw = process.env.CONSOL_SANDBOX_RUNNER?.trim().toLowerCase();
  if (!raw || raw === "none" || raw === "off" || raw === "0" || raw === "false") {
    return null;
  }
  return raw;
}

export function getSandboxRuntime(
  key?: string | null,
): SandboxRuntime | null {
  const wanted = (key ?? configuredSandboxRunnerKey())?.trim().toLowerCase();
  if (!wanted) return null;
  return RUNTIMES[wanted] ?? null;
}

/** True when a runner is selected and reports itself ready. */
export async function sandboxRuntimeReady(): Promise<boolean> {
  const runtime = getSandboxRuntime();
  if (!runtime) return false;
  return runtime.isConfigured();
}

export function listSandboxRuntimes(): SandboxRuntime[] {
  return Object.values(RUNTIMES);
}
