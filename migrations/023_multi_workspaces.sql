-- Multiple workspaces per organization: workspace_profiles gains an id PK
-- (was 1:1 on organization_id). Capability pack activations scope to a
-- workspace so setup/hub state does not bleed across workspaces.

create table if not exists workspace_profiles_v2 (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  name text not null default 'Workspace',
  description text not null default '',
  objectives jsonb not null default '[]'::jsonb,
  template_key text,
  setup_status text not null default 'none',
  proposed_materials jsonb,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspace_profiles_setup_status_check
    check (setup_status in ('none', 'proposed', 'ready'))
);

insert into workspace_profiles_v2 (
  id, organization_id, name, description, objectives, template_key,
  setup_status, proposed_materials, updated_by, created_at, updated_at
)
select
  'wsp_' || organization_id,
  organization_id,
  'Workspace',
  description,
  objectives,
  template_key,
  setup_status,
  proposed_materials,
  updated_by,
  created_at,
  updated_at
from workspace_profiles
on conflict (id) do nothing;

drop table if exists workspace_profiles;
alter table workspace_profiles_v2 rename to workspace_profiles;

create index if not exists idx_workspace_profiles_org
  on workspace_profiles(organization_id, created_at asc);
create index if not exists idx_workspace_profiles_status
  on workspace_profiles(setup_status);

-- Orgs that activated packs before a profile existed still need a workspace.
insert into workspace_profiles (id, organization_id, name, setup_status)
select distinct
  'wsp_' || ocp.organization_id,
  ocp.organization_id,
  'Workspace',
  'none'
from organization_capability_packs ocp
where not exists (
  select 1 from workspace_profiles wp
  where wp.organization_id = ocp.organization_id
)
on conflict (id) do nothing;

create table if not exists organization_capability_packs_v2 (
  organization_id text not null references organizations(id) on delete cascade,
  workspace_id text not null references workspace_profiles(id) on delete cascade,
  pack_id text not null,
  activated_at timestamptz not null default now(),
  activated_by text not null,
  primary key (workspace_id, pack_id)
);

insert into organization_capability_packs_v2 (
  organization_id, workspace_id, pack_id, activated_at, activated_by
)
select
  ocp.organization_id,
  wp.id,
  ocp.pack_id,
  ocp.activated_at,
  ocp.activated_by
from organization_capability_packs ocp
join lateral (
  select id
  from workspace_profiles
  where organization_id = ocp.organization_id
  order by created_at asc, id asc
  limit 1
) wp on true
on conflict (workspace_id, pack_id) do nothing;

drop table if exists organization_capability_packs;
alter table organization_capability_packs_v2 rename to organization_capability_packs;

create index if not exists idx_org_capability_packs_org
  on organization_capability_packs(organization_id, activated_at desc);
create index if not exists idx_org_capability_packs_workspace
  on organization_capability_packs(workspace_id, activated_at desc);
