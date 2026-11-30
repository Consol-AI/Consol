import { cache } from "react";
import { cookies, headers } from "next/headers";
import { getIdentity, type Identity } from "../../cursor/identity";
import {
  cookieFromHeader,
  readSessionToken,
  SESSION_COOKIE,
} from "@/lib/google-auth/session";

export type AppViewer = {
  sub: string;
  email: string;
  name: string;
  kind: "person" | "key";
  demo?: boolean;
  /** How the viewer authenticated; only app sessions ("google" / "github") can sign out. */
  via: "cursor" | "google" | "github" | "demo";
};

/** True when the viewer holds a Consol login session (and can sign out). */
export function hasAppSession(viewer: Pick<AppViewer, "via"> | null | undefined): boolean {
  return viewer?.via === "google" || viewer?.via === "github";
}

const DEMO_VIEWER: AppViewer = {
  sub: "user:demo",
  email: "demo@consol.app",
  name: "Demo Teammate",
  kind: "person",
  demo: true,
  via: "demo",
};

/**
 * Precedence: a real (gate-signed) Cursor identity, then a Google/GitHub login
 * session, then the local simulated Cursor viewer, then the demo teammate.
 */
async function resolveViewer(
  identity: Identity,
  sessionToken: string | undefined,
): Promise<AppViewer | null> {
  const cursorViewer =
    identity.verified && identity.kind === "person"
      ? {
          sub: identity.sub,
          email: identity.email,
          name: identity.name || identity.email || "Teammate",
          kind: identity.kind,
          via: "cursor" as const,
        }
      : null;
  if (cursorViewer && identity.verified && !identity.simulated) {
    return cursorViewer;
  }

  const session = await readSessionToken(sessionToken);
  if (session) {
    return {
      sub: session.sub,
      email: session.email,
      name: session.name || session.email || "Teammate",
      kind: "person",
      via: session.provider,
    };
  }

  if (cursorViewer) return cursorViewer;

  // Vercel / public previews have no Cursor identity header. Keep the factory
  // usable with a clearly labeled demo teammate until real auth is wired.
  if (process.env.VERCEL || process.env.CONSOL_DEMO_AUTH === "1") {
    return DEMO_VIEWER;
  }

  return null;
}

/** Per-request memo so layout + page share one identity lookup. */
export const getViewer = cache(async (): Promise<AppViewer | null> => {
  const [h, jar] = await Promise.all([headers(), cookies()]);
  return resolveViewer(await getIdentity(h), jar.get(SESSION_COOKIE)?.value);
});

/** Viewer for a Route Handler request (same rules as `getViewer`). */
export async function getRequestViewer(
  request: Request,
): Promise<{ sub: string; name: string } | null> {
  const viewer = await resolveViewer(
    await getIdentity(request),
    cookieFromHeader(request.headers.get("cookie"), SESSION_COOKIE),
  );
  return viewer ? { sub: viewer.sub, name: viewer.name } : null;
}

export async function requireViewer(): Promise<AppViewer> {
  const viewer = await getViewer();
  if (!viewer) {
    throw new Error("UNAUTHORIZED");
  }
  return viewer;
}
