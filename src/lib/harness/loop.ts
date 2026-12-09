import { createGateway } from "@ai-sdk/gateway";
import { generateText, stepCountIs } from "ai";
import {
  DEFAULT_GATEWAY_MODEL,
  gatewayConfigured,
  normalizeGatewayModelId,
} from "@/lib/models/gateway";
import type { SandboxSession } from "@/lib/sandbox/types";
import { buildSandboxTools } from "@/lib/harness/tools";

export type HarnessEvent =
  | { type: "status"; text: string }
  | { type: "text"; text: string }
  | { type: "tool"; name: string; detail?: string };

export type HarnessResult = {
  text: string;
  steps: number;
};

function harnessModelId(): string {
  return normalizeGatewayModelId(
    process.env.CONSOL_HARNESS_MODEL?.trim() ||
      process.env.CONSOL_CODING_AGENT_MODEL?.trim() ||
      process.env.CONSOL_MODEL?.trim() ||
      DEFAULT_GATEWAY_MODEL,
  );
}

function maxSteps(): number {
  const raw = process.env.CONSOL_HARNESS_MAX_STEPS?.trim();
  const n = raw ? Number(raw) : 40;
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 80) : 40;
}

/**
 * Consol-owned agent loop: model via AI Gateway, tools via sandbox.
 */
export async function runHarness(input: {
  sandbox: SandboxSession;
  cwd: string;
  system: string;
  prompt: string;
  abortSignal?: AbortSignal;
  onEvent?: (event: HarnessEvent) => void;
}): Promise<HarnessResult> {
  if (!gatewayConfigured()) {
    throw new Error("Consol harness requires AI_GATEWAY_API_KEY");
  }

  const modelId = harnessModelId();
  const gateway = createGateway({
    apiKey: process.env.AI_GATEWAY_API_KEY?.trim(),
  });
  const tools = buildSandboxTools(input.sandbox, input.cwd);

  input.onEvent?.({
    type: "status",
    text: `Harness starting (${modelId})…`,
  });

  const result = await generateText({
    model: gateway(modelId),
    system: input.system,
    prompt: input.prompt,
    tools,
    stopWhen: stepCountIs(maxSteps()),
    abortSignal: input.abortSignal,
    onStepFinish: ({ toolCalls }) => {
      for (const call of toolCalls ?? []) {
        input.onEvent?.({
          type: "tool",
          name: call.toolName,
          detail:
            typeof call.input === "object" && call.input
              ? JSON.stringify(call.input).slice(0, 200)
              : undefined,
        });
      }
    },
  });

  const text = result.text.trim();
  if (text) input.onEvent?.({ type: "text", text });

  return {
    text: text || "(harness finished with no summary)",
    steps: result.steps?.length ?? 0,
  };
}
