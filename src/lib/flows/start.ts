import { formatFlowInputsBlock } from "@/lib/flows/types";
import type { FlowDefinition } from "@/lib/flows/types";
import { queueStageIfAutomated } from "@/lib/flows/runtime";
import {
  compileStrategy,
  formatStrategyBlock,
  setStrategyStatus,
  type FlowStrategy,
} from "@/lib/flows/strategy";
import {
  addMessage,
  createWorkItem,
  ensureOrgProcess,
  listStages,
  type Process,
  type Stage,
  type WorkItem,
} from "@/lib/factory";

/** Title for a new item: the title input, else the flow's main text input. */
export function flowItemTitle(
  flow: FlowDefinition,
  inputs: Record<string, string>,
): string {
  return (
    inputs.title?.trim() ||
    inputs.goal?.trim() ||
    inputs.opportunity?.trim() ||
    flow.name
  );
}

/**
 * Create a work item at the flow's entry stage and queue that stage when
 * it is automated. Inputs must already be validated against `flow.inputs`.
 * Shared by the Start-flow wizard, confirmed chat proposals and triggers.
 *
 * With a `strategy`, the item runs on the strategy's own process
 * (`strategy:<id>`); a fallback strategy (or one that no longer compiles)
 * starts on the base flow and leaves a note on the item explaining why.
 */
export async function startFlowWorkItem(input: {
  organizationId: string;
  actorSub: string;
  flow: FlowDefinition;
  inputs: Record<string, string>;
  origin?: Record<string, string> | null;
  strategy?: FlowStrategy | null;
}): Promise<{ process: Process; item: WorkItem; entry: Stage }> {
  const { strategy } = input;
  const tailored =
    strategy && strategy.status !== "fallback" ? compileStrategy(strategy) : undefined;
  const flow = tailored ?? input.flow;
  const process = await ensureOrgProcess({
    organizationId: input.organizationId,
    templateKey: flow.key,
    createdBy: input.actorSub,
    flow,
  });
  const stages = await listStages(process.id);
  const entry = stages.find((s) => s.stage_key === flow.entry) ?? stages[0];
  if (!entry) throw new Error("Flow has no entry stage");

  const body = [
    formatFlowInputsBlock(input.inputs, flow.inputs),
    tailored && strategy ? formatStrategyBlock(strategy) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const item = await createWorkItem({
    processId: process.id,
    stageId: entry.id,
    title: flowItemTitle(flow, input.inputs),
    body,
    inputs: input.inputs,
    createdBy: input.actorSub,
    origin: input.origin ?? null,
  });

  if (strategy) {
    const note = tailored
      ? `Strategy applied (${strategy.id}): running ${tailored.stages.length} tailored steps.`
      : `Standard steps used: ${strategy.fallbackReason ?? "the strategy could not be applied."}`;
    await addMessage({
      organizationId: input.organizationId,
      processId: process.id,
      workItemId: item.id,
      role: "system",
      content: note,
      authorName: "Strategy",
    });
    await setStrategyStatus({
      strategyId: strategy.id,
      status: tailored ? "started" : "fallback",
      actorSub: input.actorSub,
      workItemId: item.id,
    });
  }

  await queueStageIfAutomated({
    itemId: item.id,
    stage: entry,
    actorSub: input.actorSub,
  });
  return { process, item, entry };
}
