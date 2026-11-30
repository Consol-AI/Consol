import { NextResponse, type NextRequest } from "next/server";

/** True when the browser reached us over HTTPS (directly or via a proxy). */
export function isSecureRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwarded) return forwarded === "https";
  return request.nextUrl.protocol === "https:";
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
