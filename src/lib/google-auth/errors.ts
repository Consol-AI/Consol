/** User-facing copy for `/login?error=<code>`. Unknown codes get a generic message. */
export const LOGIN_ERROR_COPY: Record<string, string> = {
  access_denied: "Google sign-in was cancelled. You can try again whenever you're ready.",
  invalid_state: "Your sign-in session expired or was invalid. Please try again.",
  token_exchange_failed: "We couldn't reach Google to finish signing in. Please try again.",
  invalid_id_token: "Google's response couldn't be verified. Please try again.",
  email_unverified:
    "Your Google account's email address isn't verified, so it can't be used to sign in.",
  domain_not_allowed: "That Google account isn't part of an allowed organization.",
  not_configured: "Google sign-in isn't configured for this environment.",
  rate_limited: "Too many sign-in attempts. Wait a minute and try again.",
  github_denied: "GitHub sign-in was cancelled. You can try again whenever you're ready.",
  github_state: "Your sign-in attempt expired. Please try again.",
  github_no_email:
    "Your GitHub account has no verified email address. Add one on GitHub and try again.",
  github_unavailable: "GitHub is unavailable right now. Please try again shortly.",
  github_not_configured: "GitHub sign-in isn't configured for this environment.",
};

export function loginErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  return LOGIN_ERROR_COPY[code] ?? "Something went wrong signing you in. Please try again.";
}
