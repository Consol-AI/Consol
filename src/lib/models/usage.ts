import type { ModelUsage } from "@/lib/models/types";

/**
 * Map each provider's usage payload onto `ModelUsage`. Inputs are read
 * loosely (unknown) so a provider omitting a field yields `null` ("unknown"),
 * never 0.
 */

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function usage(
  modelRef: string,
  durationMs: number,
  fields: Omit<ModelUsage, "modelRef" | "durationMs" | "costSource">,
): ModelUsage {
  return {
    modelRef,
    ...fields,
    costSource: fields.costUsd === null ? "unknown" : "provider",
    durationMs: Math.max(0, Math.round(durationMs)),
  };
}

/** Anthropic Messages API `message.usage`. */
export function anthropicUsage(
  modelRef: string,
  raw: unknown,
  durationMs: number,
): ModelUsage {
  const u = record(raw);
  return usage(modelRef, durationMs, {
    inputTokens: count(u.input_tokens),
    outputTokens: count(u.output_tokens),
    cacheReadTokens: count(u.cache_read_input_tokens),
    cacheWriteTokens: count(u.cache_creation_input_tokens),
    costUsd: null,
  });
}

/** The `result` event of `claude -p --output-format stream-json|json`. */
export function claudeCliUsage(
  modelRef: string,
  resultEvent: unknown,
  durationMs: number,
): ModelUsage {
  const event = record(resultEvent);
  const u = record(event.usage);
  return usage(modelRef, count(event.duration_ms) ?? durationMs, {
    inputTokens: count(u.input_tokens),
    outputTokens: count(u.output_tokens),
    cacheReadTokens: count(u.cache_read_input_tokens),
    cacheWriteTokens: count(u.cache_creation_input_tokens),
    costUsd: count(event.total_cost_usd),
  });
}

/**
 * Grok Build CLI headless `json` / `streaming-json` spend fields.
 * Accepts either the single JSON result object or the terminal `end` event.
 */
export function grokCliUsage(
  modelRef: string,
  resultEvent: unknown,
  durationMs: number,
): ModelUsage {
  const event = record(resultEvent);
  const u = record(event.usage);
  return usage(modelRef, count(event.duration_ms) ?? durationMs, {
    inputTokens: count(u.input_tokens) ?? count(u.inputTokens),
    outputTokens: count(u.output_tokens) ?? count(u.outputTokens),
    cacheReadTokens:
      count(u.cache_read_input_tokens) ?? count(u.cacheReadTokens),
    cacheWriteTokens:
      count(u.cache_creation_input_tokens) ?? count(u.cacheWriteTokens),
    costUsd: count(event.total_cost_usd),
  });
}

/** AI SDK (`generateText().usage`) for OpenAI and the AI Gateway. */
export function aiSdkUsage(
  modelRef: string,
  raw: unknown,
  durationMs: number,
): ModelUsage {
  const u = record(raw);
  const details = record(u.inputTokenDetails);
  const cacheReadTokens =
    count(details.cacheReadTokens) ?? count(u.cachedInputTokens);
  const cacheWriteTokens = count(details.cacheWriteTokens);
  // AI SDK `inputTokens` includes cached tokens; report the uncached part so
  // it lines up with Anthropic's `input_tokens`.
  const total = count(u.inputTokens);
  const inputTokens =
    count(details.noCacheTokens) ??
    (total === null
      ? null
      : Math.max(0, total - (cacheReadTokens ?? 0) - (cacheWriteTokens ?? 0)));
  return usage(modelRef, durationMs, {
    inputTokens,
    outputTokens: count(u.outputTokens),
    cacheReadTokens,
    cacheWriteTokens,
    costUsd: null,
  });
}

/** Sum several calls (e.g. one stage that called the model more than once). */
export function sumUsage(items: ModelUsage[]): ModelUsage | null {
  if (items.length === 0) return null;
  if (items.length === 1) return items[0]!;
  const add = (key: keyof Pick<
    ModelUsage,
    "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens" | "costUsd"
  >) =>
    items.some((i) => i[key] === null)
      ? null
      : items.reduce((total, i) => total + (i[key] ?? 0), 0);
  const refs = [...new Set(items.map((i) => i.modelRef))];
  const costUsd = add("costUsd");
  return {
    modelRef: refs.join(","),
    inputTokens: add("inputTokens"),
    outputTokens: add("outputTokens"),
    cacheReadTokens: add("cacheReadTokens"),
    cacheWriteTokens: add("cacheWriteTokens"),
    costUsd,
    costSource: costUsd === null ? "unknown" : "provider",
    durationMs: items.reduce((total, i) => total + i.durationMs, 0),
  };
}
