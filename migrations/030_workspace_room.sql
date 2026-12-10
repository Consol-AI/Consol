-- Workspace Room: one org-shared chat where the team talks with Forge.
-- Context Picture: living structured understanding distilled from that talk.
-- Topic sessions (kind = 'topic') inherit the picture; private sessions stay kind = 'session'.

alter table chat_sessions
  add column if not exists kind text not null default 'session';

alter table chat_sessions
  add column if not exists parent_session_id text references chat_sessions(id) on delete set null;

-- room | topic | session
alter table chat_sessions drop constraint if exists chat_sessions_kind_check;
alter table chat_sessions
  add constraint chat_sessions_kind_check
  check (kind in ('room', 'topic', 'session'));

create unique index if not exists idx_chat_sessions_one_room_per_org
  on chat_sessions(organization_id)
  where kind = 'room';

create index if not exists idx_chat_sessions_parent
  on chat_sessions(parent_session_id)
  where parent_session_id is not null;

-- Promote the legacy shared thread to the Workspace Room when present.
update chat_sessions
set kind = 'room',
    title = case
      when title = '' or title = 'Earlier conversation' then 'Workspace Room'
      else title
    end
where created_by is null
  and kind = 'session'
  and id like 'ses_legacy_%';

create table if not exists context_pictures (
  organization_id text primary key references organizations(id) on delete cascade,
  -- Structured sections: goals, decisions, requirements, openQuestions, notes.
  content jsonb not null default '{}'::jsonb,
  revision int not null default 1,
  updated_by text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Forge drafts picture patches; nothing applies until the user confirms.
-- state: proposed | confirmed | dismissed | superseded
create table if not exists context_picture_proposals (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  session_id text references chat_sessions(id) on delete cascade,
  message_id text references messages(id) on delete set null,
  source_message_id text references messages(id) on delete set null,
  -- Patch object: addGoals, addDecisions, addRequirements, addOpenQuestions,
  -- resolveOpenQuestions, setNotes.
  patch jsonb not null default '{}'::jsonb,
  -- Picture revision the patch was drafted against.
  base_revision int not null default 1,
  state text not null default 'proposed',
  created_by text not null,
  confirmed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_context_picture_proposals_session
  on context_picture_proposals(session_id, created_at)
  where session_id is not null;

create index if not exists idx_context_picture_proposals_open
  on context_picture_proposals(organization_id, created_at)
  where state = 'proposed';
