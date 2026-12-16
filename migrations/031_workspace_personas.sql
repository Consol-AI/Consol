-- Project-scoped personas: craft roles with skillsets + requirements that
-- users add to a project and task. The runnable agent still lives under
-- agents/<slug>/ (teammates registry); this table records membership and a
-- snapshot of skills/requirements at attach time.

create table if not exists workspace_personas (
  id text primary key,
  workspace_id text not null references workspace_profiles(id) on delete cascade,
  organization_id text not null references organizations(id) on delete cascade,
  persona_key text not null,
  teammate_slug text not null,
  name text not null,
  role text not null,
  brief text not null default '',
  skills jsonb not null default '[]'::jsonb,
  requirements jsonb not null default '[]'::jsonb,
  added_by text not null,
  added_at timestamptz not null default now(),
  unique (workspace_id, teammate_slug),
  unique (workspace_id, persona_key)
);

create index if not exists idx_workspace_personas_workspace
  on workspace_personas(workspace_id, added_at desc);

create index if not exists idx_workspace_personas_org
  on workspace_personas(organization_id, added_at desc);

create index if not exists idx_workspace_personas_key
  on workspace_personas(persona_key);

-- Tasks requested of a project persona.
create table if not exists persona_tasks (
  id text primary key,
  workspace_persona_id text not null references workspace_personas(id) on delete cascade,
  workspace_id text not null references workspace_profiles(id) on delete cascade,
  organization_id text not null references organizations(id) on delete cascade,
  title text not null,
  brief text not null default '',
  status text not null default 'open',
  requested_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint persona_tasks_status_check
    check (status in ('open', 'in_progress', 'done', 'cancelled'))
);

create index if not exists idx_persona_tasks_persona
  on persona_tasks(workspace_persona_id, created_at desc);

create index if not exists idx_persona_tasks_workspace
  on persona_tasks(workspace_id, status, created_at desc);
