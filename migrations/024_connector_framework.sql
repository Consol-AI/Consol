-- Standard connector framework (src/lib/connectors).
--
-- `organization_connections.status` keeps its meaning ("credentials present");
-- connector health (connected | stale | error) is derived from the sync
-- columns below by src/lib/connectors/health.ts.
alter table organization_connections
  add column if not exists auth_kind text not null default 'oauth2',
  add column if not exists access_mode text not null default 'read',
  add column if not exists write_enabled_by text,
  add column if not exists write_enabled_at timestamptz,
  add column if not exists config jsonb not null default '{}'::jsonb,
  add column if not exists schedule_cron text,
  add column if not exists schedule_timezone text not null default 'UTC',
  add column if not exists sync_enabled boolean not null default true,
  add column if not exists next_sync_at timestamptz,
  add column if not exists last_sync_at timestamptz,
  add column if not exists last_success_at timestamptz,
  add column if not exists data_through date,
  add column if not exists last_error_code text not null default '',
  add column if not exists last_error text not null default '',
  add column if not exists consecutive_failures int not null default 0;

-- One row per sync attempt (on demand, scheduled, or right after connect).
-- The app keeps the latest 50 per connection.
create table if not exists connector_sync_runs (
  id text primary key,
  connection_id text not null references organization_connections(id) on delete cascade,
  organization_id text not null references organizations(id) on delete cascade,
  connector_key text not null,
  trigger text not null,
  status text not null,
  attempt int not null default 1,
  range_start date,
  range_end date,
  facts_written int not null default 0,
  error_code text not null default '',
  error text not null default '',
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists idx_connector_sync_runs_connection
  on connector_sync_runs(connection_id, started_at desc);

-- At most one running sync per connection.
create unique index if not exists idx_connector_sync_runs_running
  on connector_sync_runs(connection_id)
  where status = 'running';

-- Connector-sourced facts: which connector wrote them and the period covered.
alter table semantic_metrics
  add column if not exists connector_key text,
  add column if not exists connection_id text
    references organization_connections(id) on delete set null,
  add column if not exists period_start date,
  add column if not exists period_end date;

alter table semantic_metric_runs
  add column if not exists connector_key text,
  add column if not exists connection_id text
    references organization_connections(id) on delete set null,
  add column if not exists period_start date,
  add column if not exists period_end date;
