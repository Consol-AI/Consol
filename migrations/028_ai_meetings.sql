-- AI-proposed meetings: topics to discuss, suggested times, confirm / meet now.
-- Linked to a work item waiting on a meeting stage. status:
--   proposed | confirmed | active | completed | cancelled
create table if not exists meetings (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  work_item_id text not null references work_items(id) on delete cascade,
  process_id text not null references processes(id) on delete cascade,
  title text not null,
  reason text not null default '',
  topics jsonb not null default '[]'::jsonb,
  suggested_slots jsonb not null default '[]'::jsonb,
  scheduled_at timestamptz,
  duration_minutes integer not null default 30,
  status text not null default 'proposed',
  outcome text,
  feedback text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_meetings_org_status
  on meetings(organization_id, status, scheduled_at);

create index if not exists idx_meetings_work_item
  on meetings(work_item_id, created_at desc);
