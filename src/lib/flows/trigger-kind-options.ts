import type { TriggerKind } from "@/lib/flows/trigger-kinds";

/**
 * Display metadata for trigger kinds, safe to import from client components
 * (`trigger-kinds.ts` pulls in node:crypto and croner). `TRIGGER_KINDS` reuses
 * these labels, so a new kind is declared in both places.
 */
export type TriggerKindOption = {
  kind: TriggerKind;
  label: string;
  description: string;
};

export const TRIGGER_KIND_OPTIONS: Record<TriggerKind, TriggerKindOption> = {
  api: {
    kind: "api",
    label: "API",
    description: "Start the flow with an authenticated HTTP request.",
  },
  schedule: {
    kind: "schedule",
    label: "Schedule",
    description: "Start the flow on a cron schedule with fixed inputs.",
  },
};
