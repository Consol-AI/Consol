-- Capability packs activated per workspace. Pack definitions live in code;
-- this table records which packs an organization has turned on.
create table if not exists organization_capability_packs (
  organization_id text not null references organizations(id) on delete cascade,
  pack_id text not null,
  activated_at timestamptz not null default now(),
  activated_by text not null,
  primary key (organization_id, pack_id)
);

create index if not exists idx_org_capability_packs_org
  on organization_capability_packs(organization_id, activated_at desc);
