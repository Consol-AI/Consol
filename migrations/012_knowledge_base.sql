-- Workspace knowledge base: markdown notes agents can search and read.
-- Notes are the first knowledge source; future connectors (Notion, Drive,
-- GitHub…) plug in behind the same Source interface in src/lib/knowledge.
create table if not exists knowledge_notes (
  id text primary key,
  organization_id text not null references organizations(id) on delete cascade,
  title text not null,
  body text not null default '',
  tags jsonb not null default '[]'::jsonb,
  created_by text not null,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_knowledge_notes_org
  on knowledge_notes(organization_id, updated_at);
