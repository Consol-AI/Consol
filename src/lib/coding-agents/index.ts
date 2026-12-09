import { consolCodingAgent } from "@/lib/coding-agents/consol";
import type { CodingAgentProvider } from "@/lib/coding-agents/types";
import { gatewayConfigured } from "@/lib/models/gateway";
import { configuredSandboxRunnerKey, sandboxRuntimeReady } from "@/lib/sandbox";

export type * from "@/lib/coding-agents/types";

const PROVIDERS: Record<string, CodingAgentProvider> = {
  [consolCodingAgent.key]: consolCodingAgent,
};

function sandboxDryRunForced(): boolean {
  const flag = process.env.CONSOL_SANDBOX_DRY_RUN?.trim().toLowerCase();
  return flag === "1" || flag === "true";
}

/**
 * Sole coding agent is Consol (harness + Vercel Sandbox).
 * CONSOL_CODING_AGENT may still force `consol` explicitly.
 */
export function defaultCodingAgentKey(): string {
  return explainDefaultCodingAgent().key;
}

export type DefaultCodingAgentChoice = {
  key: string;
  reason: string;
};

export function explainDefaultCodingAgent(): DefaultCodingAgentChoice {
  const explicit = process.env.CONSOL_CODING_AGENT?.trim().toLowerCase();
  if (explicit && PROVIDERS[explicit]) {
    return { key: explicit, reason: "CONSOL_CODING_AGENT is set" };
  }
  if (sandboxDryRunForced()) {
    return {
      key: consolCodingAgent.key,
      reason: "CONSOL_SANDBOX_DRY_RUN is on",
    };
  }
  if (configuredSandboxRunnerKey() === "vercel") {
    return {
      key: consolCodingAgent.key,
      reason: "CONSOL_SANDBOX_RUNNER=vercel (or Vercel credentials detected)",
    };
  }
  if (gatewayConfigured()) {
    return {
      key: consolCodingAgent.key,
      reason: "AI_GATEWAY_API_KEY is set",
    };
  }
  return {
    key: consolCodingAgent.key,
    reason: "Consol is the only coding agent",
  };
}

/** Provider for a key (stage config `agent` / agent_runs.provider). */
export function getCodingAgent(key?: string | null): CodingAgentProvider | null {
  const wanted = key?.trim().toLowerCase();
  if (!wanted || wanted === "auto") return PROVIDERS[defaultCodingAgentKey()];
  return PROVIDERS[wanted] ?? null;
}

export function listCodingAgents(): CodingAgentProvider[] {
  return Object.values(PROVIDERS);
}

/** True when Consol builds can run (dry-run or live sandbox + gateway). */
export async function consolCodingAgentReady(): Promise<boolean> {
  if (sandboxDryRunForced()) return true;
  if (!gatewayConfigured()) return false;
  return sandboxRuntimeReady();
}
