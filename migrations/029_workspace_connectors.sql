-- Project-scoped connector attachments. OAuth still lives at the org level;
-- this table records which connectors a workspace wants to use.
create table if not exists workspace_connectors (
  workspace_id text not null references workspace_profiles(id) on delete cascade,
  organization_id text not null references organizations(id) on delete cascade,
  connector_key text not null,
  enabled_by text not null,
  enabled_at timestamptz not null default now(),
  primary key (workspace_id, connector_key)
);

create index if not exists idx_workspace_connectors_org
  on workspace_connectors(organization_id, enabled_at desc);

create index if not exists idx_workspace_connectors_key
  on workspace_connectors(connector_key);
