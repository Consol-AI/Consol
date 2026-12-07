import { NextResponse, type NextRequest } from "next/server";

/** True when the browser reached us over HTTPS (directly or via a proxy). */
export function isSecureRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  return request.nextUrl.protocol === "https:";
}

/**
 * Public origin the browser used to reach us (honours reverse-proxy headers).
 * Use this when building OAuth redirect URIs so they match what Google sees.
 */
export function publicRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  if (!host) return url.origin;
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const proto =
    forwardedProto ||
    (url.protocol === "https:" ? "https" : url.protocol.replace(":", ""));
  return `${proto}://${host}`;
}

export function loginErrorRedirect(
  request: NextRequest,
  error: string,
  returnTo?: string,
): NextResponse {
  const dest = new URL("/login", request.nextUrl.origin);
  dest.searchParams.set("error", error);
  if (returnTo && returnTo !== "/app") dest.searchParams.set("returnTo", returnTo);
  return NextResponse.redirect(dest, 303);
}
