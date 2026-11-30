import { timingSafeEqual } from "node:crypto";
import type { JWTVerifyGetKey } from "jose";
import {
  resolveGoogleAccount,
  type AccountStore,
} from "@/lib/google-auth/accounts";
import {
  exchangeGoogleCode,
  GoogleAuthError,
  openGoogleTxn,
  verifyGoogleIdToken,
  type FetchLike,
  type GoogleOAuthConfig,
} from "@/lib/google-auth/oidc";
import { createSessionToken, type SessionUser } from "@/lib/google-auth/session";

export type CallbackResult =
  | { ok: true; user: SessionUser; sessionToken: string; returnTo: string }
  | { ok: false; error: GoogleAuthError["code"]; returnTo?: string };

function sameString(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Framework-agnostic core of `/api/auth/google/callback`. Validates state,
 * exchanges the code (PKCE), verifies the ID token, resolves the account and
 * mints a fresh session token. Never throws; failures map to an error code.
 */
export async function completeGoogleLogin(input: {
  params: URLSearchParams;
  txnCookie: string | undefined;
  config: GoogleOAuthConfig;
  redirectUri: string;
  secret: Uint8Array;
  fetchImpl?: FetchLike;
  jwks?: JWTVerifyGetKey;
  store?: AccountStore;
  log?: (event: string, detail: Record<string, unknown>) => void;
}): Promise<CallbackResult> {
  const log = input.log ?? (() => {});
  const txn = await openGoogleTxn(input.txnCookie, input.secret);

  const providerError = input.params.get("error");
  if (providerError) {
    log("google_oauth_provider_error", { error: providerError });
    return { ok: false, error: "access_denied", returnTo: txn?.returnTo };
  }

  const state = input.params.get("state") ?? "";
  const code = input.params.get("code") ?? "";
  if (!txn || !state || !sameString(state, txn.state)) {
    log("security.google_oauth_state_mismatch", {
      hasTxn: Boolean(txn),
      hasState: Boolean(state),
    });
    return { ok: false, error: "invalid_state" };
  }
  if (!code) {
    return { ok: false, error: "invalid_state", returnTo: txn.returnTo };
  }

  try {
    const { idToken } = await exchangeGoogleCode({
      config: input.config,
      code,
      codeVerifier: txn.codeVerifier,
      redirectUri: input.redirectUri,
      fetchImpl: input.fetchImpl,
    });
    const profile = await verifyGoogleIdToken({
      idToken,
      clientId: input.config.clientId,
      nonce: txn.nonce,
      allowedHostedDomain: input.config.allowedHostedDomain,
      jwks: input.jwks,
    });
    const { user, outcome } = await resolveGoogleAccount(profile, input.store);
    log("google_oauth_login", { outcome, userSub: user.sub });
    const sessionToken = await createSessionToken(user, input.secret);
    return { ok: true, user, sessionToken, returnTo: txn.returnTo };
  } catch (error) {
    if (error instanceof GoogleAuthError) {
      // Messages never include codes, tokens or secrets.
      log("google_oauth_failed", { code: error.code, message: error.message });
      return { ok: false, error: error.code, returnTo: txn.returnTo };
    }
    log("google_oauth_failed", {
      code: "unexpected",
      message: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, error: "token_exchange_failed", returnTo: txn.returnTo };
  }
}

/* ------------------------------------------------------------------ */
/* Minimal in-memory rate limiter (per instance)                       */
/* ------------------------------------------------------------------ */

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const hits = new Map<string, { count: number; resetAt: number }>();

export function rateLimitGoogleCallback(key: string, now = Date.now()): boolean {
  if (hits.size > 10_000) {
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_PER_WINDOW;
}
