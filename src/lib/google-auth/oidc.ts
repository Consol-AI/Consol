import { createHash, randomBytes } from "node:crypto";
import {
  createRemoteJWKSet,
  jwtVerify,
  SignJWT,
  type JWTVerifyGetKey,
} from "jose";

/** Google OpenID Connect endpoints (from accounts.google.com discovery). */
export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
export const GOOGLE_SCOPES = "openid email profile";

/** Short-lived cookie that carries state / nonce / PKCE verifier across the redirect. */
export const GOOGLE_TXN_COOKIE = "consol_google_oauth";
export const GOOGLE_TXN_TTL_SECONDS = 10 * 60;
const TXN_AUDIENCE = "consol:google-oauth-txn";

const TOKEN_TIMEOUT_MS = 10_000;

export type GoogleOAuthConfig = {
  clientId: string;
  clientSecret: string;
  /** Optional Workspace domain restriction (`hd` claim). */
  allowedHostedDomain?: string;
};

export function googleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}

export function getGoogleOAuthConfig(): GoogleOAuthConfig {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) {
    throw new Error(
      "Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
    );
  }
  const hd = process.env.GOOGLE_ALLOWED_HD?.trim();
  return { clientId, clientSecret, allowedHostedDomain: hd || undefined };
}

export function googleRedirectUri(origin: string): string {
  const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (configured) return configured;
  return `${origin.replace(/\/$/, "")}/api/auth/google/callback`;
}

/* ------------------------------------------------------------------ */
/* Transaction (state + nonce + PKCE)                                  */
/* ------------------------------------------------------------------ */

export type GoogleTxn = {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
};

function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function createGoogleTxn(returnTo: string): GoogleTxn {
  return {
    state: randomToken(),
    nonce: randomToken(),
    codeVerifier: randomToken(48),
    returnTo: safeReturnTo(returnTo),
  };
}

export async function sealGoogleTxn(txn: GoogleTxn, secret: Uint8Array): Promise<string> {
  return new SignJWT({ ...txn })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(TXN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${GOOGLE_TXN_TTL_SECONDS}s`)
    .sign(secret);
}

export async function openGoogleTxn(
  sealed: string | undefined | null,
  secret: Uint8Array,
): Promise<GoogleTxn | null> {
  if (!sealed) return null;
  try {
    const { payload } = await jwtVerify(sealed, secret, {
      audience: TXN_AUDIENCE,
      algorithms: ["HS256"],
    });
    const { state, nonce, codeVerifier, returnTo } = payload;
    if (
      typeof state !== "string" ||
      typeof nonce !== "string" ||
      typeof codeVerifier !== "string" ||
      typeof returnTo !== "string"
    ) {
      return null;
    }
    return { state, nonce, codeVerifier, returnTo: safeReturnTo(returnTo) };
  } catch {
    return null;
  }
}

export function buildGoogleAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  txn: GoogleTxn;
  hostedDomain?: string;
}): string {
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_SCOPES);
  url.searchParams.set("state", input.txn.state);
  url.searchParams.set("nonce", input.txn.nonce);
  url.searchParams.set("code_challenge", pkceChallenge(input.txn.codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  if (input.hostedDomain) url.searchParams.set("hd", input.hostedDomain);
  return url.toString();
}

/* ------------------------------------------------------------------ */
/* Redirect safety                                                     */
/* ------------------------------------------------------------------ */

export const DEFAULT_RETURN_TO = "/app";

/**
 * Only same-origin, absolute-path destinations are honoured. Anything that
 * could resolve to another host (`//evil`, `/\evil`, `https://…`) falls back
 * to the default page.
 */
export function safeReturnTo(value: string | null | undefined): string {
  const raw = value?.trim() ?? "";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return DEFAULT_RETURN_TO;
  }
  // Reject control characters that browsers strip before resolving.
  if (/[\u0000-\u001f\u007f]/.test(raw)) return DEFAULT_RETURN_TO;
  try {
    const base = "https://consol.invalid";
    const resolved = new URL(raw, base);
    if (resolved.origin !== base) return DEFAULT_RETURN_TO;
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return DEFAULT_RETURN_TO;
  }
}

/* ------------------------------------------------------------------ */
/* Token exchange + ID token verification                              */
/* ------------------------------------------------------------------ */

export class GoogleAuthError extends Error {
  constructor(
    /** Stable code surfaced to the login page as `?error=`. */
    readonly code:
      | "access_denied"
      | "invalid_state"
      | "token_exchange_failed"
      | "invalid_id_token"
      | "email_unverified"
      | "domain_not_allowed"
      | "not_configured"
      | "rate_limited",
    message?: string,
  ) {
    super(message ?? code);
    this.name = "GoogleAuthError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function exchangeGoogleCode(input: {
  config: GoogleOAuthConfig;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  fetchImpl?: FetchLike;
}): Promise<{ idToken: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    code_verifier: input.codeVerifier,
    client_id: input.config.clientId,
    client_secret: input.config.clientSecret,
    redirect_uri: input.redirectUri,
  });
  let response: Response;
  try {
    response = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.name : "network_error";
    throw new GoogleAuthError("token_exchange_failed", `Google token request failed (${reason})`);
  }
  if (!response.ok) {
    throw new GoogleAuthError(
      "token_exchange_failed",
      `Google token endpoint returned ${response.status}`,
    );
  }
  const json = (await response.json().catch(() => null)) as { id_token?: unknown } | null;
  if (!json || typeof json.id_token !== "string" || !json.id_token) {
    throw new GoogleAuthError("token_exchange_failed", "Google token response had no id_token");
  }
  // Access / refresh tokens are intentionally discarded: we never call Google APIs.
  return { idToken: json.id_token };
}

let remoteJwks: JWTVerifyGetKey | null = null;
/** Cached Google JWKS (jose handles key rotation + cooldown). */
export function googleJwks(): JWTVerifyGetKey {
  remoteJwks ??= createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));
  return remoteJwks;
}

export type GoogleProfile = {
  sub: string;
  email: string;
  name: string;
  picture: string;
  hostedDomain: string;
};

export async function verifyGoogleIdToken(input: {
  idToken: string;
  clientId: string;
  nonce: string;
  allowedHostedDomain?: string;
  jwks?: JWTVerifyGetKey;
}): Promise<GoogleProfile> {
  let claims: Record<string, unknown>;
  try {
    const { payload } = await jwtVerify(input.idToken, input.jwks ?? googleJwks(), {
      issuer: GOOGLE_ISSUERS,
      audience: input.clientId,
      algorithms: ["RS256"],
      clockTolerance: 30,
      requiredClaims: ["sub", "exp", "iat"],
    });
    claims = payload;
  } catch (error) {
    const reason = error instanceof Error ? (error as { code?: string }).code ?? error.name : "";
    throw new GoogleAuthError("invalid_id_token", `ID token rejected (${reason})`);
  }
  if (claims.nonce !== input.nonce) {
    throw new GoogleAuthError("invalid_id_token", "ID token nonce mismatch");
  }
  const sub = typeof claims.sub === "string" ? claims.sub : "";
  const email = typeof claims.email === "string" ? claims.email : "";
  if (!sub) throw new GoogleAuthError("invalid_id_token", "ID token has no subject");
  if (!email || claims.email_verified !== true) {
    throw new GoogleAuthError("email_unverified");
  }
  const hostedDomain = typeof claims.hd === "string" ? claims.hd : "";
  if (
    input.allowedHostedDomain &&
    hostedDomain.toLowerCase() !== input.allowedHostedDomain.toLowerCase()
  ) {
    throw new GoogleAuthError("domain_not_allowed");
  }
  return {
    sub,
    email,
    name: typeof claims.name === "string" ? claims.name : "",
    picture: typeof claims.picture === "string" ? claims.picture : "",
    hostedDomain,
  };
}
