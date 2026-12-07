import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { softwareDeliveryFlow } from "@/lib/flows/software-delivery";
import {
  planTemplateSync,
  type TemplateStageRef,
  type TemplateTransitionRef,
} from "@/lib/flows/template-sync";
import { normalizeTransitions } from "@/lib/flows/types";

function legacyDelivery(): {
  stages: TemplateStageRef[];
  transitions: TemplateTransitionRef[];
} {
  const stages = softwareDeliveryFlow.stages
    .filter((stage) => stage.id !== "pull-and-run")
    .map((stage, position) => ({ stage_key: stage.id, position }));
  const transitions: TemplateTransitionRef[] = [];
  for (const stage of softwareDeliveryFlow.stages) {
    if (stage.id === "pull-and-run") continue;
    for (const edge of normalizeTransitions(softwareDeliveryFlow.transitions, stage.id)) {
      const next =
        stage.id === "merge" && edge.when === "success" ? "done" : edge.next;
      transitions.push({
        from_stage_key: stage.id,
        to_stage_key: next,
        when_label: edge.when,
      });
    }
  }
  return { stages, transitions };
}

describe("planTemplateSync", () => {
  it("appends Pull & run and retargets merge success off done", () => {
    const legacy = legacyDelivery();
    const plan = planTemplateSync({ ...legacy, flow: softwareDeliveryFlow });
    assert.deepEqual(
      plan.addStages.map((add) => add.stage.id),
      ["pull-and-run"],
    );
    assert.equal(plan.addStages[0]!.position, legacy.stages.length);
    assert.deepEqual(plan.retarget, [
      {
        from_stage_key: "merge",
        to_stage_key: "pull-and-run",
        when_label: "success",
      },
    ]);
    assert.deepEqual(
      plan.addTransitions.map((edge) => `${edge.when_label}->${edge.to_stage_key}`),
      ["success->done", "skip->done", "failure->pull-and-run"],
    );
  });

  it("does nothing when the process already matches the template", () => {
    const stages = softwareDeliveryFlow.stages.map((stage, position) => ({
      stage_key: stage.id,
      position,
    }));
    const transitions: TemplateTransitionRef[] = [];
    for (const stage of softwareDeliveryFlow.stages) {
      for (const edge of normalizeTransitions(
        softwareDeliveryFlow.transitions,
        stage.id,
      )) {
        transitions.push({
          from_stage_key: stage.id,
          to_stage_key: edge.next,
          when_label: edge.when,
        });
      }
    }
    const plan = planTemplateSync({ stages, transitions, flow: softwareDeliveryFlow });
    assert.deepEqual(plan, { addStages: [], addTransitions: [], retarget: [] });
  });

  it("does not retarget a merge edge that no longer finishes the flow", () => {
    const legacy = legacyDelivery();
    const merge = legacy.transitions.find(
      (edge) => edge.from_stage_key === "merge" && edge.when_label === "success",
    )!;
    merge.to_stage_key = "ship-approve";
    const plan = planTemplateSync({ ...legacy, flow: softwareDeliveryFlow });
    assert.deepEqual(plan.retarget, []);
    assert.equal(plan.addStages.length, 1);
  });
});
