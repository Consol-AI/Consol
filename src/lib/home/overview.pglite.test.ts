/**
 * Home overview against the real SQL (all migrations) on an in-memory
 * PGlite. Skipped when DATABASE_URL is set so it never touches a real DB.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_t";
const OTHER_ORG = "org_other";
const ME = "u_me";
const TEAMMATE = "u_teammate";
/** Well above the old 24-item cap on attention counts. */
const GATE_ITEMS = 120;

function values(rows: string[]): string {
  return rows.join(",\n");
}

describe("Home overview against Postgres (PGlite)", { skip }, () => {
  before(async () => {
    const db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    const gateItems = Array.from({ length: GATE_ITEMS }, (_, i) => {
      const n = String(i).padStart(3, "0");
      // Oldest first: wit_gate_000 has waited longest.
      return `('wit_gate_${n}', 'prc_1', 'stg_gate', 'Gate ${n}', '${ME}', now() - interval '${GATE_ITEMS - i} minutes')`;
    });
    await db.exec(`
      insert into organizations (id, name, slug, created_by) values
        ('${ORG}', 'T', 't', '${ME}'), ('${OTHER_ORG}', 'O', 'o', 'x');
      insert into memberships (id, organization_id, user_sub, display_name) values
        ('mem_1', '${ORG}', '${ME}', 'Me'),
        ('mem_2', '${ORG}', '${TEAMMATE}', 'Teammate');
      insert into processes (id, organization_id, name, domain, created_by) values
        ('prc_1', '${ORG}', 'Delivery', 'software', '${ME}'),
        ('prc_2', '${OTHER_ORG}', 'Other', 'software', 'x');
      insert into stages (id, process_id, name, position, stage_type, stage_key) values
        ('stg_gate', 'prc_1', 'Review', 0, 'human', 'review'),
        ('stg_legacy', 'prc_1', 'Triage', 1, 'legacy', ''),
        ('stg_agent', 'prc_1', 'Spec', 2, 'agent', 'spec'),
        ('stg_build', 'prc_1', 'Build', 3, 'script', 'build'),
        ('stg_merge', 'prc_1', 'Merge', 4, 'script', 'merge'),
        ('stg_other', 'prc_2', 'Review', 0, 'human', 'review');
      insert into work_items (id, process_id, stage_id, title, created_by, updated_at) values
        ${values(gateItems)};
      insert into work_items (id, process_id, stage_id, title, created_by, status, deleted_at) values
        ('wit_legacy', 'prc_1', 'stg_legacy', 'Legacy', '${ME}', 'open', null),
        ('wit_agent', 'prc_1', 'stg_agent', 'Agent spec', '${ME}', 'open', null),
        ('wit_build', 'prc_1', 'stg_build', 'Building', '${ME}', 'open', null),
        ('wit_merge', 'prc_1', 'stg_merge', 'Merging', '${ME}', 'open', null),
        ('wit_failed', 'prc_1', 'stg_agent', 'Broken spec', '${ME}', 'open', null),
        ('wit_moved', 'prc_1', 'stg_agent', 'Failed earlier stage', '${ME}', 'open', null),
        ('wit_done', 'prc_1', 'stg_gate', 'Done', '${ME}', 'done', null),
        ('wit_stopped', 'prc_1', 'stg_gate', 'Stopped', '${ME}', 'stopped', null),
        ('wit_deleted', 'prc_1', 'stg_gate', 'Deleted', '${ME}', 'open', now()),
        ('wit_foreign', 'prc_2', 'stg_other', 'Other org', 'x', 'open', null);
      insert into jobs (id, kind, payload, status, work_item_id, last_error, updated_at) values
        ('job_fail', 'stage.execute', '{"stageId":"stg_agent"}', 'failed', 'wit_failed',
         E'Model call exploded\\n  at stack line', now() - interval '5 minutes'),
        ('job_old', 'stage.execute', '{"stageId":"stg_gate"}', 'failed', 'wit_moved',
         'old failure', now() - interval '5 minutes'),
        ('job_build', 'stage.execute', '{"stageId":"stg_build"}', 'running', 'wit_build', '', now());
      insert into agent_runs (id, work_item_id, process_id, provider, status, branch, pr_url, result_summary, created_at, updated_at) values
        ('run_live', 'wit_agent', 'prc_1', 'cursor', 'RUNNING', 'feat/spec',
         'https://github.com/o/r/pull/7', '', now() - interval '3 minutes', now() - interval '3 minutes'),
        ('run_done', 'wit_merge', 'prc_1', 'claude-code', 'FINISHED', 'feat/merge',
         'https://github.com/o/r/pull/8', 'Opened PR', now() - interval '2 minutes', now() - interval '2 minutes');
      insert into stage_run_events (id, work_item_id, process_id, stage_key, stage_type, outcome, summary, created_at) values
        ('ev_1', 'wit_agent', 'prc_1', 'spec', 'agent', 'done', 'Spec drafted', now() - interval '10 minutes'),
        ('ev_2', 'wit_build', 'prc_1', 'build', 'script', 'failure', 'Build failed', now() - interval '4 minutes'),
        ('ev_3', 'wit_stopped', 'prc_1', 'review', 'human', 'cancelled', 'Flow stopped', now() - interval '1 minute'),
        ('ev_pending', 'wit_build', 'prc_1', 'build', 'script', 'pending', 'Polling', now()),
        ('ev_deleted', 'wit_deleted', 'prc_1', 'review', 'human', 'done', 'gone', now()),
        ('ev_foreign', 'wit_foreign', 'prc_2', 'review', 'human', 'done', 'other org', now());
      insert into chat_sessions (id, organization_id, created_by, title, last_message_at, archived_at) values
        ('ses_mine', '${ORG}', '${ME}', 'My session', now() - interval '1 minute', null),
        ('ses_shared', '${ORG}', null, 'Earlier conversation', now() - interval '1 day', null),
        ('ses_teammate', '${ORG}', '${TEAMMATE}', 'Private to teammate', now(), null),
        ('ses_archived', '${ORG}', '${ME}', 'Archived', now(), now()),
        ('ses_foreign', '${OTHER_ORG}', '${ME}', 'Other org', now(), null);
      insert into work_proposals (id, organization_id, session_id, flow_key, inputs, state, created_by) values
        ('wpr_mine', '${ORG}', 'ses_mine', 'software-delivery', '{"title":"Footer link"}', 'proposed', '${ME}'),
        ('wpr_shared', '${ORG}', 'ses_shared', 'software-delivery', '{}', 'proposed', '${ME}'),
        ('wpr_confirmed', '${ORG}', 'ses_mine', 'software-delivery', '{}', 'confirmed', '${ME}'),
        ('wpr_teammate', '${ORG}', 'ses_teammate', 'software-delivery', '{}', 'proposed', '${TEAMMATE}'),
        ('wpr_archived', '${ORG}', 'ses_archived', 'software-delivery', '{}', 'proposed', '${ME}'),
        ('wpr_foreign', '${OTHER_ORG}', 'ses_foreign', 'software-delivery', '{}', 'proposed', '${ME}');
      insert into knowledge_proposals (id, organization_id, session_id, title, action, state, created_by) values
        ('kbp_mine', '${ORG}', 'ses_mine', 'Login policy', 'create', 'proposed', '${ME}'),
        ('kbp_teammate', '${ORG}', 'ses_teammate', 'Secret', 'create', 'proposed', '${TEAMMATE}');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("counts exactly past the old 24-item cap, matching direct DB counts", async () => {
    const { getHomeOverview } = await import("@/lib/home/overview");
    const { sql } = await import("@/lib/db");
    const overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });

    const [direct] = await sql<{ gates: number; open: number }>(
      `select
         count(*) filter (where s.stage_type in ('human', 'legacy'))::int as gates,
         count(*)::int as open
       from work_items wi
       join stages s on s.id = wi.stage_id
       join processes p on p.id = wi.process_id
       where p.organization_id = $1 and wi.status not in ('done', 'stopped')
         and wi.deleted_at is null`,
      [ORG],
    );
    assert.equal(direct!.gates, GATE_ITEMS + 1);
    assert.equal(overview.counts.needsYou, GATE_ITEMS + 1);
    assert.equal(overview.counts.failed, 1);
    // Agent stage + build script; the failed agent item is not double-counted.
    assert.equal(overview.counts.agentsWorking, 3);
    assert.equal(overview.counts.waiting, 1);
    assert.equal(
      overview.counts.needsYou +
        overview.counts.failed +
        overview.counts.agentsWorking +
        overview.counts.waiting,
      direct!.open,
    );

    // Rows are capped per section; longest-waiting gate first.
    assert.equal(overview.needsYou.length, 6);
    assert.equal(overview.needsYou[0]!.id, "wit_gate_000");
    assert.equal(overview.isEmpty, false);
  });

  it("Home, the Work page and Forge's brief agree on every bucket", async () => {
    const { getHomeOverview } = await import("@/lib/home/overview");
    const { buildWorkspaceBrief, listOrganizationWorkItems } = await import("@/lib/factory");
    const { classifyAttention, emptyAttentionCounts } = await import("@/lib/issues/attention");
    const overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });
    const brief = await buildWorkspaceBrief(ORG);

    const work = emptyAttentionCounts();
    for (const item of await listOrganizationWorkItems(ORG, 1000)) {
      if (item.status !== "stopped") work[classifyAttention(item)] += 1;
    }
    assert.deepEqual(
      [work.needs_you, work.failed, work.agents_working, work.waiting],
      [
        overview.counts.needsYou,
        overview.counts.failed,
        overview.counts.agentsWorking,
        overview.counts.waiting,
      ],
    );
    assert.deepEqual(
      [brief.needsYou, brief.failed, brief.agentsWorking, brief.waiting],
      [work.needs_you, work.failed, work.agents_working, work.waiting],
    );
    // Forge's prompt labels items with the same buckets.
    const { formatWorkspaceBriefForPrompt } = await import("@/lib/ai");
    const prompt = formatWorkspaceBriefForPrompt(brief);
    assert.match(prompt, new RegExp(`${GATE_ITEMS + 1} need you, 1 failed, 3 with agents`));
    assert.match(prompt, /\[failed\] Broken spec/);
    assert.match(prompt, /\[agents working\] Building/);
  });

  it("lists failed items with an error excerpt; a retry or stop clears them", async () => {
    const { getHomeOverview } = await import("@/lib/home/overview");
    const { sql } = await import("@/lib/db");
    let overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });
    assert.deepEqual(overview.failed.map((f) => f.id), ["wit_failed"]);
    assert.equal(overview.failed[0]!.error, "Model call exploded");
    // A failure on an earlier stage doesn't flag the item's current stage.
    assert.ok(!overview.failed.some((f) => f.id === "wit_moved"));

    await sql(
      `insert into jobs (id, kind, payload, status, work_item_id)
       values ('job_retry', 'stage.execute', '{"stageId":"stg_agent"}', 'queued', 'wit_failed')`,
    );
    overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });
    assert.equal(overview.counts.failed, 0);
    assert.equal(overview.failed.length, 0);

    // Fail it again, then stop the flow: stopped items leave Home entirely.
    await sql(
      `update jobs set status = 'failed', last_error = 'again', updated_at = now() + interval '1 second'
       where id = 'job_retry'`,
    );
    overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });
    assert.equal(overview.counts.failed, 1);
    await sql(`update work_items set status = 'stopped' where id = 'wit_failed'`);
    overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });
    assert.equal(overview.counts.failed, 0);
  });

  it("shows only proposals from sessions the viewer can open", async () => {
    const { getHomeOverview } = await import("@/lib/home/overview");
    const overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });
    assert.deepEqual(
      overview.proposals.map((p) => [p.id, p.session_id]).sort(),
      [
        ["kbp_mine", "ses_mine"],
        ["wpr_mine", "ses_mine"],
        ["wpr_shared", "ses_shared"],
      ],
    );
    assert.equal(overview.counts.proposals, 3);
    const mine = overview.proposals.find((p) => p.id === "wpr_mine")!;
    assert.equal(mine.title, "Footer link");

    // The teammate sees their own private proposal and the shared one, not mine.
    const theirs = await getHomeOverview({ organizationId: ORG, viewerSub: TEAMMATE });
    assert.deepEqual(
      theirs.proposals.map((p) => p.id).sort(),
      ["kbp_teammate", "wpr_shared", "wpr_teammate"],
    );
  });

  it("lists recent sessions with proposal badges", async () => {
    const { getHomeOverview } = await import("@/lib/home/overview");
    const overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });
    assert.deepEqual(
      overview.sessions.map((s) => [s.id, s.open_proposals]),
      [
        ["ses_mine", 2],
        ["ses_shared", 1],
      ],
    );
  });

  it("shows running agent work with elapsed start and PR link", async () => {
    const { getHomeOverview } = await import("@/lib/home/overview");
    const overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });
    const agent = overview.inProgress.find((i) => i.id === "wit_agent");
    assert.ok(agent, "agent-stage item is in progress");
    assert.equal(agent.provider, "cursor");
    assert.equal(agent.pr_url, "https://github.com/o/r/pull/7");
    assert.equal(agent.branch, "feat/spec");
    assert.ok(Date.now() - new Date(agent.since).getTime() >= 2 * 60_000);
    assert.ok(overview.inProgress.some((i) => i.id === "wit_build"));
    assert.equal(overview.counts.agentRunsActive, 1);
  });

  it("feeds recent org activity newest first, without noise or other orgs", async () => {
    const { getHomeOverview } = await import("@/lib/home/overview");
    const overview = await getHomeOverview({ organizationId: ORG, viewerSub: ME });
    assert.deepEqual(
      overview.activity.map((a) => a.id),
      ["ev_3", "run_done", "ev_2", "ev_1"],
    );
    const times = overview.activity.map((a) => new Date(a.at).getTime());
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
    assert.equal(overview.activity[0]!.label, "Review");
    assert.equal(overview.activity[1]!.pr_url, "https://github.com/o/r/pull/8");

    const { describeActivity } = await import("@/lib/home/status");
    assert.deepEqual(describeActivity(overview.activity[0]!), { verb: "flow stopped", tone: "neutral" });
    assert.deepEqual(describeActivity(overview.activity[1]!), { verb: "agent opened a PR", tone: "good" });
    assert.deepEqual(describeActivity(overview.activity[2]!), { verb: "failed", tone: "bad" });
  });

  it("moves the org-wide live stamp when work changes", async () => {
    const { workActivity } = await import("@/lib/jobs/queue");
    const { sql } = await import("@/lib/db");
    const before = await workActivity({ organizationId: ORG });
    assert.ok(before.stamp);
    assert.equal(before.active, true); // job_build is running

    await sql(
      `update work_items set stage_id = 'stg_merge', updated_at = now() + interval '1 hour'
       where id = 'wit_agent'`,
    );
    const after = await workActivity({ organizationId: ORG });
    assert.notEqual(after.stamp, before.stamp);

    // Another org's writes don't move this org's stamp.
    await sql(
      `update work_items set updated_at = now() + interval '2 hours' where id = 'wit_foreign'`,
    );
    assert.equal((await workActivity({ organizationId: ORG })).stamp, after.stamp);
  });

  it("an empty workspace gets the onboarding state", async () => {
    const { getHomeOverview } = await import("@/lib/home/overview");
    const { sql } = await import("@/lib/db");
    await sql(
      `insert into organizations (id, name, slug, created_by) values ('org_new', 'N', 'n', 'u_new')`,
    );
    const overview = await getHomeOverview({ organizationId: "org_new", viewerSub: "u_new" });
    assert.equal(overview.isEmpty, true);
    assert.equal(overview.live.active, false);
  });
});
