import { NextResponse, type NextRequest } from "next/server";
import { rateLimitGoogleCallback } from "@/lib/google-auth/callback";
import { isSecureRequest, loginErrorRedirect } from "@/lib/google-auth/http";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
  sessionSecret,
} from "@/lib/google-auth/session";
import { completeGithubLogin } from "@/lib/github-auth/callback";
import {
  getGithubLoginConfig,
  GITHUB_TXN_COOKIE,
  GITHUB_TXN_COOKIE_PATH,
  githubLoginConfigured,
  githubLoginRedirectUri,
} from "@/lib/github-auth/oauth";

function clientKey(request: NextRequest): string {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";
  // Shared per-instance limiter; prefix keeps GitHub and Google budgets separate.
  return `github:${ip}`;
}

function logEvent(event: string, detail: Record<string, unknown>) {
  const line = JSON.stringify({ event, ...detail });
  if (event.startsWith("security.") || event.endsWith(".failure")) {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export async function GET(request: NextRequest) {
  if (!rateLimitGoogleCallback(clientKey(request))) {
    logEvent("security.github_oauth_rate_limited", {});
    return loginErrorRedirect(request, "rate_limited");
  }
  const secret = sessionSecret();
  if (!githubLoginConfigured() || !secret) {
    return loginErrorRedirect(request, "github_not_configured");
  }

  const result = await completeGithubLogin({
    params: request.nextUrl.searchParams,
    txnCookie: request.cookies.get(GITHUB_TXN_COOKIE)?.value,
    config: getGithubLoginConfig(),
    redirectUri: githubLoginRedirectUri(request.nextUrl.origin),
    secret,
    log: logEvent,
  });

  const response = result.ok
    ? NextResponse.redirect(new URL(result.returnTo, request.nextUrl.origin), 303)
    : loginErrorRedirect(request, result.error, result.returnTo);

  // The transaction is single-use whatever the outcome.
  response.cookies.set(GITHUB_TXN_COOKIE, "", {
    path: GITHUB_TXN_COOKIE_PATH,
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
