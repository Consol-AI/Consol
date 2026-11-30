import { NextResponse, type NextRequest } from "next/server";
import { getIdentity } from "../cursor/identity";
import { gateDecision, PATHNAME_HEADER, resolveViewer } from "@/lib/access";
import { readSessionToken, SESSION_COOKIE } from "@/lib/google-auth/session";

/**
 * Request-level login gate for the app and its API. Uses the same viewer
 * rules as pages (`resolveViewer`); pages, route handlers and server actions
 * still check the viewer themselves as a second line of defense.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const [identity, session] = await Promise.all([
    getIdentity(request),
    readSessionToken(request.cookies.get(SESSION_COOKIE)?.value),
  ]);
  const viewer = resolveViewer(identity, session, process.env);

  const decision = gateDecision({
    pathname,
    search,
    method: request.method,
    isServerAction: request.headers.has("next-action"),
    authenticated: viewer !== null,
  });

  if (decision.action === "unauthorized") {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (decision.action === "redirect") {
    return NextResponse.redirect(new URL(decision.location, request.url), 307);
  }

  // Let pages build `returnTo` if they ever need to send the visitor to login.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(PATHNAME_HEADER, `${pathname}${search}`);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ["/app/:path*", "/api/:path*"],
};
