/**
 * Starting a flow with a derived strategy: the item runs on its own
 * `strategy:<id>` process and advances through the strategy's steps; a
 * fallback starts on the base flow with a note. In-memory PGlite; skipped
 * when DATABASE_URL is set.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { FlowGraph } from "@/lib/flows/graph";
import type { FlowDefinition } from "@/lib/flows/types";

const skip = Boolean(process.env.DATABASE_URL?.trim());
const ORG = "org_strat";
const ME = "u_me";

const baseFlow: FlowDefinition = {
  key: "strategy-test-flow",
  name: "Strategy test",
  description: "Draft then review.",
  domain: "test",
  entry: "draft",
  stages: [
    { id: "draft", type: "agent", name: "Draft", rolePrompt: "Draft it.", allowedTools: [] },
    { id: "review", type: "human", name: "Review", responsible: "Lead", approves: "Good" },
  ],
  transitions: {
    draft: [{ next: "review" }],
    review: [
      { next: "done", when: "approve" },
      { next: "draft", when: "reject" },
    ],
  },
  inputs: [
    { key: "title", label: "Title", type: "string" },
    { key: "brief", label: "Brief", type: "text" },
  ],
};

/** Base steps with a human "kickoff" gate added in front. */
function withKickoff(base: FlowGraph): FlowGraph {
  return {
    ...base,
    entry: "kickoff",
    nodes: [
      {
        id: "kickoff",
        type: "stage.human",
        typeVersion: 1,
        position: { x: 0, y: 0 },
        config: { name: "Kickoff", description: "", responsible: "Owner", approves: "Scope agreed" },
      },
      ...base.nodes,
    ],
    edges: [
      { id: "e-kickoff-approve", source: "kickoff", sourcePort: "approve", target: "draft", targetPort: "in" },
      ...base.edges,
    ],
  };
}

describe("flow strategies against Postgres (PGlite)", { skip }, () => {
  before(async () => {
    const db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    await db.exec(
      `insert into organizations (id, name, slug, created_by) values ('${ORG}', 'S', 's', '${ME}')`,
    );
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("starts on the strategy's own process and advances through its steps", async () => {
    const { graphFromFlowDefinition, nodeRegistry } = await import("@/lib/flows/graph");
    const { saveStrategy, getStrategy, getStrategyForWorkItem } = await import(
      "@/lib/flows/strategy"
    );
    const { startFlowWorkItem } = await import("@/lib/flows/start");
    const { advanceWorkItem } = await import("@/lib/flows/runtime");
    const { resolveFlowForOrg } = await import("@/lib/flows/custom");
    const { getWorkItem, listStages, listMessages, isFlowBackedProcess } = await import(
      "@/lib/factory"
    );

    const baseGraph = graphFromFlowDefinition(baseFlow, nodeRegistry);
    const inputs = { title: "Spring sale", brief: "Landing page" };
    const strategy = await saveStrategy({
      organizationId: ORG,
      actorSub: ME,
      baseFlow,
      inputs,
      derived: {
        ok: true,
        baseGraph,
        graph: withKickoff(baseGraph),
        rationale: "Agree scope before drafting.",
        issues: [],
        reviewRequired: true,
        attempts: 1,
      },
    });
    assert.equal(strategy.status, "proposed");

    const { process, item, entry } = await startFlowWorkItem({
      organizationId: ORG,
      actorSub: ME,
      flow: baseFlow,
      inputs,
      strategy: { ...strategy, status: "approved" },
    });
    assert.equal(process.template_key, `strategy:${strategy.id}`);
    assert.equal(isFlowBackedProcess(process), true);
    assert.equal(process.name, "Strategy test · tailored");
    assert.equal(entry.stage_key, "kickoff");
    assert.match(item.body, /### Inputs/);
    assert.match(item.body, /### Strategy\nAgree scope before drafting\.\n1\. Kickoff \(human\)\n2\. Draft \(agent\)/);
    const stages = await listStages(process.id);
    assert.deepEqual(stages.map((s) => s.stage_key).sort(), ["draft", "kickoff", "review"]);

    const advanced = await advanceWorkItem({ itemId: item.id, outcome: "approve", actorSub: ME });
    assert.equal(advanced.toStageKey, "draft");
    const moved = await getWorkItem(item.id);
    assert.equal(stages.find((s) => s.id === moved!.stage_id)?.stage_key, "draft");

    const saved = await getStrategy(ORG, strategy.id);
    assert.equal(saved?.status, "started");
    assert.equal(saved?.workItemId, item.id);
    assert.equal((await getStrategyForWorkItem(ORG, item.id))?.id, strategy.id);
    const notes = await listMessages({ workItemId: item.id });
    assert.ok(notes.some((m) => m.content.startsWith("Strategy applied")));

    const resolved = await resolveFlowForOrg(`strategy:${strategy.id}`, ORG);
    assert.deepEqual(resolved?.inputs, baseFlow.inputs);
    assert.equal(await resolveFlowForOrg(`strategy:${strategy.id}`, "org_other"), undefined);
  });

  it("falls back to the base flow with a note", async () => {
    const { graphFromFlowDefinition, nodeRegistry } = await import("@/lib/flows/graph");
    const { saveStrategy, getStrategy } = await import("@/lib/flows/strategy");
    const { startFlowWorkItem } = await import("@/lib/flows/start");
    const { listMessages } = await import("@/lib/factory");

    const inputs = { title: "No model", brief: "x" };
    const strategy = await saveStrategy({
      organizationId: ORG,
      actorSub: ME,
      baseFlow,
      inputs,
      derived: {
        ok: false,
        baseGraph: graphFromFlowDefinition(baseFlow, nodeRegistry),
        reason: "No model is configured, so the standard steps were used.",
      },
    });
    assert.equal(strategy.status, "fallback");
    const { process, item, entry } = await startFlowWorkItem({
      organizationId: ORG,
      actorSub: ME,
      flow: baseFlow,
      inputs,
      strategy,
    });
    assert.equal(process.template_key, baseFlow.key);
    assert.equal(entry.stage_key, "draft");
    assert.doesNotMatch(item.body, /### Strategy/);
    const notes = await listMessages({ workItemId: item.id });
    assert.ok(notes.some((m) => /No model is configured/.test(m.content)));
    assert.equal((await getStrategy(ORG, strategy.id))?.workItemId, item.id);
  });
});
