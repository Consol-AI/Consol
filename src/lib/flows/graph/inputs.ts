import type { FlowInputField } from "@/lib/flows/types";
import type { ConfigField, FlowInputsConfig } from "@/lib/flows/graph/types";

/** Flow-level start form settings (formerly the Start node's config). */
export const FLOW_INPUT_FIELDS: ConfigField[] = [
  {
    key: "briefLabel",
    label: "Brief field label",
    kind: "string",
    required: true,
    maxLength: 40,
  },
  {
    key: "briefPlaceholder",
    label: "Brief placeholder",
    kind: "string",
    maxLength: 120,
  },
  { key: "collectRepo", label: "Ask for a repository", kind: "boolean" },
];

export const DEFAULT_FLOW_INPUTS: FlowInputsConfig = {
  briefLabel: "Brief",
  briefPlaceholder: "Context, constraints, and desired outcome",
  collectRepo: false,
};

/** Coerce stored settings (or an old Start node's config) to the v2 shape. */
export function normalizeFlowInputsConfig(raw: unknown): FlowInputsConfig {
  const record =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    briefLabel:
      typeof record.briefLabel === "string"
        ? record.briefLabel
        : DEFAULT_FLOW_INPUTS.briefLabel,
    briefPlaceholder:
      typeof record.briefPlaceholder === "string"
        ? record.briefPlaceholder
        : DEFAULT_FLOW_INPUTS.briefPlaceholder,
    collectRepo: record.collectRepo === true,
  };
}

/**
 * The fields collected when work starts: a title, the brief, and optionally
 * a repository. Same output the v1 Start node produced, so the Start-work
 * form doesn't change.
 */
export function flowInputsFromConfig(
  config: FlowInputsConfig | undefined,
): FlowInputField[] {
  const settings = config ?? DEFAULT_FLOW_INPUTS;
  const inputs: FlowInputField[] = [
    {
      key: "title",
      label: "Title",
      type: "string",
      required: true,
      placeholder: "What should this flow deliver?",
    },
    {
      key: "brief",
      label: settings.briefLabel.trim() || "Brief",
      type: "text",
      required: true,
      placeholder: settings.briefPlaceholder.trim() || undefined,
    },
  ];
  if (settings.collectRepo) {
    inputs.push({
      key: "repo",
      label: "Repository",
      type: "string",
      required: false,
      placeholder: "owner/repo",
    });
  }
  return inputs;
}
