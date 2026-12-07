import { runMergePullRequest } from "@/lib/flows/scripts/merge-pr";
import { runOpenPullRequest } from "@/lib/flows/scripts/open-pr";
import { runPullAndRun } from "@/lib/flows/scripts/pull-and-run";
import { runCodingAgentBuild } from "@/lib/flows/scripts/run-coding-agent";
import { runValidateEvidence } from "@/lib/flows/scripts/validate-evidence";
import { runValidatePrChecks } from "@/lib/flows/scripts/validate-pr-checks";
import { runVerifyDelivery } from "@/lib/flows/scripts/verify-delivery";
import type { ScriptRunInput, ScriptRunResult } from "@/lib/flows/scripts/types";

const SCRIPT_RUNNERS: Record<
  string,
  (input: ScriptRunInput) => ScriptRunResult | Promise<ScriptRunResult>
> = {
  "verify-delivery": runVerifyDelivery,
  "validate-evidence": runValidateEvidence,
  "open-pr": runOpenPullRequest,
  "coding-agent": runCodingAgentBuild,
  /** Legacy path key; existing stages still point here. */
  "cursor-build": runCodingAgentBuild,
  "validate-pr-checks": runValidatePrChecks,
  "merge-pr": runMergePullRequest,
  "pull-and-run": runPullAndRun,
};

function runInline(input: ScriptRunInput): ScriptRunResult {
  const source = (input.inline ?? "").trim().toLowerCase();
  if (!source) {
    return {
      ok: true,
      outcome: "success",
      summary: "Inline script empty — treated as success.",
    };
  }
  if (source.includes("fail") || source === "false" || source === "0") {
    return {
      ok: false,
      outcome: "failure",
      summary: "Inline script reported failure.",
    };
  }
  return {
    ok: true,
    outcome: "success",
    summary: "Inline script reported success.",
  };
}

export async function runFlowScript(input: {
  path?: string;
  inline?: string;
  config?: Record<string, unknown>;
  title: string;
  body: string;
  inputs?: Record<string, string>;
  stageKey: string;
  organizationId?: string;
  processId?: string;
  workItemId?: string;
  actorSub?: string;
}): Promise<ScriptRunResult> {
  const payload: ScriptRunInput = {
    title: input.title,
    body: input.body,
    inputs: input.inputs,
    stageKey: input.stageKey,
    inline: input.inline,
    config: input.config,
    organizationId: input.organizationId,
    processId: input.processId,
    workItemId: input.workItemId,
    actorSub: input.actorSub,
  };

  if (input.path) {
    const runner = SCRIPT_RUNNERS[input.path];
    if (!runner) {
      return {
        ok: false,
        outcome: "failure",
        summary: `Unknown script path: ${input.path}`,
      };
    }
    return runner(payload);
  }

  return runInline(payload);
}

export type { ScriptRunInput, ScriptRunResult };
