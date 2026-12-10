import { sql } from "@/lib/db";
import { listWorkspaceAttention, type AttentionRow } from "@/lib/factory";
import { getFlow } from "@/lib/flows";
import { isActiveAgentRunStatus } from "@/lib/integrations/agent-runs-shared";
import { workActivity } from "@/lib/jobs/queue";
import { listTopicSessions } from "@/lib/sessions";

/**
 * Home: one server pass that answers "what's going on, and what needs me?".
 * Every section runs in parallel; counts are exact (never the length of a
 * capped list), and nothing is looked up per row.
 */

export const HOME_LIMITS = {
  /** Rows per Needs-you group and for In progress. */
  rows: 6,
  sessions: 5,
  activity: 15,
} as const;

/** Statuses `isActiveAgentRunStatus` accepts, for SQL filters. */
const ACTIVE_RUN_STATUSES = [
  "PENDING",
  "CREATING",
  "RUNNING",
  "WAITING_FOR_BACKGROUND_WORK",
];

export type HomeFailedItem = AttentionRow & {
  /** First line(s) of the failed job's error. */
  error: string;
  failed_at: string;
};

export type HomeInProgressItem = {
  id: string;
  title: string;
  process_name: string;
  stage_name: string;
  /** When the current work started (active agent run, else active job). */
  since: string;
  provider: string | null;
  branch: string;
  pr_url: string;
  agent_url: string;
};

export type HomeProposal = {
  id: string;
  kind: "work" | "knowledge";
  title: string;
  /** "Delivery flow" / "New knowledge entry" / "Update “…”". */
  detail: string;
  session_id: string;
  session_title: string;
  created_at: string;
};

export type HomeSession = {
  id: string;
  title: string;
  last_message_at: string;
  /** Open (unconfirmed) work or knowledge proposals in this session. */
  open_proposals: number;
};

export type HomeActivity = {
  id: string;
  kind: "stage" | "agent_run";
  work_item_id: string;
  item_title: string;
  process_name: string;
  /** Stage name, or the agent provider for agent runs. */
  label: string;
  outcome: string;
  summary: string;
  pr_url: string;
  at: string;
};

export type HomeOverview = {
  counts: {
    needsYou: number;
    failed: number;
    agentsWorking: number;
    waiting: number;
    proposals: number;
    agentRunsActive: number;
  };
  needsYou: AttentionRow[];
  failed: HomeFailedItem[];
  inProgress: HomeInProgressItem[];
  proposals: HomeProposal[];
  sessions: HomeSession[];
  activity: HomeActivity[];
  /** Change marker for live refresh. */
  live: { stamp: string; active: boolean };
  /** No work, sessions, proposals or history: show onboarding instead. */
  isEmpty: boolean;
};

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value ?? "");
}

/** Keep error rows short: first non-empty line, capped. */
export function errorExcerpt(error: string, max = 160): string {
  const line =
    error
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean) ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

type ItemDetailRow = {
  id: string;
  last_error: string | null;
  last_job_at: string | Date | null;
  active_since: string | Date | null;
  provider: string | null;
  run_status: string | null;
  run_started_at: string | Date | null;
  branch: string | null;
  pr_url: string | null;
  agent_url: string | null;
};

/** Error and agent-run details for the handful of items Home lists. */
async function itemDetails(ids: string[]): Promise<Map<string, ItemDetailRow>> {
  if (ids.length === 0) return new Map();
  const rows = await sql<ItemDetailRow>(
    `select
       wi.id,
       lj.last_error,
       lj.updated_at as last_job_at,
       (select min(case when j.status = 'running' then j.updated_at else j.created_at end)
          from jobs j
          where j.work_item_id = wi.id and j.status in ('queued', 'running')) as active_since,
       ar.provider,
       ar.status as run_status,
       ar.created_at as run_started_at,
       ar.branch,
       ar.pr_url,
       ar.agent_url
     from work_items wi
     left join lateral (
       select j.last_error, j.updated_at from jobs j
       where j.work_item_id = wi.id
       order by j.updated_at desc, j.created_at desc
       limit 1
     ) lj on true
     left join lateral (
       select a.provider, a.status, a.created_at, a.branch, a.pr_url, a.agent_url
       from agent_runs a
       where a.work_item_id = wi.id
       order by a.created_at desc
       limit 1
     ) ar on true
     where wi.id = any($1::text[])`,
    [ids],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

type ActiveRunRow = {
  work_item_id: string;
  item_title: string;
  process_name: string;
  stage_name: string;
  provider: string;
  created_at: string | Date;
  branch: string;
  pr_url: string;
  agent_url: string;
  total: number | string;
};

/** Running coding-agent runs on open items, newest first, with the true total. */
async function activeAgentRuns(
  organizationId: string,
  limit: number,
): Promise<{ rows: ActiveRunRow[]; total: number }> {
  const rows = await sql<ActiveRunRow>(
    `select
       a.work_item_id,
       wi.title as item_title,
       p.name as process_name,
       coalesce(s.name, '') as stage_name,
       a.provider,
       a.created_at,
       a.branch,
       a.pr_url,
       a.agent_url,
       count(*) over () as total
     from agent_runs a
     join processes p on p.id = a.process_id
     join work_items wi on wi.id = a.work_item_id
     left join stages s on s.id = wi.stage_id
     where p.organization_id = $1
       and upper(a.status) = any($2::text[])
       and wi.status not in ('done', 'stopped')
       and wi.deleted_at is null
     order by a.created_at desc
     limit $3`,
    [organizationId, ACTIVE_RUN_STATUSES, limit],
  );
  return { rows, total: Number(rows[0]?.total ?? 0) };
}

type ProposalRow = {
  id: string;
  kind: "work" | "knowledge";
  flow_key: string | null;
  title: string | null;
  action: string | null;
  target_title: string | null;
  session_id: string;
  session_title: string;
  created_at: string | Date;
};

/**
 * Unconfirmed proposals in sessions the viewer can open: their own or shared
 * (`created_by is null`), same rule as `listChatSessions`, in this org only.
 * Archived sessions are left out. A session holds at most one open proposal
 * of each kind (new ones supersede), so this stays small.
 */
export async function listOpenProposals(input: {
  organizationId: string;
  viewerSub: string;
}): Promise<HomeProposal[]> {
  const rows = await sql<ProposalRow>(
    `select * from (
       select wp.id, 'work' as kind, wp.flow_key,
              coalesce(nullif(wp.inputs->>'title', ''), nullif(wp.inputs->>'goal', ''),
                       nullif(wp.inputs->>'opportunity', '')) as title,
              null as action, null as target_title,
              cs.id as session_id, cs.title as session_title, wp.created_at
       from work_proposals wp
       join chat_sessions cs on cs.id = wp.session_id
       where wp.organization_id = $1
         and cs.organization_id = $1
         and wp.state = 'proposed'
         and cs.archived_at is null
         and (cs.created_by = $2 or cs.created_by is null)
       union all
       select kp.id, 'knowledge' as kind, null as flow_key, kp.title,
              kp.action, kp.target_title,
              cs.id as session_id, cs.title as session_title, kp.created_at
       from knowledge_proposals kp
       join chat_sessions cs on cs.id = kp.session_id
       where kp.organization_id = $1
         and cs.organization_id = $1
         and kp.state = 'proposed'
         and cs.archived_at is null
         and (cs.created_by = $2 or cs.created_by is null)
     ) open_proposals
     order by created_at asc
     limit 500`,
    [input.organizationId, input.viewerSub],
  );
  return rows.map((row) => {
    if (row.kind === "work") {
      const flowName = (row.flow_key && getFlow(row.flow_key)?.name) || "Flow";
      return {
        id: row.id,
        kind: "work",
        title: row.title?.trim() || flowName,
        detail: `Start ${flowName}`,
        session_id: row.session_id,
        session_title: row.session_title,
        created_at: iso(row.created_at),
      };
    }
    return {
      id: row.id,
      kind: "knowledge",
      title: row.title?.trim() || "Knowledge entry",
      detail:
        row.action === "update"
          ? `Update “${row.target_title || row.title || "entry"}” in the knowledge base`
          : "New knowledge base entry",
      session_id: row.session_id,
      session_title: row.session_title,
      created_at: iso(row.created_at),
    };
  });
}

type ActivityRow = Omit<HomeActivity, "at" | "kind"> & {
  kind: string;
  at: string | Date;
};

/**
 * Latest progress across the workspace: stage outcomes plus agent runs that
 * finished. Pending/polling events and still-running runs are left out so
 * the feed isn't flooded by a single long build.
 */
export async function listRecentActivity(
  organizationId: string,
  limit: number = HOME_LIMITS.activity,
): Promise<HomeActivity[]> {
  const rows = await sql<ActivityRow>(
    `select * from (
       (select 'stage' as kind, e.id, e.work_item_id,
              wi.title as item_title, p.name as process_name,
              coalesce(
                (select s.name from stages s
                 where s.process_id = e.process_id and s.stage_key = e.stage_key
                 limit 1),
                e.stage_key
              ) as label,
              e.outcome, e.summary, '' as pr_url, e.created_at as at
       from stage_run_events e
       join processes p on p.id = e.process_id
       join work_items wi on wi.id = e.work_item_id
       where p.organization_id = $1
         and wi.deleted_at is null
         and e.outcome <> 'pending'
       order by e.created_at desc
       limit $2)
       union all
       (select 'agent_run' as kind, a.id, a.work_item_id,
              wi.title as item_title, p.name as process_name,
              a.provider as label,
              lower(a.status) as outcome, a.result_summary as summary,
              a.pr_url, a.updated_at as at
       from agent_runs a
       join processes p on p.id = a.process_id
       join work_items wi on wi.id = a.work_item_id
       where p.organization_id = $1
         and wi.deleted_at is null
         and not (upper(a.status) = any($3::text[]))
       order by a.updated_at desc
       limit $2)
     ) feed
     order by at desc, id desc
     limit $2`,
    [organizationId, limit, ACTIVE_RUN_STATUSES],
  );
  return rows.map((row) => ({
    ...row,
    kind: row.kind === "agent_run" ? "agent_run" : "stage",
    at: iso(row.at),
  }));
}

export async function getHomeOverview(input: {
  organizationId: string;
  viewerSub: string;
}): Promise<HomeOverview> {
  const { organizationId, viewerSub } = input;
  const limit = HOME_LIMITS.rows;

  const [attention, runs, proposals, sessions, activity, live] =
    await Promise.all([
      listWorkspaceAttention(organizationId, limit),
      activeAgentRuns(organizationId, limit),
      listOpenProposals({ organizationId, viewerSub }),
      listTopicSessions({
        organizationId,
        viewerSub,
        limit: HOME_LIMITS.sessions,
      }),
      listRecentActivity(organizationId, HOME_LIMITS.activity),
      workActivity({ organizationId }),
    ]);

  const { counts, byBucket } = attention;
  const details = await itemDetails([
    ...byBucket.failed.map((item) => item.id),
    ...byBucket.agents_working.map((item) => item.id),
  ]);

  const failed: HomeFailedItem[] = byBucket.failed.map((item) => {
    const detail = details.get(item.id);
    return {
      ...item,
      error: errorExcerpt(detail?.last_error ?? ""),
      failed_at: detail?.last_job_at ? iso(detail.last_job_at) : item.updated_at,
    };
  });

  // Agent-stage items first (longest running first), then any other item a
  // coding agent is still working on.
  const inProgress: HomeInProgressItem[] = byBucket.agents_working.map(
    (item) => {
      const detail = details.get(item.id);
      const runActive = Boolean(
        detail?.run_status && isActiveAgentRunStatus(detail.run_status),
      );
      const since =
        (runActive && detail?.run_started_at) ||
        detail?.active_since ||
        item.updated_at;
      return {
        id: item.id,
        title: item.title,
        process_name: item.process_name,
        stage_name: item.stage_name,
        since: iso(since),
        provider: runActive ? (detail?.provider ?? null) : null,
        branch: detail?.branch ?? "",
        pr_url: detail?.pr_url ?? "",
        agent_url: runActive ? (detail?.agent_url ?? "") : "",
      };
    },
  );
  const listed = new Set(inProgress.map((item) => item.id));
  for (const run of runs.rows) {
    if (inProgress.length >= limit) break;
    if (listed.has(run.work_item_id)) continue;
    listed.add(run.work_item_id);
    inProgress.push({
      id: run.work_item_id,
      title: run.item_title,
      process_name: run.process_name,
      stage_name: run.stage_name,
      since: iso(run.created_at),
      provider: run.provider,
      branch: run.branch,
      pr_url: run.pr_url,
      agent_url: run.agent_url,
    });
  }

  const proposalsBySession = new Map<string, number>();
  for (const proposal of proposals) {
    proposalsBySession.set(
      proposal.session_id,
      (proposalsBySession.get(proposal.session_id) ?? 0) + 1,
    );
  }

  const openItems =
    counts.needs_you + counts.failed + counts.agents_working + counts.waiting;

  return {
    counts: {
      needsYou: counts.needs_you,
      failed: counts.failed,
      agentsWorking: counts.agents_working,
      waiting: counts.waiting,
      proposals: proposals.length,
      agentRunsActive: runs.total,
    },
    needsYou: byBucket.needs_you,
    failed,
    inProgress,
    proposals: proposals.slice(0, limit),
    sessions: sessions.map((session) => ({
      id: session.id,
      title: session.title,
      last_message_at: session.last_message_at,
      open_proposals: proposalsBySession.get(session.id) ?? 0,
    })),
    activity,
    live,
    isEmpty:
      openItems === 0 &&
      sessions.length === 0 &&
      proposals.length === 0 &&
      activity.length === 0,
  };
}
