import type { SandboxRuntime } from "@/lib/sandbox/types";
import { vercelSandboxRuntime } from "@/lib/sandbox/vercel";

export type * from "@/lib/sandbox/types";
export { createFakeSandboxRuntime } from "@/lib/sandbox/fake";
export { attachVercelSandbox } from "@/lib/sandbox/vercel";

const RUNTIMES: Record<string, SandboxRuntime> = {
  [vercelSandboxRuntime.key]: vercelSandboxRuntime,
};

/**
 * Which sandbox runner to use:
 *   CONSOL_SANDBOX_RUNNER=vercel|none
 * Unset / none → sandboxes disabled (builds fail closed unless dry-run).
 * Default when unset but Vercel looks configured: vercel.
 */
export function configuredSandboxRunnerKey(): string | null {
  const raw = process.env.CONSOL_SANDBOX_RUNNER?.trim().toLowerCase();
  if (raw === "none" || raw === "off" || raw === "0" || raw === "false") {
    return null;
  }
  if (raw) return raw;
  // Prefer vercel when credentials exist so Consol builds work out of the box.
  if (vercelSandboxRuntime.isConfigured()) return vercelSandboxRuntime.key;
  return null;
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
