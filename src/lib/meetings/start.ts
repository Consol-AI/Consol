import {
  addMessage,
  createWorkItem,
  ensureOrgProcess,
  listStages,
  type WorkItem,
} from "@/lib/factory";
import { getFlow } from "@/lib/flows";
import { formatFlowInputsBlock } from "@/lib/flows/types";
import { createMeeting } from "@/lib/meetings/store";
import type { Meeting } from "@/lib/meetings/types";

function parseTopicLines(raw: string | undefined): Array<{ title: string; detail?: string }> {
  const lines = (raw ?? "")
    .split("\n")
    .map((line) => line.replace(/^[-*•]\s+/, "").trim())
    .filter(Boolean);
  return lines.map((line) => {
    const sep = line.indexOf(" — ");
    if (sep > 0) {
      return {
        title: line.slice(0, sep).trim(),
        detail: line.slice(sep + 3).trim() || undefined,
      };
    }
    const colon = line.indexOf(": ");
    if (colon > 0 && colon < 80) {
      return {
        title: line.slice(0, colon).trim(),
        detail: line.slice(colon + 2).trim() || undefined,
      };
    }
    return { title: line };
  });
}

/**
 * Human starts an AI meeting immediately: open the ai-meeting flow on the
 * discuss stage with an active meeting (skip AI propose / schedule).
 */
export async function startAiMeetingNow(input: {
  organizationId: string;
  actorSub: string;
  title: string;
  goal: string;
  context?: string;
  /** One topic per line; optional "Title: detail" or "Title — detail". */
  topicsText?: string;
  durationMinutes?: number;
}): Promise<{ item: WorkItem; meeting: Meeting }> {
  const flow = getFlow("ai-meeting");
  if (!flow) throw new Error("AI meeting flow is not registered");

  const title = input.title.trim();
  const goal = input.goal.trim();
  if (!title) throw new Error("Title is required");
  if (!goal) throw new Error("Goal is required");

  const inputs: Record<string, string> = { title, goal };
  const context = input.context?.trim();
  if (context) inputs.context = context;

  const process = await ensureOrgProcess({
    organizationId: input.organizationId,
    templateKey: flow.key,
    createdBy: input.actorSub,
    flow,
  });
  const stages = await listStages(process.id);
  const meet =
    stages.find((stage) => stage.stage_key === "meet") ??
    stages.find((stage) => {
      const config =
        typeof stage.config === "string"
          ? stage.config
          : JSON.stringify(stage.config ?? {});
      return stage.stage_type === "human" && config.includes('"meeting"');
    });
  if (!meet) throw new Error("AI meeting flow has no discuss stage");

  const item = await createWorkItem({
    processId: process.id,
    stageId: meet.id,
    title,
    body: formatFlowInputsBlock(inputs, flow.inputs),
    inputs,
    createdBy: input.actorSub,
    origin: { source: "start-meeting-now" },
  });

  const parsedTopics = parseTopicLines(input.topicsText);
  const topics =
    parsedTopics.length > 0
      ? parsedTopics
      : [
          {
            title: "Walk the goal",
            detail: goal,
          },
          {
            title: "Decide go-ahead vs keep working",
            detail: "Confirm whether the AI should continue or stop this loop.",
          },
        ];

  const meeting = await createMeeting({
    organizationId: input.organizationId,
    workItemId: item.id,
    processId: process.id,
    createdBy: input.actorSub,
    status: "active",
    draft: {
      title,
      reason: "You started this meeting to discuss the topics now.",
      durationMinutes: input.durationMinutes ?? 25,
      topics,
    },
  });

  await addMessage({
    organizationId: input.organizationId,
    processId: process.id,
    workItemId: item.id,
    role: "system",
    content: "Meeting started now — discuss the topics, then go ahead or keep working.",
    authorName: "Meeting",
  });

  return { item, meeting };
}
