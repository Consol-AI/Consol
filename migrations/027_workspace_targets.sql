-- Measurable targets: desired Fact thresholds a workspace continuously
-- works toward. Objectives are proposed/refreshed against a target.
create table if not exists workspace_targets (
  id text primary key,
  workspace_id text not null references workspace_profiles(id) on delete cascade,
  organization_id text not null references organizations(id) on delete cascade,
  title text not null,
  description text not null default '',
  metric_id text references semantic_metrics(id) on delete set null,
  metric_key text not null default '',
  comparator text not null default 'gte',
  target_value jsonb not null,
  target_value_text text not null default '',
  deadline date,
  status text not null default 'active',
  proposed_objectives jsonb,
  proposed_rationale text not null default '',
  linked_objective_ids jsonb not null default '[]'::jsonb,
  created_by text not null,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_targets_comparator_check
    check (comparator in ('gte', 'lte', 'eq')),
  constraint workspace_targets_status_check
    check (status in ('active', 'achieved', 'paused', 'archived'))
);

create index if not exists idx_workspace_targets_workspace
  on workspace_targets(workspace_id, status, updated_at desc);

create index if not exists idx_workspace_targets_org
  on workspace_targets(organization_id, updated_at desc);

create index if not exists idx_workspace_targets_metric
  on workspace_targets(metric_id)
  where metric_id is not null;
