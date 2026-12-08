-- Dynamic flow strategies: the steps of a flow tailored to one brief before
-- it starts. Each strategy is immutable and runs as its own process
-- (template key `strategy:<id>`), like custom flow versions.
-- status: proposed | approved | fallback | started | discarded
create table if not exists flow_strategies (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  base_flow_key text not null,
  base_flow_name text not null default '',
  base_inputs jsonb not null default '[]'::jsonb,
  inputs jsonb not null default '{}'::jsonb,
  base_graph jsonb not null,
  graph jsonb,
  rationale text not null default '',
  issues jsonb not null default '[]'::jsonb,
  review_required boolean not null default false,
  status text not null default 'proposed',
  fallback_reason text,
  work_item_id text,
  model text,
  created_by text not null,
  decided_by text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create index if not exists idx_flow_strategies_org
  on flow_strategies(organization_id, created_at);

create index if not exists idx_flow_strategies_work_item
  on flow_strategies(work_item_id);
