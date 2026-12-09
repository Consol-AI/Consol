"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { validateFlowInputs } from "@/lib/flows";
import {
  advanceWorkItem,
  queueCurrentStage,
  queueStageIfAutomated,
  type AdvanceOutcome,
} from "@/lib/flows/runtime";
import { normalizeFeedback } from "@/lib/flows/feedback";
import { startFlowWorkItem } from "@/lib/flows/start";
import {
  deriveStrategy,
  getStrategy,
  sameInputs,
  saveStrategy,
  setStrategyStatus,
  strategyView,
  type DerivedStrategy,
  type FlowStrategy,
  type StrategyView,
} from "@/lib/flows/strategy";
import {
  assertOrgAccess,
  assertProcessAccess,
  ensureWorkspace,
  getProcess,
  getWorkItem,
  isFlowBackedProcess,
  listStageTransitions,
  listStages,
  moveWorkItem,
  updateWorkItem,
} from "@/lib/factory";
import { workItemHref } from "@/lib/work-links";
import {
  deleteOrganizationConnection,
  getOrganizationAccessToken,
} from "@/lib/integrations/connections";
import {
  getGithubOAuthAppConfig,
  githubOAuthConfigured,
  revokeGithubToken,
} from "@/lib/integrations/github/oauth";

function revalidateWorkPaths(input: { itemId?: string }) {
  revalidatePath("/app/work");
  if (input.itemId) revalidatePath(`/app/work/${input.itemId}`);
}

export type StartWorkFlowState = {
  error?: string;
};

export async function startWorkFlowAction(
  _prev: StartWorkFlowState,
  formData: FormData,
): Promise<StartWorkFlowState> {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    return { error: "Forbidden" };
  }

  const flowKey = String(formData.get("flowKey") ?? "").trim();
  const { resolveFlowForOrg } = await import("@/lib/flows/custom");
  const flow = await resolveFlowForOrg(flowKey, org.id);
  if (!flow) return { error: "Unknown flow" };

  const rawInputs: Record<string, string> = {};
  for (const field of flow.inputs) {
    rawInputs[field.key] = String(formData.get(`input:${field.key}`) ?? "");
  }
  const validated = validateFlowInputs(flow.inputs, rawInputs);
  if (!validated.ok) return { error: validated.error };

  // Strategy choice from the wizard: "strategy" runs the derived steps,
  // "standard" (or none) runs the base flow as before.
  const strategyId = String(formData.get("strategyId") ?? "").trim();
  const choice = String(formData.get("strategyChoice") ?? "").trim();
  let strategy: FlowStrategy | null = null;
  if (strategyId) {
    const found = await getStrategy(org.id, strategyId);
    if (
      !found ||
      found.baseFlowKey !== flow.key ||
      !sameInputs(found.inputs, validated.inputs)
    ) {
      return { error: "This strategy doesn't match the flow details. Derive it again." };
    }
    if (found.status === "fallback") {
      strategy = found;
    } else if (choice === "strategy") {
      if (found.status !== "proposed" && found.status !== "approved") {
        return { error: "This strategy was already used. Derive a new one." };
      }
      if (found.reviewRequired && formData.get("strategyApproved") !== "1") {
        return { error: "Review and approve the strategy before starting." };
      }
      await setStrategyStatus({ strategyId: found.id, status: "approved", actorSub: viewer.sub });
      strategy = { ...found, status: "approved" };
    } else if (found.status === "proposed") {
      await setStrategyStatus({ strategyId: found.id, status: "discarded", actorSub: viewer.sub });
    }
  }

  let item;
  try {
    ({ item } = await startFlowWorkItem({
      organizationId: org.id,
      actorSub: viewer.sub,
      flow,
      inputs: validated.inputs,
      strategy,
    }));
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Could not start flow",
    };
  }

  revalidateWorkPaths({ itemId: item.id });
  redirect(workItemHref(item));
}

export type DeriveFlowStrategyResult =
  | { ok: true; strategy: StrategyView }
  | { ok: false; error: string };

/**
 * Wizard step between details and confirm: tailor the flow's steps to this
 * brief and save the proposal (or a fallback explaining why the standard
 * steps will be used). Never blocks the start.
 */
export async function deriveFlowStrategyAction(input: {
  flowKey: string;
  inputs: Record<string, string>;
  notes?: string;
}): Promise<DeriveFlowStrategyResult> {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    return { ok: false, error: "Forbidden" };
  }
  const { resolveFlowForOrg } = await import("@/lib/flows/custom");
  const flow = await resolveFlowForOrg(String(input.flowKey ?? ""), org.id);
  if (!flow) return { ok: false, error: "Unknown flow" };
  const raw: Record<string, string> = {};
  for (const field of flow.inputs) raw[field.key] = String(input.inputs?.[field.key] ?? "");
  const validated = validateFlowInputs(flow.inputs, raw);
  if (!validated.ok) return { ok: false, error: validated.error };

  const { getTextModel } = await import("@/lib/models");
  const model = getTextModel();
  let derived: DerivedStrategy;
  try {
    derived = await deriveStrategy({
      baseFlow: flow,
      inputs: validated.inputs,
      model,
      notes: String(input.notes ?? "").slice(0, 2000),
    });
  } catch (error) {
    const { graphFromFlowDefinition, nodeRegistry } = await import("@/lib/flows/graph");
    derived = {
      ok: false,
      baseGraph: graphFromFlowDefinition(flow, nodeRegistry),
      reason: `Strategy couldn't be derived (${error instanceof Error ? error.message : "unknown error"}), so the standard steps were used.`,
    };
  }
  const saved = await saveStrategy({
    organizationId: org.id,
    actorSub: viewer.sub,
    baseFlow: flow,
    inputs: validated.inputs,
    derived,
    model: model?.ref ?? null,
  });
  return { ok: true, strategy: strategyView(saved) };
}

export async function moveWorkItemAction(formData: FormData) {
  const viewer = await requireViewer();
  const itemId = String(formData.get("itemId") ?? "");
  const stageId = String(formData.get("stageId") ?? "");
  const item = await getWorkItem(itemId);
  if (!item) throw new Error("Item not found");
  const process = await assertProcessAccess(item.process_id, viewer.sub);
  if (!process) throw new Error("Forbidden");

  if (isFlowBackedProcess(process)) {
    const [stages, transitions] = await Promise.all([
      listStages(process.id),
      listStageTransitions(process.id),
    ]);
    const current = stages.find((s) => s.id === item.stage_id);
    const target = stages.find((s) => s.id === stageId);
    if (!current || !target) throw new Error("Invalid stage");
    const allowed = transitions.some(
      (t) =>
        t.from_stage_key === (current.stage_key || current.id) &&
        t.to_stage_key === (target.stage_key || target.id),
    );
    if (!allowed) {
      throw new Error("Illegal transition for this flow");
    }
  }

  await moveWorkItem(itemId, stageId);
  const target = (await listStages(process.id)).find((s) => s.id === stageId);
  if (target) {
    await queueStageIfAutomated({ itemId, stage: target, actorSub: viewer.sub });
  }
  revalidateWorkPaths({ itemId });
}

export async function advanceWorkItemAction(formData: FormData) {
  const viewer = await requireViewer();
  const itemId = String(formData.get("itemId") ?? "");
  const outcome = String(formData.get("outcome") ?? "default") as AdvanceOutcome;
  const execute = String(formData.get("execute") ?? "") === "1";
  const feedback = normalizeFeedback(formData.get("feedback"));
  const item = await getWorkItem(itemId);
  if (!item) throw new Error("Item not found");
  const process = await assertProcessAccess(item.process_id, viewer.sub);
  if (!process) throw new Error("Forbidden");

  if (!execute && outcome === "reject" && !feedback) {
    const current = (await listStages(process.id)).find(
      (s) => s.id === item.stage_id,
    );
    if (current?.stage_type === "human") {
      throw new Error("Describe what should change before sending this back.");
    }
  }

  const result = execute
    ? await queueCurrentStage({ itemId, actorSub: viewer.sub })
    : await advanceWorkItem({
        itemId,
        outcome,
        actorSub: viewer.sub,
        execute: false,
        feedback: feedback || undefined,
      });
  revalidateWorkPaths({ itemId });
  return result;
}

export async function updateWorkItemAction(formData: FormData) {
  const viewer = await requireViewer();
  const itemId = String(formData.get("itemId") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const item = await getWorkItem(itemId);
  if (!item) throw new Error("Item not found");
  const process = await assertProcessAccess(item.process_id, viewer.sub);
  if (!process) throw new Error("Forbidden");

  await updateWorkItem({ itemId, title, body });
  revalidateWorkPaths({ itemId });
}

async function assertMeetingAccess(meetingId: string, actorSub: string) {
  const { getMeeting } = await import("@/lib/meetings");
  const meeting = await getMeeting(meetingId);
  if (!meeting) throw new Error("Meeting not found");
  const process = await assertProcessAccess(meeting.process_id, actorSub);
  if (!process) throw new Error("Forbidden");
  return meeting;
}

/** Confirm one of the AI-suggested meeting slots. */
export async function confirmMeetingSlotAction(input: {
  meetingId: string;
  slotStart: string;
}) {
  const viewer = await requireViewer();
  await assertMeetingAccess(input.meetingId, viewer.sub);
  const { confirmMeetingSlot } = await import("@/lib/meetings");
  const meeting = await confirmMeetingSlot({
    meetingId: input.meetingId,
    slotStart: input.slotStart,
    actorSub: viewer.sub,
  });
  revalidateWorkPaths({ itemId: meeting.work_item_id });
  return meeting;
}

/** Start the AI meeting immediately (skip waiting for the scheduled slot). */
export async function startMeetingNowAction(input: { meetingId: string }) {
  const viewer = await requireViewer();
  await assertMeetingAccess(input.meetingId, viewer.sub);
  const { startMeetingNow } = await import("@/lib/meetings");
  const meeting = await startMeetingNow({
    meetingId: input.meetingId,
    actorSub: viewer.sub,
  });
  revalidateWorkPaths({ itemId: meeting.work_item_id });
  return meeting;
}

/** Persist topic covered/notes while discussing. */
export async function updateMeetingTopicsAction(input: {
  meetingId: string;
  topics: import("@/lib/meetings").MeetingTopic[];
}) {
  const viewer = await requireViewer();
  await assertMeetingAccess(input.meetingId, viewer.sub);
  const { updateMeetingTopics } = await import("@/lib/meetings");
  const meeting = await updateMeetingTopics({
    meetingId: input.meetingId,
    topics: input.topics,
  });
  revalidateWorkPaths({ itemId: meeting.work_item_id });
  return meeting;
}

/** Mark the meeting completed before the work-item gate advances. */
export async function finishMeetingAction(input: {
  meetingId: string;
  outcome: "approve" | "reject";
  feedback?: string;
}) {
  const viewer = await requireViewer();
  await assertMeetingAccess(input.meetingId, viewer.sub);
  const { completeMeeting } = await import("@/lib/meetings");
  const meeting = await completeMeeting({
    meetingId: input.meetingId,
    outcome: input.outcome,
    feedback: input.feedback,
  });
  revalidateWorkPaths({ itemId: meeting.work_item_id });
  return meeting;
}

export type StartAiMeetingState = {
  error?: string;
};

/** Start an AI meeting immediately (skip AI propose / schedule). */
export async function startAiMeetingNowAction(
  _prev: StartAiMeetingState,
  formData: FormData,
): Promise<StartAiMeetingState> {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    return { error: "Forbidden" };
  }

  const title = String(formData.get("title") ?? "").trim();
  const goal = String(formData.get("goal") ?? "").trim();
  const context = String(formData.get("context") ?? "").trim();
  const topicsText = String(formData.get("topics") ?? "").trim();
  if (!title) return { error: "Title is required" };
  if (!goal) return { error: "Goal is required" };

  let item;
  try {
    const { startAiMeetingNow } = await import("@/lib/meetings");
    ({ item } = await startAiMeetingNow({
      organizationId: org.id,
      actorSub: viewer.sub,
      title,
      goal,
      context: context || undefined,
      topicsText: topicsText || undefined,
    }));
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Could not start meeting",
    };
  }

  revalidateWorkPaths({ itemId: item.id });
  revalidatePath("/app");
  redirect(workItemHref(item));
}

export type FlowControlResult = {
  ok: boolean;
  summary: string;
  warnings?: string[];
};

/** Stop a flow: cancel queued/running jobs and external agents. Idempotent. */
export async function stopWorkItemAction(
  formData: FormData,
): Promise<FlowControlResult> {
  const viewer = await requireViewer();
  const itemId = String(formData.get("itemId") ?? "");
  const item = await getWorkItem(itemId);
  if (!item) return { ok: false, summary: "This flow no longer exists." };
  const process = await assertProcessAccess(item.process_id, viewer.sub);
  if (!process) throw new Error("Forbidden");

  const { stopWorkItem } = await import("@/lib/flows/stop");
  const result = await stopWorkItem({ itemId, actorSub: viewer.sub });
  revalidateWorkPaths({ itemId });
  if (item.status === "done") {
    return { ok: true, summary: "This flow already finished." };
  }
  return {
    ok: true,
    summary: result.stopped
      ? "Flow stopped. Running work was cancelled."
      : "Flow is already stopped.",
    warnings: result.warnings,
  };
}

/** Stop (if running) and soft-delete a flow. Idempotent. */
export async function deleteWorkItemAction(
  formData: FormData,
): Promise<FlowControlResult> {
  const viewer = await requireViewer();
  const itemId = String(formData.get("itemId") ?? "");
  const item = await getWorkItem(itemId);
  if (!item) return { ok: true, summary: "Flow deleted." };
  const process = await assertProcessAccess(item.process_id, viewer.sub);
  if (!process) throw new Error("Forbidden");

  const { deleteWorkItem } = await import("@/lib/flows/stop");
  const result = await deleteWorkItem({ itemId, actorSub: viewer.sub });
  revalidateWorkPaths({ itemId });
  return {
    ok: true,
    summary: "Flow deleted.",
    warnings: result.stop.warnings,
  };
}

export async function disconnectGithubOauthAction() {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    throw new Error("Forbidden");
  }

  const token = await getOrganizationAccessToken(org.id, "github");
  const deleted = await deleteOrganizationConnection(org.id, "github");
  if (deleted && token && githubOAuthConfigured()) {
    try {
      const { clientId, clientSecret } = getGithubOAuthAppConfig();
      await revokeGithubToken({ clientId, clientSecret, accessToken: token });
    } catch {
      // Local row already removed; revoke is best-effort.
    }
  }

  revalidatePath("/app/connectors");
  revalidatePath("/app/connectors/github");
}

export async function saveCursorApiKeyAction(formData: FormData) {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    throw new Error("Forbidden");
  }
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  if (!apiKey) throw new Error("Cursor API key is required");

  const { saveCursorApiKey } = await import(
    "@/lib/integrations/cursor/credentials"
  );
  await saveCursorApiKey({
    organizationId: org.id,
    apiKey,
    createdBy: viewer.sub,
  });
  revalidatePath("/app/connectors");
  revalidatePath("/app/models");
}

export async function clearCursorApiKeyAction() {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    throw new Error("Forbidden");
  }
  const { clearCursorApiKey } = await import(
    "@/lib/integrations/cursor/credentials"
  );
  await clearCursorApiKey(org.id);
  revalidatePath("/app/connectors");
  revalidatePath("/app/models");
}

export async function saveModelPreferenceAction(formData: FormData) {
  await requireViewer();
  const modelRef = String(formData.get("modelRef") ?? "").trim();
  if (!modelRef) throw new Error("Model ref is required");

  const { isModelRefConfigured, writeModelPreference } = await import(
    "@/lib/models"
  );
  if (!isModelRefConfigured(modelRef)) {
    throw new Error(
      `Model ${modelRef} is not configured. Check the provider API key.`,
    );
  }
  await writeModelPreference(modelRef);
  revalidatePath("/app");
  revalidatePath("/app/models");
}

export async function clearModelPreferenceAction() {
  await requireViewer();
  const { clearModelPreference } = await import("@/lib/models");
  await clearModelPreference();
  revalidatePath("/app");
  revalidatePath("/app/models");
}

/**
 * Re-probe local CLIs (claude, agent, gh). Sign-in happens in a terminal,
 * outside the app, and probe results are otherwise cached per process.
 */
export async function refreshLocalCliStatusAction() {
  await requireViewer();
  const { invalidateLocalCliProbes } = await import(
    "@/lib/integrations/local-clis"
  );
  invalidateLocalCliProbes();
  revalidatePath("/app/models");
  revalidatePath("/app/connectors/github");
}

export async function startSoftwareDeliveryAction(input: {
  title: string;
  body?: string;
  repo?: string;
  runSpec?: boolean;
}) {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    throw new Error("Forbidden");
  }

  const { startSoftwareDelivery } = await import("@/lib/delivery/start");
  const result = await startSoftwareDelivery({
    organizationId: org.id,
    actorSub: viewer.sub,
    title: input.title,
    body: input.body,
    repo: input.repo,
    runSpec: input.runSpec,
  });

  revalidatePath("/app");
  revalidateWorkPaths({ itemId: result.item.id });

  return {
    processId: result.process.id,
    itemId: result.item.id,
    href: result.href,
    title: result.item.title,
    stageSummary: result.specSummary ?? "Work item created.",
  };
}
