import { sqlAccountStore, type AccountStore } from "@/lib/google-auth/accounts";
import type { GithubProfile } from "@/lib/github-auth/oauth";
import type { SessionUser } from "@/lib/google-auth/session";

export type GithubResolveOutcome = "returning" | "created";

/**
 * Maps a GitHub profile to a Consol user, matching **only** on the stable
 * numeric GitHub id (logins can be renamed and reused):
 * 1. Known (github, id) → that user; refresh the display-only login.
 * 2. Otherwise → new user `github:<id>`.
 *
 * Unlike Google, there is deliberately no auto-link by email: linking a
 * GitHub identity to an existing account should only happen from an
 * authenticated session, to avoid account takeover via a GitHub email.
 */
export async function resolveGithubAccount(
  profile: GithubProfile,
  store: AccountStore = sqlAccountStore,
): Promise<{ user: SessionUser; outcome: GithubResolveOutcome }> {
  const existing = await store.findIdentity("github", profile.id);
  if (existing) {
    await store.touchIdentity("github", profile.id, profile.login);
    return {
      outcome: "returning",
      user: {
        sub: existing.user_sub,
        email: existing.email_at_link || profile.email,
        name: existing.display_name || profile.name || profile.login || profile.email,
        provider: "github",
      },
    };
  }

  const userSub = `github:${profile.id}`;
  const name = profile.name || profile.login || profile.email;
  await store.insertIdentity({
    userSub,
    provider: "github",
    subject: profile.id,
    email: profile.email,
    name,
    login: profile.login,
  });
  // A concurrent first login may have inserted the row first; trust the DB.
  const stored = await store.findIdentity("github", profile.id);
  return {
    outcome: "created",
    user: {
      sub: stored?.user_sub ?? userSub,
      email: profile.email,
      name,
      provider: "github",
    },
  };
}
