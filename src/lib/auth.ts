import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getIdentity, type IdentityRequest } from "../../cursor/identity";
import {
  loginUrl,
  PATHNAME_HEADER,
  resolveViewer,
  type AppViewer,
} from "@/lib/access";
import { safeReturnTo } from "@/lib/google-auth/oidc";
import {
  cookieFromHeader,
  readSessionToken,
  SESSION_COOKIE,
} from "@/lib/google-auth/session";

export type { AppViewer } from "@/lib/access";

/** True when the viewer holds a Consol login session (and can sign out). */
export function hasAppSession(viewer: Pick<AppViewer, "via"> | null | undefined): boolean {
  return viewer?.via === "google" || viewer?.via === "github";
}

async function viewerFor(
  identitySource: IdentityRequest,
  sessionToken: string | undefined,
): Promise<AppViewer | null> {
  const [identity, session] = await Promise.all([
    getIdentity(identitySource),
    readSessionToken(sessionToken),
  ]);
  return resolveViewer(identity, session, process.env);
}

/** Per-request memo so layout + page share one identity lookup. */
export const getViewer = cache(async (): Promise<AppViewer | null> => {
  const [h, jar] = await Promise.all([headers(), cookies()]);
  return viewerFor(h, jar.get(SESSION_COOKIE)?.value);
});

/** Viewer for a Route Handler / proxy request (same rules as `getViewer`). */
export async function getRequestViewer(request: Request): Promise<AppViewer | null> {
  return viewerFor(
    request,
    cookieFromHeader(request.headers.get("cookie"), SESSION_COOKIE),
  );
}

export async function requireViewer(): Promise<AppViewer> {
  const viewer = await getViewer();
  if (!viewer) {
    throw new Error("UNAUTHORIZED");
  }
  return viewer;
}

/**
 * Sends a signed-out visitor to `/login`, returning them to the page they
 * asked for (taken from the header `src/proxy.ts` sets) after sign-in.
 */
export async function redirectToLogin(): Promise<never> {
  const h = await headers();
  redirect(loginUrl(safeReturnTo(h.get(PATHNAME_HEADER))));
}

/** The viewer for an `/app` page; signed-out visitors are sent to login. */
export async function requirePageViewer(): Promise<AppViewer> {
  const viewer = await getViewer();
  if (!viewer) return redirectToLogin();
  return viewer;
}
