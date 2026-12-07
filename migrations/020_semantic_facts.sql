-- Semantic facts: named metrics with definitions (the semantic layer) and
-- hydrated values agents treat as authoritative figures.
-- source_kind: manual | static | http
create table if not exists semantic_metrics (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  key text not null,
  name text not null,
  description text not null default '',
  unit text not null default '',
  tags jsonb not null default '[]'::jsonb,
  source_kind text not null,
  source_config jsonb not null default '{}'::jsonb,
  schedule_cron text,
  schedule_timezone text not null default 'UTC',
  enabled boolean not null default true,
  -- Latest successful (or last attempted) value snapshot.
  value jsonb,
  value_text text,
  as_of timestamptz,
  hydrated_at timestamptz,
  hydrated_by text,
  provenance jsonb not null default '{}'::jsonb,
  last_error text not null default '',
  next_run_at timestamptz,
  created_by text not null,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, key)
);

create index if not exists idx_semantic_metrics_org
  on semantic_metrics(organization_id, updated_at desc);

create index if not exists idx_semantic_metrics_due
  on semantic_metrics(next_run_at)
  where enabled and schedule_cron is not null and next_run_at is not null;

-- Short hydrate history for audit / debugging (keep recent rows only in app).
create table if not exists semantic_metric_runs (
  id text primary key,
  metric_id text not null references semantic_metrics(id) on delete cascade,
  status text not null,
  value jsonb,
  value_text text,
  as_of timestamptz,
  error text not null default '',
  provenance jsonb not null default '{}'::jsonb,
  hydrated_by text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_semantic_metric_runs_metric
  on semantic_metric_runs(metric_id, created_at desc);
