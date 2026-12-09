import {
  DEFAULT_GATEWAY_MODEL,
  gatewayConfigured,
  gatewayModel,
  normalizeGatewayModelId,
} from "@/lib/models/gateway";
import { withFailover } from "@/lib/models/failover";
import { readModelPreferenceSync } from "@/lib/models/preference";
import type { TextModel } from "@/lib/models/types";

export type * from "@/lib/models/types";
export { isRetryableProviderError } from "@/lib/models/errors";
export {
  clearModelPreference,
  readModelPreference,
  writeModelPreference,
} from "@/lib/models/preference";
export {
  DEFAULT_GATEWAY_MODEL,
  gatewayConfigured,
  normalizeGatewayModelId,
} from "@/lib/models/gateway";

/**
 * Models go through Vercel AI Gateway only.
 * Refs: `gateway:<provider/model>` (e.g. `gateway:anthropic/claude-sonnet-4.5`).
 *
 * Resolution order:
 *   1. explicit `ref`
 *   2. workspace preference (`data/model-preference.json`)
 *   3. CONSOL_MODEL
 *   4. DEFAULT_GATEWAY_MODEL when AI_GATEWAY_API_KEY is set
 *
 * CONSOL_MODEL_FALLBACKS lists additional Gateway model ids.
 */

const PROVIDER_ORDER = ["gateway"] as const;

export type ModelProviderKey = (typeof PROVIDER_ORDER)[number];

export const MODEL_PROVIDER_LABELS: Record<ModelProviderKey, string> = {
  gateway: "AI Gateway",
};

const MODEL_PROVIDER_SETUP_HINTS: Record<ModelProviderKey, string> = {
  gateway: "Set AI_GATEWAY_API_KEY",
};

export type ModelOption = {
  ref: string;
  provider: string;
  label: string;
  model: string;
};

export type ModelProviderStatus = {
  provider: ModelProviderKey;
  label: string;
  configured: boolean;
  option: ModelOption | null;
  setupHint: string | null;
};

function parseRefList(raw: string | undefined | null): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** True when this ref resolves to a configured Gateway model. */
export function isModelRefConfigured(ref: string): boolean {
  return fromRef(ref) !== null;
}

function fromRef(ref: string): TextModel | null {
  if (!gatewayConfigured()) return null;
  const trimmed = ref.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("gateway:") ||
    trimmed.includes("/") ||
    /^(gpt-|o\d)/i.test(trimmed)
  ) {
    return gatewayModel(normalizeGatewayModelId(trimmed));
  }
  return null;
}

export function listConfiguredModelOptions(): ModelOption[] {
  return listModelProviderStatuses().flatMap((s) => (s.option ? [s.option] : []));
}

export function listModelProviderStatuses(): ModelProviderStatus[] {
  return PROVIDER_ORDER.map((key) => {
    const label = MODEL_PROVIDER_LABELS[key];
    if (!gatewayConfigured()) {
      return {
        provider: key,
        label,
        configured: false,
        option: null,
        setupHint: MODEL_PROVIDER_SETUP_HINTS[key],
      };
    }
    const model = DEFAULT_GATEWAY_MODEL;
    return {
      provider: key,
      label,
      configured: true,
      option: {
        ref: `gateway:${model}`,
        provider: key,
        label,
        model,
      },
      setupHint: null,
    };
  });
}

/**
 * Ordered Gateway models: primary + CONSOL_MODEL_FALLBACKS (Gateway ids only).
 */
export function resolveModelChain(ref?: string | null): TextModel[] {
  if (!gatewayConfigured()) return [];

  const preferred = [
    ref,
    readModelPreferenceSync()?.modelRef,
    process.env.CONSOL_MODEL,
  ];

  let primary: TextModel | null = null;
  for (const candidate of preferred) {
    if (!candidate?.trim()) continue;
    const model = fromRef(candidate);
    if (model) {
      primary = model;
      break;
    }
  }
  if (!primary) {
    primary = gatewayModel(DEFAULT_GATEWAY_MODEL);
  }

  const chain: TextModel[] = [primary];
  const seen = new Set([normalizeGatewayModelId(primary.ref)]);

  for (const fallbackRef of parseRefList(process.env.CONSOL_MODEL_FALLBACKS)) {
    const next =
      fromRef(fallbackRef) ?? gatewayModel(normalizeGatewayModelId(fallbackRef));
    const id = normalizeGatewayModelId(next.ref);
    if (seen.has(id)) continue;
    seen.add(id);
    chain.push(next);
  }

  return chain;
}

export function getTextModel(ref?: string | null): TextModel | null {
  const chain = resolveModelChain(ref);
  if (chain.length === 0) return null;
  return withFailover(chain);
}

export function getActiveModelRef(ref?: string | null): string | null {
  return resolveModelChain(ref)[0]?.ref ?? null;
}

export function getModelFailoverRefs(ref?: string | null): string[] {
  return resolveModelChain(ref).map((m) => m.ref);
}

export function hasTextModel(): boolean {
  return getTextModel() !== null;
}

export const MOCK_MODEL_HINT =
  "_Sample reply — set AI_GATEWAY_API_KEY in .env.local for live model responses through Vercel AI Gateway._";
