-- Ways to start a flow without the Start-work form: an authenticated API
-- call or a cron schedule. (Manual starts from Work aren't stored here.)
-- flow_key: a built-in template key, or `custom:<flowId>` (no version) for
--   "the flow's active version when the trigger fires".
-- kind: api | schedule
create table if not exists flow_triggers (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  flow_key text not null,
  kind text not null,
  name text not null,
  enabled boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  -- API triggers: SHA-256 of the bearer token (the token is shown once).
  secret_hash text,
  -- Reserved for signed webhooks (encrypted HMAC secret).
  secret_enc text,
  created_by text not null,
  last_fired_at timestamptz,
  next_run_at timestamptz,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_flow_triggers_org_flow
  on flow_triggers(organization_id, flow_key);

-- One row per attempt to fire, for the audit trail and idempotency.
-- status: pending | started | skipped | rejected | failed
-- external_id: Idempotency-Key, or `schedule:<ISO occurrence>`.
create table if not exists flow_trigger_events (
  id text primary key,
  trigger_id text not null references flow_triggers(id) on delete cascade,
  status text not null default 'pending',
  work_item_id text references work_items(id) on delete set null,
  external_id text,
  error text not null default '',
  created_at timestamptz not null default now(),
  unique (trigger_id, external_id)
);

create index if not exists idx_flow_trigger_events_trigger
  on flow_trigger_events(trigger_id, created_at desc);
