import { createGateway } from "@ai-sdk/gateway";
import { generateText, streamText } from "ai";
import type { TextModel } from "@/lib/models/types";
import { aiSdkUsage } from "@/lib/models/usage";

/** Default AI Gateway model id (`provider/model`). */
export const DEFAULT_GATEWAY_MODEL = "anthropic/claude-sonnet-4.5";

export function gatewayConfigured(): boolean {
  return Boolean(process.env.AI_GATEWAY_API_KEY?.trim());
}

/**
 * Normalize a stored / env model id into Gateway's `provider/model` form.
 * Accepts `gateway:anthropic/claude-sonnet-4.5`, `anthropic/claude-sonnet-4.5`,
 * or legacy shorthand like `gpt-4o-mini` → `openai/gpt-4o-mini`.
 */
export function normalizeGatewayModelId(raw?: string | null): string {
  let value = (raw ?? "").trim();
  if (!value) return DEFAULT_GATEWAY_MODEL;
  if (value.toLowerCase().startsWith("gateway:")) {
    value = value.slice("gateway:".length).trim();
  }
  if (!value) return DEFAULT_GATEWAY_MODEL;
  if (value.includes("/")) return value;
  if (/^(gpt-|o\d|text-embedding)/i.test(value)) {
    return `openai/${value}`;
  }
  return value;
}

function gatewayProvider() {
  return createGateway({
    apiKey: process.env.AI_GATEWAY_API_KEY?.trim(),
  });
}

/** Text model routed exclusively through Vercel AI Gateway. */
export function gatewayModel(model = DEFAULT_GATEWAY_MODEL): TextModel {
  const modelId = normalizeGatewayModelId(model);
  const languageModel = () => gatewayProvider()(modelId);
  return {
    ref: `gateway:${modelId}`,
    async generate({ system, prompt, abortSignal, onUsage }) {
      const started = Date.now();
      const result = await generateText({
        model: languageModel(),
        system,
        prompt,
        abortSignal,
      });
      onUsage?.(
        aiSdkUsage(`gateway:${modelId}`, result.usage, Date.now() - started),
      );
      return result.text.trim();
    },
    async *stream({ system, messages }) {
      const result = streamText({
        model: languageModel(),
        system,
        messages,
      });
      yield* result.textStream;
    },
  };
}
