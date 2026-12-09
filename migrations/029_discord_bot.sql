-- Map Discord channel+user conversations onto Consol Forge chat sessions.
create table if not exists discord_thread_sessions (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  guild_id text not null default '',
  channel_id text not null,
  discord_user_id text not null,
  session_id text not null references chat_sessions(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, guild_id, channel_id, discord_user_id)
);

create index if not exists idx_discord_thread_sessions_session
  on discord_thread_sessions(session_id);
