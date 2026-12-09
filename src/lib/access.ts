/**
 * Who counts as signed in, and what the request gate does about it.
 *
 * Pure functions only (no `next/*` imports) so the same rules are shared by
 * `src/proxy.ts`, `src/lib/auth.ts` and the unit tests.
 */
import type { Identity } from "../../cursor/identity";
import type { SessionUser } from "@/lib/google-auth/session";

export type AppViewer = {
  sub: string;
  email: string;
  name: string;
  kind: "person" | "key";
  demo?: boolean;
  /** How the viewer authenticated; only app sessions ("google" / "github") can sign out. */
  via: "cursor" | "google" | "github" | "demo";
};

export const DEMO_VIEWER: AppViewer = {
  sub: "user:demo",
  email: "demo@consol.app",
  name: "Demo Teammate",
  kind: "person",
  demo: true,
  via: "demo",
};

export type AuthEnv = {
  NODE_ENV?: string;
  CONSOL_DEMO_AUTH?: string;
};

/**
 * Local "no login" mode: only when explicitly opted into with
 * `CONSOL_DEMO_AUTH=1`, and never in a production build.
 * Host markers like `VERCEL` / Railway do **not** enable demo auth.
 */
export function devAuthEnabled(env: AuthEnv): boolean {
  return env.CONSOL_DEMO_AUTH === "1" && env.NODE_ENV !== "production";
}

/**
 * Precedence: a real (gate-signed) Cursor identity, then a Google/GitHub login
 * session, then — only with dev auth enabled — the local simulated Cursor
 * viewer, then the demo teammate. Anything else is signed out.
 */
export function resolveViewer(
  identity: Identity,
  session: SessionUser | null,
  env: AuthEnv,
): AppViewer | null {
  const cursorViewer: AppViewer | null =
    identity.verified && identity.kind === "person"
      ? {
          sub: identity.sub,
          email: identity.email,
          name: identity.name || identity.email || "Teammate",
          kind: identity.kind,
          via: "cursor",
        }
      : null;
  if (cursorViewer && identity.verified && !identity.simulated) {
    return cursorViewer;
  }

  if (session) {
    return {
      sub: session.sub,
      email: session.email,
      name: session.name || session.email || "Teammate",
      kind: "person",
      via: session.provider,
    };
  }

  if (!devAuthEnabled(env)) return null;
  return cursorViewer ?? DEMO_VIEWER;
}

/* ------------------------------------------------------------------ */
/* Request gate                                                        */
/* ------------------------------------------------------------------ */

/** Request header the gate sets so pages can build a `returnTo`. */
export const PATHNAME_HEADER = "x-consol-pathname";

/** Paths reachable without a session (exact match). */
export const PUBLIC_PATHS: readonly string[] = [
  "/",
  "/login",
  "/api/health",
  "/opengraph-image",
];

/** Path prefixes reachable without a session. */
export const PUBLIC_PATH_PREFIXES: readonly string[] = [
  "/api/auth/", // Google/GitHub sign-in start + callback, logout
  // Flow triggers called by other systems. Each handler checks its own bearer
  // token (or signature) and answers every failure with the same 401.
  "/api/triggers/",
  // Discord Interactions — verified with Ed25519, not a Consol session.
  "/api/discord/",
  "/_next/",
];

/**
 * API routes that are browser navigations (not fetches), so a signed-out
 * visitor is sent to the login page instead of getting a bare 401.
 */
export const LOGIN_REDIRECT_API_PATHS: readonly string[] = [
  "/api/connectors/github/oauth/start",
  "/api/connectors/github/oauth/callback",
];

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.includes(pathname)) return true;
  return PUBLIC_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export type GateInput = {
  pathname: string;
  /** Query string including the leading `?`, or "". */
  search: string;
  method: string;
  /** Request carries a `Next-Action` header (server action call). */
  isServerAction: boolean;
  authenticated: boolean;
};

export type GateDecision =
  | { action: "allow" }
  | { action: "redirect"; location: string }
  | { action: "unauthorized" };

export function loginUrl(returnTo: string): string {
  return `/login?returnTo=${encodeURIComponent(returnTo)}`;
}

export function gateDecision(input: GateInput): GateDecision {
  if (input.authenticated || isPublicPath(input.pathname)) {
    return { action: "allow" };
  }
  const method = input.method.toUpperCase();
  const isNavigation = (method === "GET" || method === "HEAD") && !input.isServerAction;
  if (!isNavigation) return { action: "unauthorized" };

  if (isApiPath(input.pathname)) {
    if (LOGIN_REDIRECT_API_PATHS.includes(input.pathname)) {
      // After login, land back on the connector page rather than replaying
      // a half-finished OAuth hop.
      return { action: "redirect", location: loginUrl("/app/connectors/github") };
    }
    return { action: "unauthorized" };
  }

  return { action: "redirect", location: loginUrl(`${input.pathname}${input.search}`) };
}
