-- Forge writes to the knowledge base from chat. Like work proposals, Forge
-- only drafts: nothing is written to knowledge_notes until the user confirms.
-- state: proposed | writing | confirmed | dismissed | superseded
create table if not exists knowledge_proposals (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  session_id text references chat_sessions(id) on delete cascade,
  -- Assistant message the block renders under.
  message_id text references messages(id) on delete set null,
  -- User message that asked for the entry.
  source_message_id text references messages(id) on delete set null,
  -- create | update
  action text not null default 'create',
  -- Global knowledge document id (e.g. "notes:kbn_…") for updates.
  target_note_id text,
  -- Target's title when Forge drafted, for the "Update “…”" badge.
  target_title text,
  -- Target's updated_at when Forge drafted; detects edits made since.
  base_updated_at timestamptz,
  title text not null default '',
  body text not null default '',
  tags jsonb not null default '[]'::jsonb,
  work_item_ids jsonb not null default '[]'::jsonb,
  state text not null default 'proposed',
  error text,
  -- Global id of the written document once confirmed.
  note_id text,
  created_by text not null,
  confirmed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_knowledge_proposals_session
  on knowledge_proposals(session_id, created_at)
  where session_id is not null;

-- Who asked for an entry and when (latest request wins on update), plus
-- where it came from, e.g. {"type":"forge-chat","proposal_id":"kbp_…"}.
alter table knowledge_notes add column if not exists requested_by text;
alter table knowledge_notes add column if not exists requested_at timestamptz;
alter table knowledge_notes add column if not exists origin jsonb;

create index if not exists idx_knowledge_notes_origin_proposal
  on knowledge_notes((origin->>'proposal_id'))
  where origin is not null;

-- Notes ↔ work items, queryable in both directions.
create table if not exists knowledge_note_links (
  note_id text not null references knowledge_notes(id) on delete cascade,
  work_item_id text not null references work_items(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (note_id, work_item_id)
);

create index if not exists idx_knowledge_note_links_work_item
  on knowledge_note_links(work_item_id);
