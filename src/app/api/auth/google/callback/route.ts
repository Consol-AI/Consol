import { NextResponse, type NextRequest } from "next/server";
import {
  completeGoogleLogin,
  rateLimitGoogleCallback,
} from "@/lib/google-auth/callback";
import { isSecureRequest, loginErrorRedirect } from "@/lib/google-auth/http";
import {
  getGoogleOAuthConfig,
  GOOGLE_TXN_COOKIE,
  googleOAuthConfigured,
  googleRedirectUri,
} from "@/lib/google-auth/oidc";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
  sessionSecret,
} from "@/lib/google-auth/session";

function clientKey(request: NextRequest): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

function logEvent(event: string, detail: Record<string, unknown>) {
  const line = JSON.stringify({ event, ...detail });
  if (event.startsWith("security.") || event.endsWith("_failed")) {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export async function GET(request: NextRequest) {
  if (!rateLimitGoogleCallback(clientKey(request))) {
    logEvent("security.google_oauth_rate_limited", {});
    return loginErrorRedirect(request, "rate_limited");
  }
  const secret = sessionSecret();
  if (!googleOAuthConfigured() || !secret) {
    return loginErrorRedirect(request, "not_configured");
  }

  const result = await completeGoogleLogin({
    params: request.nextUrl.searchParams,
    txnCookie: request.cookies.get(GOOGLE_TXN_COOKIE)?.value,
    config: getGoogleOAuthConfig(),
    redirectUri: googleRedirectUri(request.nextUrl.origin),
    secret,
    log: logEvent,
  });

  const response = result.ok
    ? NextResponse.redirect(new URL(result.returnTo, request.nextUrl.origin), 303)
    : loginErrorRedirect(request, result.error, result.returnTo);

  // The transaction is single-use whatever the outcome.
  response.cookies.set(GOOGLE_TXN_COOKIE, "", {
    path: "/api/auth/google",
    maxAge: 0,
  });
  if (result.ok) {
    // Fresh token (new jti) replaces any prior session → no fixation.
    response.cookies.set(
      SESSION_COOKIE,
      result.sessionToken,
      sessionCookieOptions(isSecureRequest(request)),
    );
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}
