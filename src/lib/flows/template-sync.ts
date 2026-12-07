import {
  normalizeTransitions,
  type FlowDefinition,
  type FlowStage,
} from "@/lib/flows/types";

export type TemplateStageRef = {
  stage_key: string;
  position: number;
};

export type TemplateTransitionRef = {
  from_stage_key: string;
  to_stage_key: string;
  when_label: string;
};

export type TemplateSyncPlan = {
  addStages: { stage: FlowStage; position: number }[];
  addTransitions: TemplateTransitionRef[];
  /** Existing edges that still point at done, now that a new stage sits there. */
  retarget: TemplateTransitionRef[];
};

/**
 * Bring an existing template process up to the current flow definition
 * without rewriting stages people are already on.
 *
 * Only missing stages are inserted (appended). Their outgoing edges are
 * added. An existing edge that still finishes the flow (`done`) is retargeted
 * when the template now sends that outcome into one of those new stages.
 * Other edges are left alone.
 */
export function planTemplateSync(input: {
  stages: TemplateStageRef[];
  transitions: TemplateTransitionRef[];
  flow: FlowDefinition;
}): TemplateSyncPlan {
  const existingKeys = new Set(input.stages.map((stage) => stage.stage_key));
  const missing = input.flow.stages.filter((stage) => !existingKeys.has(stage.id));
  const missingIds = new Set(missing.map((stage) => stage.id));
  let position =
    input.stages.reduce((max, stage) => Math.max(max, stage.position), -1) + 1;
  const addStages = missing.map((stage) => ({ stage, position: position++ }));

  const existingByKey = new Map(
    input.transitions.map((edge) => [
      `${edge.from_stage_key}\0${edge.when_label}`,
      edge,
    ]),
  );

  const addTransitions: TemplateTransitionRef[] = [];
  const retarget: TemplateTransitionRef[] = [];
  for (const stage of input.flow.stages) {
    for (const edge of normalizeTransitions(input.flow.transitions, stage.id)) {
      const current = existingByKey.get(`${stage.id}\0${edge.when}`);
      if (!current) {
        if (missingIds.has(stage.id)) {
          addTransitions.push({
            from_stage_key: stage.id,
            to_stage_key: edge.next,
            when_label: edge.when,
          });
        }
        continue;
      }
      if (
        current.to_stage_key === "done" &&
        edge.next !== "done" &&
        missingIds.has(edge.next)
      ) {
        retarget.push({
          from_stage_key: stage.id,
          to_stage_key: edge.next,
          when_label: edge.when,
        });
      }
    }
  }

  return { addStages, addTransitions, retarget };
}
