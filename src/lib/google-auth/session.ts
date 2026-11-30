import { jwtVerify, SignJWT } from "jose";

/** App session issued after a successful Google or GitHub login. */
export const SESSION_COOKIE = "consol_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days

const SESSION_AUDIENCE = "consol:session";
const DEV_SECRET = "consol-dev-session-secret-change-me";

export type SessionProvider = "google" | "github";
const SESSION_PROVIDERS: readonly SessionProvider[] = ["google", "github"];

function isSessionProvider(value: unknown): value is SessionProvider {
  return SESSION_PROVIDERS.includes(value as SessionProvider);
}

export type SessionUser = {
  sub: string;
  email: string;
  name: string;
  provider: SessionProvider;
};

/**
 * HMAC key for session + OAuth-transaction cookies. Production requires
 * CONSOL_SESSION_SECRET; local dev falls back to a fixed value.
 */
export function sessionSecret(): Uint8Array | null {
  const configured = process.env.CONSOL_SESSION_SECRET?.trim();
  if (configured) return new TextEncoder().encode(configured);
  if (process.env.NODE_ENV === "production") return null;
  return new TextEncoder().encode(DEV_SECRET);
}

function requireSecret(): Uint8Array {
  const secret = sessionSecret();
  if (!secret) {
    throw new Error("CONSOL_SESSION_SECRET is not set");
  }
  return secret;
}

export async function createSessionToken(
  user: SessionUser,
  secret: Uint8Array = requireSecret(),
): Promise<string> {
  return new SignJWT({ email: user.email, name: user.name, provider: user.provider })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.sub)
    .setAudience(SESSION_AUDIENCE)
    .setIssuedAt()
    // Unique per login so a fresh session id is minted every time.
    .setJti(crypto.randomUUID())
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secret);
}

export async function readSessionToken(
  token: string | undefined | null,
  secret: Uint8Array | null = sessionSecret(),
): Promise<SessionUser | null> {
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, secret, {
      audience: SESSION_AUDIENCE,
      algorithms: ["HS256"],
    });
    if (
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.name !== "string" ||
      !isSessionProvider(payload.provider)
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      email: payload.email,
      name: payload.name,
      provider: payload.provider,
    };
  } catch {
    return null;
  }
}

/** Cookie attributes for the session (HttpOnly, Lax for the OAuth redirect). */
export function sessionCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

/** Pulls a cookie value out of a raw `Cookie` header. */
export function cookieFromHeader(
  header: string | null | undefined,
  name: string,
): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      const raw = part.slice(eq + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return undefined;
}
