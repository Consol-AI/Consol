import { invokeAgent } from "@/lib/agents";
import type { AgentToolName } from "@/lib/agents/types";
import {
  FlowStoppedError,
  StageHaltedError,
  isStoppedStatus,
} from "@/lib/flows/errors";
import {
  MAX_AUTO_REWORK_CYCLES,
  automaticFailureStreak,
  reworkLimitReached,
} from "@/lib/flows/rework";
import {
  feedbackExcerpt,
  normalizeFeedback,
  pendingFeedbackForStage,
} from "@/lib/flows/feedback";
import {
  executeHttpRequest,
  normalizeHttpMethod,
} from "@/lib/flows/http";
import { runFlowScript } from "@/lib/flows/scripts";
import { isMeetingStage, runsWhenEntered } from "@/lib/flows/stage-config";
import { cancelAgentRunsForWorkItem } from "@/lib/flows/stop";
import { resolveRepo } from "@/lib/integrations/local";
import { enqueueStageExecution } from "@/lib/jobs/enqueue";
import {
  resolveTransition,
  targetStageKeyForOutcome,
} from "@/lib/flows/transitions";
import {
  addMessage,
  addStageRunEvent,
  getProcess,
  getWorkItem,
  listStageRunEvents,
  listStageTransitions,
  listStages,
  moveWorkItem,
  setWorkItemStatus,
  stageConfig,
  type Stage,
  type StageTransition,
  type WorkItem,
  updateWorkItem,
} from "@/lib/factory";

export type AdvanceOutcome =
  | "default"
  | "approve"
  | "reject"
  | "success"
  | "failure"
  | "pending"
  | "done"
  | "skip";

export type AdvanceResult = {
  item: WorkItem;
  fromStageKey: string;
  toStageKey: string | null;
  outcome: string;
  summary: string;
  completed: boolean;
  /** True when a script/agent is still running and the item did not advance. */
  pending?: boolean;
};

export {
  legalOutcomesForStage,
  resolveTransition,
  targetStageKeyForOutcome,
} from "@/lib/flows/transitions";

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asToolList(value: unknown): AgentToolName[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is AgentToolName => typeof v === "string");
}

async function appendSystemNote(input: {
  processId: string;
  workItemId: string;
  content: string;
  authorName: string;
}) {
  await addMessage({
    processId: input.processId,
    workItemId: input.workItemId,
    role: "system",
    content: input.content,
    authorName: input.authorName,
  });
}

/**
 * Throw if the item was stopped/deleted or the job was cancelled. Called
 * before any write that follows long-running work.
 */
async function assertStillRunning(
  itemId: string,
  signal?: AbortSignal,
): Promise<WorkItem> {
  if (signal?.aborted) throw new FlowStoppedError();
  const item = await getWorkItem(itemId);
  if (!item || isStoppedStatus(item.status)) throw new FlowStoppedError();
  return item;
}

export async function runAgentStage(input: {
  item: WorkItem;
  stage: Stage;
  actorSub: string;
  signal?: AbortSignal;
}): Promise<{ summary: string; content: string }> {
  const config = stageConfig(input.stage);
  const agentKey = asString(config.agentKey, "forge");
  const rolePrompt = asString(config.rolePrompt);
  const allowedTools = asToolList(config.allowedTools);
  const flowProcess = await getProcess(input.item.process_id);
  const repo = await resolveRepo(input.item.inputs);
  const stageKey = input.stage.stage_key || input.stage.id;
  const pending = pendingFeedbackForStage(
    await listStageRunEvents(input.item.id),
    stageKey,
  );

  const result = await invokeAgent({
    reviewerFeedback: pending?.feedback,
    organizationId: flowProcess?.organization_id,
    agentKey,
    rolePrompt: rolePrompt || undefined,
    allowedTools: allowedTools.length ? allowedTools : undefined,
    model: asString(config.model) || undefined,
    workItemTitle: input.item.title,
    workItemBody: input.item.body,
    workItemInputs: input.item.inputs,
    stageName: input.stage.name,
    signal: input.signal,
    repo,
  });

  // Stopped while the agent was thinking: drop its output.
  await assertStillRunning(input.item.id, input.signal);

  const summary = pending
    ? `${result.agentName} revised the ${input.stage.name} draft based on reviewer feedback.`
    : `${result.agentName} produced a ${input.stage.name} draft.`;

  const nextBody = [
    input.item.body.trim(),
    "",
    `---`,
    `### ${input.stage.name} (${result.agentName})`,
    result.content,
  ]
    .join("\n")
    .trim();

  await updateWorkItem({
    itemId: input.item.id,
    title: input.item.title,
    body: nextBody,
  });

  await appendSystemNote({
    processId: input.item.process_id,
    workItemId: input.item.id,
    content: result.content,
    authorName: result.agentName,
  });

  await addStageRunEvent({
    workItemId: input.item.id,
    processId: input.item.process_id,
    stageKey,
    stageType: "agent",
    outcome: "done",
    summary,
    createdBy: input.actorSub,
    metadata:
      result.knowledgeIds?.length || pending || result.usage || result.mock
        ? {
            ...(result.knowledgeIds?.length
              ? { knowledgeIds: result.knowledgeIds }
              : {}),
            ...(pending ? { addressedFeedbackEventId: pending.eventId } : {}),
            // Token/cost metering; mock replies are flagged so stats skip them.
            ...(result.usage ? { usage: result.usage } : {}),
            ...(result.mock ? { mock: true } : {}),
          }
        : undefined,
  });

  return {
    summary,
    content: result.content,
  };
}

export async function runScriptStage(input: {
  item: WorkItem;
  stage: Stage;
  actorSub: string;
  organizationId?: string;
  signal?: AbortSignal;
}): Promise<{
  outcome: "success" | "failure" | "pending";
  summary: string;
}> {
  const config = stageConfig(input.stage);
  const path = asString(config.path) || undefined;
  const inline = asString(config.inline) || undefined;
  const result = await runFlowScript({
    path,
    inline,
    config,
    title: input.item.title,
    body: input.item.body,
    inputs: input.item.inputs,
    stageKey: input.stage.stage_key || input.stage.id,
    organizationId: input.organizationId,
    processId: input.item.process_id,
    workItemId: input.item.id,
    actorSub: input.actorSub,
  });

  try {
    await assertStillRunning(input.item.id, input.signal);
  } catch (error) {
    // The script may have launched an external agent after the stop swept
    // the item's runs (e.g. Cursor build); stop that one too.
    await cancelAgentRunsForWorkItem({
      workItemId: input.item.id,
      processId: input.item.process_id,
      actorSub: input.actorSub,
    }).catch(() => {});
    throw error;
  }

  const stageKey = input.stage.stage_key || input.stage.id;
  // Pending stages are re-checked every ~30 s; don't repeat an unchanged
  // "still waiting" note and event each time.
  if (result.outcome === "pending") {
    const latest = (await listStageRunEvents(input.item.id)).at(-1);
    if (
      latest?.stage_key === stageKey &&
      latest.outcome === "pending" &&
      latest.summary === result.summary
    ) {
      return { outcome: result.outcome, summary: result.summary };
    }
  }

  await appendSystemNote({
    processId: input.item.process_id,
    workItemId: input.item.id,
    content: result.summary,
    authorName: "Flow script",
  });

  await addStageRunEvent({
    workItemId: input.item.id,
    processId: input.item.process_id,
    stageKey,
    stageType: "script",
    outcome: result.outcome,
    summary: result.summary,
    createdBy: input.actorSub,
    metadata: { path: path ?? null },
  });

  return { outcome: result.outcome, summary: result.summary };
}

export async function runHttpStage(input: {
  item: WorkItem;
  stage: Stage;
  actorSub: string;
  signal?: AbortSignal;
}): Promise<{
  outcome: "success" | "failure";
  summary: string;
}> {
  const config = stageConfig(input.stage);
  const method = normalizeHttpMethod(config.method);
  const url = asString(config.url);
  const headersText = asString(config.headers);
  const body = asString(config.body);
  const vars: Record<string, string> = {
    ...input.item.inputs,
    title: input.item.title,
  };

  const result = await executeHttpRequest({
    config: { method, url, headersText, body },
    vars,
    signal: input.signal,
  });

  await assertStillRunning(input.item.id, input.signal);

  const responseBlock = result.responseBody
    ? [
        "",
        "```",
        result.responseBody,
        "```",
      ].join("\n")
    : "";
  const note = [
    result.summary,
    result.contentType ? `Content-Type: ${result.contentType}` : "",
    responseBlock,
  ]
    .filter(Boolean)
    .join("\n");

  const nextBody = [
    input.item.body.trim(),
    "",
    `---`,
    `### ${input.stage.name}`,
    note,
  ]
    .join("\n")
    .trim();

  await updateWorkItem({
    itemId: input.item.id,
    title: input.item.title,
    body: nextBody,
  });

  await appendSystemNote({
    processId: input.item.process_id,
    workItemId: input.item.id,
    content: note,
    authorName: "HTTP request",
  });

  await addStageRunEvent({
    workItemId: input.item.id,
    processId: input.item.process_id,
    stageKey: input.stage.stage_key || input.stage.id,
    stageType: "http",
    outcome: result.outcome,
    summary: result.summary,
    createdBy: input.actorSub,
    metadata: {
      method,
      url,
      status: result.status,
      contentType: result.contentType,
    },
  });

  return { outcome: result.outcome, summary: result.summary };
}

/**
 * Queue an agent/script stage the moment an item lands on it, so flows run
 * end to end without anyone pressing "run". No-op for human stages and for
 * optional stages (those wait for Run or Skip). Deduped while a job for the
 * same item + stage is queued or running.
 */
export async function queueStageIfAutomated(input: {
  itemId: string;
  stage: Stage;
  actorSub: string;
}): Promise<boolean> {
  if (!runsWhenEntered(input.stage)) return false;
  await enqueueStageExecution({
    itemId: input.itemId,
    stageId: input.stage.id,
    actorSub: input.actorSub,
  });
  return true;
}

/**
 * Queue the item's current agent/script stage for the worker. Returns
 * immediately; progress shows up as stage run events and messages.
 */
export async function queueCurrentStage(input: {
  itemId: string;
  actorSub: string;
}): Promise<AdvanceResult> {
  const item = await getWorkItem(input.itemId);
  if (!item) throw new Error("Item not found");
  const stage = (await listStages(item.process_id)).find(
    (s) => s.id === item.stage_id,
  );
  if (!stage) throw new Error("Current stage not found");
  if (stage.stage_type === "human") {
    throw new Error("Human stages require approve/reject, not execute");
  }
  if (isStoppedStatus(item.status)) throw new FlowStoppedError();
  const stageKey = stage.stage_key || stage.id;
  const job = await enqueueStageExecution({
    itemId: item.id,
    stageId: stage.id,
    actorSub: input.actorSub,
  });
  return {
    item,
    fromStageKey: stageKey,
    toStageKey: stageKey,
    outcome: "pending",
    summary: job
      ? `${stage.name} queued — the worker will pick it up shortly.`
      : `${stage.name} is already running.`,
    completed: false,
    pending: true,
  };
}

export async function advanceWorkItem(input: {
  itemId: string;
  outcome: AdvanceOutcome;
  actorSub: string;
  /** When true, run agent/script executor before transitioning. */
  execute?: boolean;
  /** Aborts in-flight agent work when the flow is stopped. */
  signal?: AbortSignal;
  /** What the reviewer wants changed (human gate "reject"). */
  feedback?: string;
}): Promise<AdvanceResult> {
  const item = await getWorkItem(input.itemId);
  if (!item) throw new Error("Item not found");
  if (isStoppedStatus(item.status)) throw new FlowStoppedError();
  const process = await getProcess(item.process_id);
  if (!process) throw new Error("Process not found");

  const [stages, transitions] = await Promise.all([
    listStages(process.id),
    listStageTransitions(process.id),
  ]);
  const stage = stages.find((s) => s.id === item.stage_id);
  if (!stage) throw new Error("Current stage not found");

  const stageKey = stage.stage_key || stage.id;
  let outcome: string = input.outcome;
  let summary = "";

  if (input.execute) {
    if (stage.stage_type === "agent") {
      const agentResult = await runAgentStage({
        item,
        stage,
        actorSub: input.actorSub,
        signal: input.signal,
      });
      summary = agentResult.summary;
      outcome = "default";
      // Prefer explicit default edge; fall back to done label.
      if (!resolveTransition(transitions, stageKey, "default")) {
        outcome = "done";
      }
    } else if (stage.stage_type === "script") {
      const scriptResult = await runScriptStage({
        item: (await getWorkItem(item.id))!,
        stage,
        actorSub: input.actorSub,
        organizationId: process.organization_id,
        signal: input.signal,
      });
      summary = scriptResult.summary;
      outcome = scriptResult.outcome;
      if (scriptResult.outcome === "pending") {
        return {
          item: (await getWorkItem(item.id))!,
          fromStageKey: stageKey,
          toStageKey: stageKey,
          outcome: "pending",
          summary,
          completed: false,
          pending: true,
        };
      }
    } else if (stage.stage_type === "http") {
      const httpResult = await runHttpStage({
        item: (await getWorkItem(item.id))!,
        stage,
        actorSub: input.actorSub,
        signal: input.signal,
      });
      summary = httpResult.summary;
      outcome = httpResult.outcome;
    } else if (stage.stage_type === "human") {
      throw new Error("Human stages require approve/reject, not execute");
    }
  } else if (stage.stage_type === "human") {
    if (outcome !== "approve" && outcome !== "reject") {
      throw new Error("Human gates require approve or reject");
    }
    const config = stageConfig(stage);
    const meeting = isMeetingStage({ stage_type: "human", config });
    const feedback = normalizeFeedback(input.feedback);
    const gateEdge = resolveTransition(transitions, stageKey, outcome);
    let metadata: Record<string, unknown> | undefined;
    let note: string;
    if (outcome === "approve") {
      summary = meeting
        ? `Go-ahead from ${input.actorSub}: ${asString(config.approves, stage.name)}`
        : `Approved by ${input.actorSub}: ${asString(config.approves, stage.name)}`;
      note = summary;
    } else if (feedback) {
      summary = meeting
        ? `Keep working (${input.actorSub}): ${feedbackExcerpt(feedback)}`
        : `Changes requested by ${input.actorSub}: ${feedbackExcerpt(feedback)}`;
      metadata = { feedback, targetStageKey: gateEdge?.to_stage_key ?? null };
      note = meeting
        ? `**Meeting feedback on ${stage.name}:**\n\n${feedback}`
        : `**Changes requested on ${stage.name}:**\n\n${feedback}`;
    } else {
      summary = meeting
        ? `Keep working (${input.actorSub}): returned for more work`
        : `Changes requested by ${input.actorSub}: returned for more work`;
      metadata = { targetStageKey: gateEdge?.to_stage_key ?? null };
      note = summary;
    }
    await addStageRunEvent({
      workItemId: item.id,
      processId: process.id,
      stageKey,
      stageType: "human",
      outcome,
      summary,
      createdBy: input.actorSub,
      metadata,
    });
    await appendSystemNote({
      processId: process.id,
      workItemId: item.id,
      content: note,
      authorName: meeting ? "AI meeting" : "Human gate",
    });
  } else if (outcome === "skip") {
    if (!resolveTransition(transitions, stageKey, "skip")) {
      throw new Error(`No transition from ${stageKey} for outcome "skip"`);
    }
    summary = `Skipped ${stage.name}.`;
    await addStageRunEvent({
      workItemId: item.id,
      processId: process.id,
      stageKey,
      stageType: stage.stage_type,
      outcome: "skip",
      summary,
      createdBy: input.actorSub,
    });
  }

  const edge = resolveTransition(transitions, stageKey, outcome);
  if (!edge) {
    // Terminal agent/script with no edges — mark done in place.
    if (outcome === "done" || outcome === "approve") {
      const completed = await setWorkItemStatus(item.id, "done");
      return {
        item: completed,
        fromStageKey: stageKey,
        toStageKey: null,
        outcome,
        summary: summary || "Marked complete.",
        completed: true,
      };
    }
    throw new Error(
      `No transition from ${stageKey} for outcome "${outcome}"`,
    );
  }

  if (edge.to_stage_key === "done") {
    const completed = await setWorkItemStatus(item.id, "done");
    return {
      item: completed,
      fromStageKey: stageKey,
      toStageKey: "done",
      outcome,
      summary: summary || "Flow completed.",
      completed: true,
    };
  }

  const nextStage = stages.find((s) => s.stage_key === edge.to_stage_key);
  if (!nextStage) {
    throw new Error(`Missing target stage: ${edge.to_stage_key}`);
  }

  // An automated failure that would re-queue automated work: stop loops.
  if (input.execute && outcome === "failure" && runsWhenEntered(nextStage)) {
    if (nextStage.stage_key === stageKey) {
      // Retrying in place would just fail the same way (and the re-queue is
      // deduped against this running job, so the item would sit idle).
      throw new StageHaltedError(
        `${stage.name} failed: ${summary || "no details"}`,
      );
    }
    const events = await listStageRunEvents(item.id);
    if (reworkLimitReached(events, stageKey)) {
      throw new StageHaltedError(
        `${stage.name} failed ${automaticFailureStreak(events, stageKey)} times in a row, so ${nextStage.name} won't be re-run automatically again (limit ${MAX_AUTO_REWORK_CYCLES}). Latest: ${summary || "no details"}`,
      );
    }
  }

  const moved = await moveWorkItem(item.id, nextStage.id);
  if (moved.status === "done") {
    await setWorkItemStatus(item.id, "open");
  }

  // Every flow stage runs on its own: entering an agent/script stage queues
  // it for the worker (spec → build → validate → merge, review loops, etc).
  if (
    await queueStageIfAutomated({
      itemId: item.id,
      stage: nextStage,
      actorSub: input.actorSub,
    })
  ) {
    return {
      item: (await getWorkItem(item.id))!,
      fromStageKey: stageKey,
      toStageKey: edge.to_stage_key,
      outcome,
      summary: `${summary || `Moved to ${nextStage.name}.`} ${nextStage.name} queued.`,
      completed: false,
    };
  }

  return {
    item: (await getWorkItem(item.id))!,
    fromStageKey: stageKey,
    toStageKey: edge.to_stage_key,
    outcome,
    summary: summary || `Moved to ${nextStage.name}.`,
    completed: false,
  };
}
