import { timingSafeEqual } from "node:crypto";
import type { AccountStore } from "@/lib/google-auth/accounts";
import type { FetchLike } from "@/lib/google-auth/oidc";
import { createSessionToken, type SessionUser } from "@/lib/google-auth/session";
import { resolveGithubAccount } from "@/lib/github-auth/accounts";
import {
  exchangeGithubLoginCode,
  fetchGithubLoginProfile,
  GithubAuthError,
  openGithubTxn,
  type GithubAuthErrorCode,
  type GithubLoginConfig,
} from "@/lib/github-auth/oauth";

export type GithubCallbackResult =
  | { ok: true; user: SessionUser; sessionToken: string; returnTo: string }
  | { ok: false; error: GithubAuthErrorCode; returnTo?: string };

function sameString(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Framework-agnostic core of `/api/auth/github/callback`. Validates state,
 * exchanges the code (PKCE), loads the profile + verified email, resolves the
 * account and mints a fresh session token. Never throws; failures map to an
 * error code. Logs carry user ids / reasons only — never codes or tokens.
 */
export async function completeGithubLogin(input: {
  params: URLSearchParams;
  txnCookie: string | undefined;
  config: GithubLoginConfig;
  redirectUri: string;
  secret: Uint8Array;
  fetchImpl?: FetchLike;
  store?: AccountStore;
  log?: (event: string, detail: Record<string, unknown>) => void;
}): Promise<GithubCallbackResult> {
  const log = input.log ?? (() => {});
  const txn = await openGithubTxn(input.txnCookie, input.secret);

  const providerError = input.params.get("error");
  if (providerError) {
    log("auth.github.failure", { reason: "provider_error", error: providerError });
    return { ok: false, error: "github_denied", returnTo: txn?.returnTo };
  }

  const state = input.params.get("state") ?? "";
  const code = input.params.get("code") ?? "";
  if (!txn || !state || !sameString(state, txn.state)) {
    log("security.github_oauth_state_mismatch", {
      hasTxn: Boolean(txn),
      hasState: Boolean(state),
    });
    log("auth.github.failure", { reason: "github_state" });
    return { ok: false, error: "github_state" };
  }
  if (!code) {
    log("auth.github.failure", { reason: "missing_code" });
    return { ok: false, error: "github_state", returnTo: txn.returnTo };
  }

  try {
    const { accessToken } = await exchangeGithubLoginCode({
      config: input.config,
      code,
      codeVerifier: txn.codeVerifier,
      redirectUri: input.redirectUri,
      fetchImpl: input.fetchImpl,
    });
    const profile = await fetchGithubLoginProfile({
      accessToken,
      fetchImpl: input.fetchImpl,
    });
    const { user, outcome } = await resolveGithubAccount(profile, input.store);
    log("auth.github.success", { outcome, userSub: user.sub });
    const sessionToken = await createSessionToken(user, input.secret);
    return { ok: true, user, sessionToken, returnTo: txn.returnTo };
  } catch (error) {
    if (error instanceof GithubAuthError) {
      // Messages never include codes, tokens or secrets.
      log("auth.github.failure", { reason: error.code, message: error.message });
      return { ok: false, error: error.code, returnTo: txn.returnTo };
    }
    log("auth.github.failure", {
      reason: "unexpected",
      message: error instanceof Error ? error.name : "unknown",
    });
    return { ok: false, error: "github_unavailable", returnTo: txn.returnTo };
  }
}
