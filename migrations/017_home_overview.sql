-- Home overview: workspace-wide activity feed, live-refresh stamp and
-- "needs you" proposals all read these tables by process / org.
create index if not exists idx_stage_run_events_process
  on stage_run_events(process_id, created_at desc);

create index if not exists idx_agent_runs_process
  on agent_runs(process_id, updated_at desc);

create index if not exists idx_work_proposals_open
  on work_proposals(organization_id, created_at)
  where state = 'proposed';

create index if not exists idx_knowledge_proposals_open
  on knowledge_proposals(organization_id, created_at)
  where state = 'proposed';
