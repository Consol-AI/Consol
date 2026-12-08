import { getAgent } from "@/lib/agents/registry";
import type {
  AgentInvokeInput,
  AgentInvokeResult,
  AgentToolName,
} from "@/lib/agents/types";
import { withRepoCheckout } from "@/lib/coding-agents/repo-checkout";
import type { CodingAgentRepo } from "@/lib/coding-agents/types";
import { knowledgeContextFor } from "@/lib/knowledge";
import {
  getTextModel,
  MOCK_MODEL_HINT,
  type ModelWorkspace,
} from "@/lib/models";
import type { ModelUsage } from "@/lib/models/types";
import { sumUsage } from "@/lib/models/usage";
import { getTeammateBySlug } from "@/lib/teammates/registry";
import { runTeammateTurn } from "@/lib/teammates/runtime";

/**
 * Stage `allowedTools` (read_work_item, update_brief, …) are not wired to the
 * model as callable tools — the CLI runs with tools disabled. Listing them in
 * the prompt made the model try to call them and report missing permissions,
 * so instead state that everything it needs is already inline.
 */
const INLINE_CONTEXT_NOTE =
  "The work item, its brief, the current stage and any relevant knowledge are all included above — you don't need tools to read them. Answer directly from this context; don't mention tool access.";

/**
 * Run `fn` with the repo checked out read-only when there is one. If the
 * clone/checkout fails (no gh login, no network), fall back to no workspace
 * rather than failing the stage.
 */
async function withOptionalWorkspace<T>(
  repo: CodingAgentRepo | null | undefined,
  fn: (workspace?: ModelWorkspace) => Promise<T>,
): Promise<T> {
  if (!repo) return fn();
  let ran = false;
  try {
    return await withRepoCheckout(repo, (dir) => {
      ran = true;
      return fn({
        dir,
        label: `${repo.owner}/${repo.repo} @ ${repo.baseBranch}`,
      });
    });
  } catch (error) {
    if (ran) throw error;
    console.warn(
      `[agents] couldn't check out ${repo.owner}/${repo.repo}; running without codebase access:`,
      error,
    );
    return fn();
  }
}

function formatInputsForPrompt(inputs?: Record<string, string>): string {
  if (!inputs) return "";
  const lines = Object.entries(inputs)
    .filter(([, value]) => value.trim())
    .map(([key, value]) => `- ${key}: ${value.trim()}`);
  return lines.length ? `Inputs:\n${lines.join("\n")}` : "";
}

/** Dedicated prompt section for changes requested at a human gate. */
export function reviewerFeedbackSection(feedback?: string): string {
  const text = feedback?.trim();
  if (!text) return "";
  return `Reviewer feedback on the previous draft — revise to address every point:\n${text}`;
}

function mockAgentReply(input: AgentInvokeInput, tools: AgentToolName[]): string {
  const toolsLine = tools.length
    ? `Tools considered: ${tools.join(", ")}.`
    : "No tools configured.";
  const inputsLine = formatInputsForPrompt(input.workItemInputs);
  const feedback = reviewerFeedbackSection(input.reviewerFeedback);
  return [
    `## ${input.stageName} — agent draft`,
    "",
    `Work item: **${input.workItemTitle}**`,
    inputsLine ||
      (input.workItemBody.trim()
        ? `Context: ${input.workItemBody.trim().slice(0, 280)}`
        : "Context: (empty brief)"),
    "",
    ...(feedback ? [feedback, ""] : []),
    "Proposed next steps:",
    "1. Restate the outcome for this stage in one sentence.",
    "2. List acceptance criteria teammates can check.",
    "3. Call out risks or evidence still needed.",
    "",
    toolsLine,
    "",
    MOCK_MODEL_HINT,
  ].join("\n");
}

export async function invokeAgent(
  input: AgentInvokeInput,
): Promise<AgentInvokeResult> {
  const knowledge = await knowledgeContextFor(input.organizationId, [
    input.workItemTitle,
    ...Object.values(input.workItemInputs ?? {}),
    input.userHint,
    input.reviewerFeedback,
    input.workItemBody,
  ]);
  const feedbackSection = reviewerFeedbackSection(input.reviewerFeedback);
  const knowledgeIds = knowledge.documents.map((doc) => doc.id);

  const teammate = await getTeammateBySlug(input.agentKey);
  if (teammate) {
    const rolePrompt = input.rolePrompt?.trim();
    const message = [
      rolePrompt ? `Stage role prompt:\n${rolePrompt}` : "",
      `Stage: ${input.stageName}`,
      `Title: ${input.workItemTitle}`,
      formatInputsForPrompt(input.workItemInputs),
      `Brief:\n${input.workItemBody || "(none)"}`,
      input.userHint ? `Hint: ${input.userHint}` : "",
      knowledge.text,
      INLINE_CONTEXT_NOTE,
      feedbackSection,
      "Produce a concrete stage deliverable teammates can review.",
    ]
      .filter(Boolean)
      .join("\n\n");

    const turn = await runTeammateTurn({
      teammate,
      message,
      signal: input.signal,
    });
    input.signal?.throwIfAborted();
    const toolsUsed = (
      input.allowedTools?.length ? input.allowedTools : teammate.tools
    ).slice(0, 3) as AgentToolName[];

    return {
      agentKey: teammate.slug,
      agentName: teammate.name,
      content: turn.reply,
      toolsUsed,
      mock: turn.source === "mock",
      knowledgeIds,
    };
  }

  const agent = getAgent(input.agentKey);
  if (!agent) {
    throw new Error(`Unknown agent: ${input.agentKey}`);
  }

  const rolePrompt = input.rolePrompt?.trim() || agent.rolePrompt;
  const allowedTools = input.allowedTools?.length
    ? input.allowedTools
    : agent.allowedTools;
  const toolsUsed = allowedTools.slice(0, 3);

  const userPrompt = [
    `Stage: ${input.stageName}`,
    `Title: ${input.workItemTitle}`,
    formatInputsForPrompt(input.workItemInputs),
    `Brief:\n${input.workItemBody || "(none)"}`,
    input.userHint ? `Hint: ${input.userHint}` : "",
    knowledge.text,
    INLINE_CONTEXT_NOTE,
    feedbackSection,
    "Produce a concrete stage deliverable teammates can review.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const model = getTextModel(input.model);
  if (!model) {
    return {
      agentKey: agent.key,
      agentName: agent.name,
      content: mockAgentReply(input, toolsUsed),
      toolsUsed,
      mock: true,
      knowledgeIds,
    };
  }

  const usages: ModelUsage[] = [];
  const content = await withOptionalWorkspace(input.repo, (workspace) =>
    model.generate({
      system: rolePrompt,
      prompt: userPrompt,
      effort: "high",
      abortSignal: input.signal,
      workspace,
      onUsage: (usage) => usages.push(usage),
    }),
  );
  const usage = sumUsage(usages);

  return {
    agentKey: agent.key,
    agentName: agent.name,
    content,
    toolsUsed,
    mock: false,
    knowledgeIds,
    ...(usage ? { usage } : {}),
  };
}
