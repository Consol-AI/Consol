import { sql } from "@/lib/db";
import { createId } from "@/lib/id";
import type { GoogleProfile } from "@/lib/google-auth/oidc";
import type { SessionUser } from "@/lib/google-auth/session";

export type IdentityRecord = {
  user_sub: string;
  email_at_link: string;
  display_name: string;
};

export type ExistingUser = { user_sub: string; display_name: string; email: string };

/** Persistence used by account resolution; swapped for an in-memory fake in tests. */
export type AccountStore = {
  findIdentity(provider: string, subject: string): Promise<IdentityRecord | null>;
  /** Bumps last_login_at; refreshes the display-only provider login when given. */
  touchIdentity(provider: string, subject: string, login?: string): Promise<void>;
  findUserByEmail(email: string): Promise<ExistingUser | null>;
  insertIdentity(row: {
    userSub: string;
    provider: string;
    subject: string;
    email: string;
    name: string;
    login?: string;
  }): Promise<void>;
};

export type ResolveOutcome = "returning" | "linked" | "created";

/**
 * Maps a verified Google profile to a Consol user:
 * 1. Known (google, sub) → that user.
 * 2. Existing member with the same (verified) email → link and log in.
 * 3. Otherwise → new user `google:<sub>`.
 *
 * Profile name/email are snapshotted at link time and not re-synced.
 */
export async function resolveGoogleAccount(
  profile: GoogleProfile,
  store: AccountStore = sqlAccountStore,
): Promise<{ user: SessionUser; outcome: ResolveOutcome }> {
  const existing = await store.findIdentity("google", profile.sub);
  if (existing) {
    await store.touchIdentity("google", profile.sub);
    return {
      outcome: "returning",
      user: {
        sub: existing.user_sub,
        email: existing.email_at_link || profile.email,
        name: existing.display_name || profile.name || profile.email,
        provider: "google",
      },
    };
  }

  const byEmail = await store.findUserByEmail(profile.email);
  const userSub = byEmail?.user_sub ?? `google:${profile.sub}`;
  const name = byEmail?.display_name || profile.name || profile.email;
  const email = byEmail?.email || profile.email;
  await store.insertIdentity({
    userSub,
    provider: "google",
    subject: profile.sub,
    email: profile.email,
    name,
  });
  // A concurrent first login may have inserted the row first; trust the DB.
  const stored = await store.findIdentity("google", profile.sub);
  return {
    outcome: byEmail ? "linked" : "created",
    user: {
      sub: stored?.user_sub ?? userSub,
      email,
      name,
      provider: "google",
    },
  };
}

export const sqlAccountStore: AccountStore = {
  async findIdentity(provider, subject) {
    const rows = await sql<IdentityRecord>(
      `select user_sub, email_at_link, display_name from user_identities
       where provider = $1 and provider_subject = $2 limit 1`,
      [provider, subject],
    );
    return rows[0] ?? null;
  },
  async touchIdentity(provider, subject, login) {
    await sql(
      `update user_identities
         set last_login_at = now(),
             provider_login = coalesce($3, provider_login)
       where provider = $1 and provider_subject = $2`,
      [provider, subject, login ?? null],
    );
  },
  async findUserByEmail(email) {
    const rows = await sql<{ user_sub: string; display_name: string; email: string }>(
      `select user_sub, display_name, email from memberships
       where lower(email) = lower($1) and email <> ''
       order by created_at asc limit 1`,
      [email],
    );
    return rows[0] ?? null;
  },
  async insertIdentity(row) {
    await sql(
      `insert into user_identities
         (id, user_sub, provider, provider_subject, email_at_link, display_name, provider_login)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (provider, provider_subject) do nothing`,
      [
        createId("uid"),
        row.userSub,
        row.provider,
        row.subject,
        row.email,
        row.name,
        row.login ?? "",
      ],
    );
  },
};
