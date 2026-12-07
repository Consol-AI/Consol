-- Workspace profile: what this business is trying to do, and setup state.
-- Capability packs stay in organization_capability_packs; this owns objectives
-- and the setup → confirm → materialize loop.
create table if not exists workspace_profiles (
  organization_id text primary key references organizations(id) on delete cascade,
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

create index if not exists idx_workspace_profiles_status
  on workspace_profiles(setup_status);
