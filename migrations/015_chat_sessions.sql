-- Chat sessions: Home chat splits into separate threads ("Sessions" in the UI).
-- Named chat_sessions to avoid clashing with login / teammate runtime sessions.
create table if not exists chat_sessions (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  -- Creator's sub; null = shared with the whole org (e.g. the legacy thread).
  created_by text,
  title text not null default '',
  archived_at timestamptz,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_sessions_recent
  on chat_sessions(organization_id, created_by, last_message_at desc)
  where archived_at is null;

alter table messages
  add column if not exists session_id text references chat_sessions(id) on delete cascade;
alter table work_proposals
  add column if not exists session_id text references chat_sessions(id) on delete cascade;

create index if not exists idx_messages_session
  on messages(session_id, created_at)
  where session_id is not null;

create index if not exists idx_work_proposals_session
  on work_proposals(session_id, created_at)
  where session_id is not null;

-- Backfill: each org's existing Home thread becomes one shared session.
-- Deterministic id so a re-run cannot create a second legacy session.
insert into chat_sessions (id, organization_id, created_by, title, last_message_at, created_at)
select 'ses_legacy_' || substr(md5(m.organization_id), 1, 16),
       m.organization_id,
       null,
       'Earlier conversation',
       max(m.created_at),
       min(m.created_at)
from messages m
where m.organization_id is not null
  and m.process_id is null
  and m.work_item_id is null
  and m.session_id is null
group by m.organization_id
on conflict (id) do nothing;

insert into chat_sessions (id, organization_id, created_by, title, last_message_at, created_at)
select 'ses_legacy_' || substr(md5(p.organization_id), 1, 16),
       p.organization_id,
       null,
       'Earlier conversation',
       max(p.created_at),
       min(p.created_at)
from work_proposals p
where p.session_id is null
group by p.organization_id
on conflict (id) do nothing;

update messages
set session_id = 'ses_legacy_' || substr(md5(organization_id), 1, 16)
where organization_id is not null
  and process_id is null
  and work_item_id is null
  and session_id is null;

update work_proposals
set session_id = 'ses_legacy_' || substr(md5(organization_id), 1, 16)
where session_id is null;
