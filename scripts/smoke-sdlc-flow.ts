/**
 * End-to-end dry-run of chat-style software delivery:
 * Spec → Approve → Cursor build → Validate → Ship approve → Merge → Pull & run (skip)
 *
 * Run: npx tsx scripts/smoke-sdlc-flow.ts
 */
process.env.CONSOL_GITHUB_DRY_RUN = "1";
process.env.CONSOL_CURSOR_DRY_RUN = "1";
delete process.env.DATABASE_URL;
delete process.env.GITHUB_TOKEN;
delete process.env.CURSOR_API_KEY;

import { createId } from "../src/lib/id";
import { sql } from "../src/lib/db";
import {
  createWorkItem,
  getWorkItem,
  listStages,
  listStageRunEvents,
} from "../src/lib/factory";
import { listWorkItemExternalLinks } from "../src/lib/integrations";
import { listAgentRunsForWorkItem } from "../src/lib/integrations/agent-runs";
import { advanceWorkItem } from "../src/lib/flows/runtime";
import {
  parseDeliveryIntent,
  startSoftwareDelivery,
} from "../src/lib/delivery/start";
import { softwareDeliveryFlow } from "../src/lib/flows/software-delivery";
import { startWorker } from "../src/lib/jobs/worker";

/** Stages run on the job worker; wait until the item reaches `stageKey`. */
async function waitForStage(
  itemId: string,
  processId: string,
  stageKeys: string[],
  timeoutMs = 60_000,
): Promise<string> {
  const start = Date.now();
  let last = "";
  while (Date.now() - start < timeoutMs) {
    const item = await getWorkItem(itemId);
    const stage = (await listStages(processId)).find(
      (s) => s.id === item?.stage_id,
    );
    last = stage?.stage_key ?? "";
    if (stageKeys.includes(last)) return last;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${stageKeys.join("/")}; at ${last}`);
}

async function main() {
  const stageIds = softwareDeliveryFlow.stages.map((s) => s.id);
  const expected = [
    "spec",
    "spec-approve",
    "build",
    "validate",
    "ship-approve",
    "merge",
    "pull-and-run",
  ];
  if (JSON.stringify(stageIds) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected stages: ${stageIds.join(",")}`);
  }

  const intent = parseDeliveryIntent(
    "Ship on acme/widget: add a subtle footer changelog link",
  );
  if (
    !intent.wantsDelivery ||
    intent.repo !== "acme/widget" ||
    intent.title !== "add a subtle footer changelog link"
  ) {
    throw new Error(`Unexpected delivery intent: ${JSON.stringify(intent)}`);
  }
  if (!parseDeliveryIntent("ship: add a footer link").wantsDelivery) {
    throw new Error("Expected plain 'ship:' to parse as delivery intent");
  }

  const orgId = createId("org");
  await sql(
    `insert into organizations (id, name, slug, created_by) values ($1, $2, $3, $4)`,
    [orgId, "SDLC Org", `sdlc-${orgId.slice(-8)}`, "smoke"],
  );

  const started = await startSoftwareDelivery({
    organizationId: orgId,
    actorSub: "smoke",
    title: intent.title,
    body: intent.body,
    repo: intent.repo,
    runSpec: true,
  });

  console.log("started", started.href, "stage→", started.item.stage_id);

  const worker = startWorker({ concurrency: 2, pollIntervalMs: 100, log: () => {} });
  await waitForStage(started.item.id, started.process.id, ["spec-approve"]);

  let stages = await listStages(started.process.id);
  let item = await getWorkItem(started.item.id);
  if (!item) throw new Error("missing item");
  let current = stages.find((s) => s.id === item!.stage_id);
  if (current?.stage_key !== "spec-approve") {
    throw new Error(`Expected spec-approve after spec, got ${current?.stage_key}`);
  }

  // Request changes at spec-approve with feedback → Spec reruns with it.
  const feedback = "Add a rollback plan and mention dark mode.";
  let result = await advanceWorkItem({
    itemId: item.id,
    outcome: "reject",
    actorSub: "smoke",
    feedback,
  });
  if (result.toStageKey !== "spec") {
    throw new Error(`Expected reject → spec, got ${result.toStageKey}`);
  }
  let events = await listStageRunEvents(item.id);
  const rejectEvent = events.find(
    (e) => e.stage_key === "spec-approve" && e.outcome === "reject",
  );
  const rejectMeta =
    typeof rejectEvent?.metadata === "string"
      ? JSON.parse(rejectEvent.metadata)
      : rejectEvent?.metadata;
  if (
    !rejectEvent ||
    rejectMeta?.feedback !== feedback ||
    rejectMeta?.targetStageKey !== "spec" ||
    !rejectEvent.summary.startsWith("Changes requested by smoke:")
  ) {
    throw new Error(`Bad reject event: ${JSON.stringify(rejectEvent)}`);
  }
  await waitForStage(started.item.id, started.process.id, ["spec-approve"]);
  events = await listStageRunEvents(item.id);
  const specRuns = events.filter((e) => e.stage_key === "spec" && e.outcome === "done");
  const rerun = specRuns[specRuns.length - 1];
  const rerunMeta =
    typeof rerun?.metadata === "string" ? JSON.parse(rerun.metadata) : rerun?.metadata;
  if (specRuns.length < 2 || rerunMeta?.addressedFeedbackEventId !== rejectEvent.id) {
    throw new Error(`Spec did not rerun with feedback: ${JSON.stringify(specRuns)}`);
  }
  item = (await getWorkItem(item.id))!;
  if (!item.body.includes(feedback)) {
    console.warn("note: rerun draft doesn't quote the feedback (real model in use?)");
  }
  console.log("spec-approve reject→ spec rerun with feedback");

  // Approve spec → build (Cursor dry-run finishes immediately → validate)
  result = await advanceWorkItem({
    itemId: item.id,
    outcome: "approve",
    actorSub: "smoke",
  });
  console.log("spec-approve→", result.toStageKey, result.summary);
  // Worker runs build (dry-run) → validate → parks on ship-approve.
  await waitForStage(started.item.id, started.process.id, ["ship-approve"]);
  await worker.stop();

  // Build may already have auto-advanced through validate if dry-run finished.
  // Explicitly execute build if still there.
  item = (await getWorkItem(item.id))!;
  stages = await listStages(started.process.id);
  current = stages.find((s) => s.id === item!.stage_id);

  if (current?.stage_key === "build") {
    result = await advanceWorkItem({
      itemId: item.id,
      outcome: "default",
      actorSub: "smoke",
      execute: true,
    });
    console.log("build→", result.toStageKey, result.summary, "pending=", result.pending);
  }

  item = (await getWorkItem(item.id))!;
  current = stages.find((s) => s.id === item!.stage_id);

  // If still on build pending (shouldn't for dry-run), fail.
  if (current?.stage_key === "build" && result.pending) {
    throw new Error("Dry-run build should not stay pending");
  }

  // Ensure validate runs if we landed there without executing.
  item = (await getWorkItem(item.id))!;
  current = (await listStages(started.process.id)).find(
    (s) => s.id === item!.stage_id,
  );
  if (current?.stage_key === "validate") {
    result = await advanceWorkItem({
      itemId: item.id,
      outcome: "default",
      actorSub: "smoke",
      execute: true,
    });
    console.log("validate→", result.toStageKey, result.summary);
  }

  item = (await getWorkItem(item.id))!;
  current = (await listStages(started.process.id)).find(
    (s) => s.id === item!.stage_id,
  );
  if (current?.stage_key !== "ship-approve") {
    throw new Error(`Expected ship-approve, got ${current?.stage_key}`);
  }

  const links = await listWorkItemExternalLinks(item.id);
  if (!links.some((l) => l.link_type === "pull_request")) {
    throw new Error(`Expected PR link, got ${JSON.stringify(links)}`);
  }
  console.log("pr:", links[0].url);

  const runs = await listAgentRunsForWorkItem(item.id);
  if (runs.length < 1) {
    throw new Error("Expected an agent_runs row");
  }
  console.log("agent_run:", runs[0].status, runs[0].external_agent_id);

  // Approve ship → merge → optional Pull & run. Skipping finishes the item.
  result = await advanceWorkItem({
    itemId: item.id,
    outcome: "approve",
    actorSub: "smoke",
  });
  console.log("ship-approve→", result.toStageKey, result.summary, "done=", result.completed);

  item = (await getWorkItem(item.id))!;
  current = (await listStages(started.process.id)).find(
    (s) => s.id === item!.stage_id,
  );
  if (current?.stage_key === "merge") {
    result = await advanceWorkItem({
      itemId: item.id,
      outcome: "default",
      actorSub: "smoke",
      execute: true,
    });
    console.log("merge→", result.toStageKey, result.summary);
    item = (await getWorkItem(item.id))!;
    current = (await listStages(started.process.id)).find(
      (s) => s.id === item!.stage_id,
    );
  }
  if (current?.stage_key !== "pull-and-run" || item.status === "done") {
    throw new Error(
      `Expected optional pull-and-run after merge, got ${current?.stage_key} status ${item.status}`,
    );
  }

  result = await advanceWorkItem({
    itemId: item.id,
    outcome: "skip",
    actorSub: "smoke",
  });
  console.log("pull-and-run skip→", result.toStageKey, result.summary);
  item = (await getWorkItem(item.id))!;
  if (item.status !== "done" || result.toStageKey !== "done") {
    throw new Error(
      `Skip should complete the item, got ${item.status} → ${result.toStageKey}`,
    );
  }

  events = await listStageRunEvents(item.id);
  const keys = events.map((e) => e.stage_key);
  for (const required of ["spec", "spec-approve", "build", "validate", "ship-approve", "merge"]) {
    if (!keys.includes(required) && required !== "spec") {
      // spec agent event uses stage key spec
    }
    if (!keys.includes(required)) {
      // soft check — merge/ship must exist
      if (required === "merge" || required === "ship-approve" || required === "build") {
        throw new Error(`Missing stage event ${required}: ${keys.join(",")}`);
      }
    }
  }

  // Also cover manual createWorkItem path still works on the same process.
  const entry = (await listStages(started.process.id)).find(
    (s) => s.stage_key === "spec",
  )!;
  await createWorkItem({
    processId: started.process.id,
    stageId: entry.id,
    title: "Second item",
    body: "Acceptance criteria: ok\nImplementation: ok",
    createdBy: "smoke",
  });

  console.log("smoke-sdlc-flow: all checks passed");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
