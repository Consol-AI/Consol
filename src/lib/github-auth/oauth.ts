import { randomBytes } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { pkceChallenge, safeReturnTo, type FetchLike } from "@/lib/google-auth/oidc";

/**
 * "Sign in with GitHub" (login only). This is a separate OAuth App from the
 * Connectors → GitHub integration (`GITHUB_CLIENT_ID`, `repo` scope): login
 * asks for identity scopes only and never stores the access token.
 */
export const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
export const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
export const GITHUB_API_USER_URL = "https://api.github.com/user";
export const GITHUB_API_EMAILS_URL = "https://api.github.com/user/emails";
export const GITHUB_LOGIN_SCOPES = "read:user user:email";

/** Short-lived cookie that carries state / PKCE verifier across the redirect. */
export const GITHUB_TXN_COOKIE = "consol_github_oauth";
export const GITHUB_TXN_COOKIE_PATH = "/api/auth/github";
export const GITHUB_TXN_TTL_SECONDS = 10 * 60;
const TXN_AUDIENCE = "consol:github-oauth-txn";

const REQUEST_TIMEOUT_MS = 10_000;

export type GithubLoginConfig = {
  clientId: string;
  clientSecret: string;
};

export function githubLoginConfigured(): boolean {
  return Boolean(
    process.env.GITHUB_LOGIN_CLIENT_ID?.trim() &&
      process.env.GITHUB_LOGIN_CLIENT_SECRET?.trim(),
  );
}

export function getGithubLoginConfig(): GithubLoginConfig {
  const clientId = process.env.GITHUB_LOGIN_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GITHUB_LOGIN_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) {
    throw new Error(
      "GitHub sign-in is not configured. Set GITHUB_LOGIN_CLIENT_ID and GITHUB_LOGIN_CLIENT_SECRET.",
    );
  }
  return { clientId, clientSecret };
}

export function githubLoginRedirectUri(origin: string): string {
  const configured = process.env.GITHUB_LOGIN_REDIRECT_URI?.trim();
  if (configured) return configured;
  return `${origin.replace(/\/$/, "")}/api/auth/github/callback`;
}

/* ------------------------------------------------------------------ */
/* Transaction (state + PKCE)                                          */
/* ------------------------------------------------------------------ */

export type GithubTxn = {
  state: string;
  codeVerifier: string;
  returnTo: string;
};

function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function createGithubTxn(returnTo: string): GithubTxn {
  return {
    state: randomToken(),
    codeVerifier: randomToken(48),
    returnTo: safeReturnTo(returnTo),
  };
}

export async function sealGithubTxn(txn: GithubTxn, secret: Uint8Array): Promise<string> {
  return new SignJWT({ ...txn })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(TXN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${GITHUB_TXN_TTL_SECONDS}s`)
    .sign(secret);
}

export async function openGithubTxn(
  sealed: string | undefined | null,
  secret: Uint8Array,
): Promise<GithubTxn | null> {
  if (!sealed) return null;
  try {
    const { payload } = await jwtVerify(sealed, secret, {
      audience: TXN_AUDIENCE,
      algorithms: ["HS256"],
    });
    const { state, codeVerifier, returnTo } = payload;
    if (
      typeof state !== "string" ||
      typeof codeVerifier !== "string" ||
      typeof returnTo !== "string"
    ) {
      return null;
    }
    return { state, codeVerifier, returnTo: safeReturnTo(returnTo) };
  } catch {
    return null;
  }
}

export function buildGithubLoginAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  txn: GithubTxn;
}): string {
  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", GITHUB_LOGIN_SCOPES);
  url.searchParams.set("state", input.txn.state);
  url.searchParams.set("code_challenge", pkceChallenge(input.txn.codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("allow_signup", "true");
  return url.toString();
}

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

export type GithubAuthErrorCode =
  | "github_denied"
  | "github_state"
  | "github_no_email"
  | "github_unavailable"
  | "github_not_configured"
  | "rate_limited";

export class GithubAuthError extends Error {
  constructor(
    /** Stable code surfaced to the login page as `?error=`. */
    readonly code: GithubAuthErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "GithubAuthError";
  }
}

/* ------------------------------------------------------------------ */
/* Token exchange + profile                                            */
/* ------------------------------------------------------------------ */

async function githubFetch(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  what: string,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.name : "network_error";
    throw new GithubAuthError("github_unavailable", `GitHub ${what} request failed (${reason})`);
  }
  if (!response.ok) {
    throw new GithubAuthError("github_unavailable", `GitHub ${what} returned ${response.status}`);
  }
  return response;
}

export async function exchangeGithubLoginCode(input: {
  config: GithubLoginConfig;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  fetchImpl?: FetchLike;
}): Promise<{ accessToken: string }> {
  const body = new URLSearchParams({
    client_id: input.config.clientId,
    client_secret: input.config.clientSecret,
    code: input.code,
    code_verifier: input.codeVerifier,
    redirect_uri: input.redirectUri,
  });
  const response = await githubFetch(
    input.fetchImpl ?? fetch,
    GITHUB_TOKEN_URL,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    },
    "token",
  );
  const json = (await response.json().catch(() => null)) as {
    access_token?: unknown;
    error?: unknown;
  } | null;
  // GitHub reports exchange errors as 200 + `{ error }`.
  if (json && typeof json.error === "string") {
    // Expired / replayed / PKCE-mismatched codes: the attempt is stale, retry.
    if (json.error === "bad_verification_code") {
      throw new GithubAuthError("github_state", "GitHub rejected the authorization code");
    }
    throw new GithubAuthError("github_unavailable", `GitHub token error (${json.error})`);
  }
  if (!json || typeof json.access_token !== "string" || !json.access_token) {
    throw new GithubAuthError("github_unavailable", "GitHub token response had no access_token");
  }
  return { accessToken: json.access_token };
}

export type GithubProfile = {
  /** Stable numeric GitHub user id, as a string. */
  id: string;
  login: string;
  name: string;
  email: string;
  avatarUrl: string;
};

type GithubEmail = { email?: unknown; primary?: unknown; verified?: unknown };

/** Primary verified email, else any verified email, else "". */
export function pickVerifiedEmail(emails: unknown): string {
  if (!Array.isArray(emails)) return "";
  const verified = (emails as GithubEmail[]).filter(
    (e) => e && e.verified === true && typeof e.email === "string" && e.email,
  );
  const primary = verified.find((e) => e.primary === true);
  return String((primary ?? verified[0])?.email ?? "");
}

/**
 * Loads the GitHub user + verified email. The access token is used here and
 * then discarded; it is never persisted or logged.
 */
export async function fetchGithubLoginProfile(input: {
  accessToken: string;
  fetchImpl?: FetchLike;
}): Promise<GithubProfile> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${input.accessToken}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const [userRes, emailsRes] = await Promise.all([
    githubFetch(fetchImpl, GITHUB_API_USER_URL, { headers }, "user"),
    githubFetch(fetchImpl, GITHUB_API_EMAILS_URL, { headers }, "emails"),
  ]);
  const user = (await userRes.json().catch(() => null)) as {
    id?: unknown;
    login?: unknown;
    name?: unknown;
    avatar_url?: unknown;
  } | null;
  const emails = await emailsRes.json().catch(() => null);

  const id =
    typeof user?.id === "number" || typeof user?.id === "string" ? String(user.id) : "";
  if (!id) {
    throw new GithubAuthError("github_unavailable", "GitHub user response had no id");
  }
  const email = pickVerifiedEmail(emails);
  if (!email) {
    throw new GithubAuthError("github_no_email");
  }
  return {
    id,
    login: typeof user?.login === "string" ? user.login : "",
    name: typeof user?.name === "string" ? user.name : "",
    email,
    avatarUrl: typeof user?.avatar_url === "string" ? user.avatar_url : "",
  };
}
