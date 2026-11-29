-- User-created flows: a graph of typed nodes, edited on a canvas or drafted
-- from a description. Every save is a new immutable version.
-- status: draft | active (only active flows can be started from Work)
create table if not exists custom_flows (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  name text not null,
  description text not null default '',
  status text not null default 'draft',
  current_version_id text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by text
);

create index if not exists idx_custom_flows_org
  on custom_flows(organization_id, updated_at);

-- source: manual | ai | ai+edited | restore | template
create table if not exists custom_flow_versions (
  id text primary key,
  flow_id text not null references custom_flows(id) on delete cascade,
  version_number integer not null,
  definition jsonb not null,
  status text not null default 'draft',
  source text not null default 'manual',
  prompt text,
  created_by text not null,
  created_at timestamptz not null default now(),
  unique (flow_id, version_number)
);
