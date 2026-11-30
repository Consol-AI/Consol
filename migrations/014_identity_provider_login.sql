-- Provider handle (e.g. GitHub username) for display only. Identities are
-- always matched on provider_subject, never on this mutable value.
alter table user_identities add column if not exists provider_login text not null default '';
