-- External login identities (Google first). Maps a provider subject to the
-- Consol user_sub used by memberships / created_by columns.
create table if not exists user_identities (
  id text primary key,
  user_sub text not null,
  provider text not null,
  provider_subject text not null,
  email_at_link text not null default '',
  display_name text not null default '',
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now(),
  unique (provider, provider_subject)
);

create index if not exists idx_user_identities_user on user_identities(user_sub);
create index if not exists idx_memberships_email on memberships(lower(email));
