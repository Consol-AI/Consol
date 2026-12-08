import { getAgent } from "@/lib/agents/registry";
import { listFlows } from "@/lib/flows";
import {
  normalizeTransitions,
  type FlowDefinition,
  type FlowStage,
  type HumanStage,
} from "@/lib/flows/types";

/**
 * Text Forge sees for the built-in flow catalog. Every line is projected from
 * the registered `FlowDefinition`s (`listFlows()`), so edits to those files
 * show up here without a second copy of the stages.
 */

const FORWARD_OUTCOMES = new Set(["default", "approve", "success", "done"]);

function oneLine(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function isLoopBack(flow: FlowDefinition, fromId: string, toId: string): boolean {
  if (toId === "done") return false;
  if (toId === fromId) return true;
  const from = flow.stages.findIndex((stage) => stage.id === fromId);
  const to = flow.stages.findIndex((stage) => stage.id === toId);
  if (from < 0 || to < 0) return false;
  return to < from;
}

function stageOwner(stage: FlowStage): string {
  switch (stage.type) {
    case "agent": {
      const key = stage.agentKey ?? "forge";
      const agent = getAgent(key);
      const who = agent ? `${agent.name} (${key})` : key;
      const tools = stage.allowedTools.length
        ? `; tools ${stage.allowedTools.join(", ")}`
        : "";
      return `agent ${who}${tools}`;
    }
    case "human": {
      const when =
        stage.kind === "meeting"
          ? `go ahead when "${oneLine(stage.approves)}"`
          : `approves "${oneLine(stage.approves)}"`;
      const agenda =
        stage.kind === "meeting" && stage.agenda
          ? `; agenda "${oneLine(stage.agenda)}"`
          : "";
      return `owner ${oneLine(stage.responsible)}; ${when}${agenda}`;
    }
    case "script": {
      const script = stage.path ? `script ${stage.path}` : "inline script";
      const agent = stage.agent ? `; coding agent ${stage.agent}` : "";
      return `${script}${agent}`;
    }
    case "http":
      return `http ${stage.method} ${stage.url}`;
  }
}

/** Stages, gates, owners, and loop-back paths for one registered flow. */
export function formatFlowDefinitionForPrompt(flow: FlowDefinition): string {
  const steps = flow.stages.map((stage, index) => {
    const kind =
      stage.type === "human"
        ? stage.kind === "meeting"
          ? "AI meeting"
          : "human gate"
        : stage.type;
    const description = oneLine(stage.description);
    const detail = description ? ` — ${description}` : "";
    return `${index + 1}. ${stage.id} · ${kind} · ${stage.name} — ${stageOwner(stage)}${detail}`;
  });

  const paths: string[] = [];
  for (const stage of flow.stages) {
    for (const edge of normalizeTransitions(flow.transitions, stage.id)) {
      const loop = isLoopBack(flow, stage.id, edge.next) ? " [loop back]" : "";
      paths.push(`- ${stage.id} → ${edge.next} (${edge.when})${loop}`);
    }
  }

  const signals = analyzeFlowDefinition(flow).map((note) => `- ${note}`);

  return [
    `### ${flow.key} — ${flow.name}`,
    oneLine(flow.description),
    `Domain: ${flow.domain}. Entry: ${flow.entry}.`,
    "",
    "Steps:",
    ...(steps.length ? steps : ["- (none)"]),
    "",
    "Paths:",
    ...(paths.length ? paths : ["- (none)"]),
    "",
    "Review signals:",
    ...signals,
  ].join("\n");
}

/** Every registered flow, in catalog order. Defaults to `listFlows()`. */
export function formatRegisteredFlowsForPrompt(
  flows: readonly FlowDefinition[] = listFlows(),
): string {
  if (flows.length === 0) return "Registered flows:\n(none)";
  return ["Registered flows:", ...flows.map(formatFlowDefinitionForPrompt)].join(
    "\n\n",
  );
}

/**
 * Bottlenecks readable from the definition itself: human gates, missing
 * failure paths, retry/reject loops, and a happy path that never fans out.
 */
export function analyzeFlowDefinition(flow: FlowDefinition): string[] {
  const notes: string[] = [];
  const humans = flow.stages.filter((stage): stage is HumanStage => stage.type === "human");

  if (humans.length >= 2) {
    const names = humans
      .map((stage) => `${stage.name} (${oneLine(stage.responsible)})`)
      .join("; ");
    notes.push(
      `${humans.length} human gates / AI meetings: ${names}. Each one waits on a person before work continues.`,
    );
    notes.push(
      `Approval is checked more than once (${humans.map((stage) => stage.name).join(" → ")}). Confirm the later gate is not repeating the earlier one.`,
    );
  } else if (humans.length === 1) {
    const gate = humans[0]!;
    if (gate.kind === "meeting") {
      notes.push(
        `One AI meeting: ${gate.name}, with ${oneLine(gate.responsible)}, go ahead when "${oneLine(gate.approves)}". Reject loops keep the AI working until go-ahead.`,
      );
    } else {
      notes.push(
        `One human gate: ${gate.name}, owned by ${oneLine(gate.responsible)}, approves "${oneLine(gate.approves)}".`,
      );
    }
  } else {
    notes.push("No human gate on this flow.");
  }

  let hasLoop = false;
  for (const stage of flow.stages) {
    const edges = normalizeTransitions(flow.transitions, stage.id);
    if (edges.length === 0) {
      notes.push(`${stage.name} (${stage.id}) has no outgoing path.`);
    }
    if (stage.type === "human" && !edges.some((edge) => edge.when === "reject")) {
      notes.push(`${stage.name} (${stage.id}) has no reject path.`);
    }
    if (
      (stage.type === "script" || stage.type === "http") &&
      !edges.some((edge) => edge.when === "failure")
    ) {
      notes.push(`${stage.name} (${stage.id}) has no failure path.`);
    }
    for (const edge of edges) {
      if (!isLoopBack(flow, stage.id, edge.next)) continue;
      hasLoop = true;
      if (edge.next === stage.id) {
        notes.push(`${stage.name} (${stage.id}) retries itself on ${edge.when}.`);
      } else {
        const target = flow.stages.find((item) => item.id === edge.next);
        notes.push(
          `${stage.name} (${stage.id}) loops back to ${target?.name ?? edge.next} (${edge.next}) on ${edge.when}.`,
        );
      }
    }
  }

  if (!hasLoop) {
    notes.push(
      "No reject or retry loop. A failed or rejected step has no path back to an earlier owner.",
    );
  }

  const fanOut = flow.stages.some((stage) => {
    const forward = normalizeTransitions(flow.transitions, stage.id).filter(
      (edge) => FORWARD_OUTCOMES.has(edge.when) && edge.next !== "done",
    );
    return forward.length > 1;
  });
  if (!fanOut) {
    notes.push(
      "Happy path is strictly sequential, so steps that do not depend on each other cannot run in parallel.",
    );
  }

  return notes;
}

const FLOW_WORD = /\b(flows?|lifecycles?|pipelines?)\b/i;
const STEP_WORD = /\b(steps?|gates?|stages?)\b/i;
const REVIEW_WORD =
  /\b(review|efficient|efficiency|bottleneck|look at|inspect|list|show me|walk through)\b/i;

/** True when the user is asking about flow definitions rather than open work. */
export function messageAsksToReviewFlows(message: string): boolean {
  if (/\bdevelopment flow\b/i.test(message)) return true;
  if (!FLOW_WORD.test(message)) return false;
  return REVIEW_WORD.test(message) || STEP_WORD.test(message);
}

/**
 * Flows named in the message. "Development flow" means software-delivery.
 * Otherwise every registered flow, so a general review still lists them all.
 */
export function selectFlowsForReview(
  message: string,
  flows: readonly FlowDefinition[],
): FlowDefinition[] {
  const text = message.toLowerCase();
  const named = flows.filter(
    (flow) => text.includes(flow.key) || text.includes(flow.name.toLowerCase()),
  );
  if (named.length > 0) return named;
  if (/\bdevelopment\b/.test(text)) {
    const delivery = flows.filter((flow) => flow.key === "software-delivery");
    if (delivery.length > 0) return delivery;
  }
  return [...flows];
}
