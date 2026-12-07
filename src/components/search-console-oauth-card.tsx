"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { disconnectSearchConsoleOauthAction } from "@/app/actions";
import { ConnectorLogo } from "@/components/connector-logo";
import { Button } from "@/components/ui/button";

type Props = {
  oauthAppConfigured: boolean;
  connected: boolean;
  accountLogin?: string;
  accountAvatarUrl?: string;
  scope?: string;
  error?: string | null;
  justConnected?: boolean;
  /** Absolute callback URI Consol sends to Google — must match the OAuth client. */
  redirectUri: string;
};

function errorMessage(error: string, redirectUri: string): string {
  const decoded = decodeURIComponent(error);
  if (error === "oauth_not_configured") {
    return "Google OAuth isn't set up for this deployment yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, enable the Search Console API, and add the callback URI below to the OAuth client.";
  }
  if (
    error === "redirect_uri_mismatch" ||
    decoded.includes("redirect_uri_mismatch")
  ) {
    return `Google rejected the callback URL (redirect_uri_mismatch). In Google Cloud → Credentials → your OAuth client → Authorized redirect URIs, add exactly: ${redirectUri}`;
  }
  return decoded;
}

export function SearchConsoleOauthCard({
  oauthAppConfigured,
  connected,
  accountLogin,
  accountAvatarUrl,
  scope,
  error,
  justConnected,
  redirectUri,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function disconnect() {
    startTransition(async () => {
      await disconnectSearchConsoleOauthAction();
      router.refresh();
    });
  }

  return (
    <section className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
      <div className="border-b border-[var(--console-line)] px-4 py-3">
        <div className="flex items-center gap-2">
          <Search
            className="size-3.5 text-[var(--console-ink)]"
            aria-hidden
          />
          <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">
            Google account
          </h2>
          {connected ? (
            <span className="rounded-md bg-[var(--console-accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--console-accent)]">
              Connected
            </span>
          ) : (
            <span className="rounded-md bg-[var(--console-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--console-muted)]">
              Not connected
            </span>
          )}
        </div>
        <p className="mt-1 text-[12px] text-[var(--console-muted)]">
          Authorize Consol with Google Search Console so growth packs can read
          impressions, clicks, and queries for your verified properties.
        </p>
      </div>

      <div className="space-y-3 px-4 py-4">
        {error ? (
          <div className="rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">
            {errorMessage(error, redirectUri)}
          </div>
        ) : null}
        {justConnected ? (
          <div className="rounded-lg bg-[var(--console-accent-soft)] px-3 py-2 text-[12px] text-[var(--console-accent)]">
            Search Console connected
            {accountLogin ? ` as ${accountLogin}` : ""}.
          </div>
        ) : null}

        {!connected ? (
          <div className="rounded-lg bg-[var(--console-panel)] px-3 py-3 text-[12px] text-[var(--console-muted)]">
            <p className="font-medium text-[var(--console-ink)]">
              {oauthAppConfigured
                ? "Authorized redirect URI"
                : "Google OAuth isn't set up for this deployment"}
            </p>
            <p className="mt-1">
              {oauthAppConfigured ? (
                <>
                  This connector reuses your Google sign-in client, but needs
                  its <em>own</em> callback registered (separate from{" "}
                  <code className="rounded bg-white px-1 py-0.5 text-[11px]">
                    /api/auth/google/callback
                  </code>
                  ). In Google Cloud → APIs &amp; Services → Credentials → your
                  Web client, enable the{" "}
                  <strong>Google Search Console API</strong> and add this exact
                  Authorized redirect URI:
                </>
              ) : (
                <>
                  Set <code className="rounded bg-white px-1 py-0.5 text-[11px]">GOOGLE_CLIENT_ID</code>{" "}
                  and{" "}
                  <code className="rounded bg-white px-1 py-0.5 text-[11px]">GOOGLE_CLIENT_SECRET</code>
                  , enable the <strong>Google Search Console API</strong>, and
                  add this Authorized redirect URI on the OAuth client:
                </>
              )}
            </p>
            <code className="mt-2 block break-all rounded bg-white px-2 py-1.5 text-[11px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)]">
              {redirectUri}
            </code>
            <p className="mt-2 text-[11px] text-[var(--console-faint)]">
              Scheme, host, port, and path must match character-for-character
              (e.g. <code>127.0.0.1</code> ≠ <code>localhost</code>).
            </p>
          </div>
        ) : null}

        {connected ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {accountAvatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={accountAvatarUrl}
                  alt=""
                  className="size-8 rounded-full ring-1 ring-[var(--console-line)]"
                />
              ) : (
                <span className="flex size-8 items-center justify-center rounded-full bg-[var(--console-panel)] text-[11px] font-semibold text-[var(--console-ink)] ring-1 ring-[var(--console-line)]">
                  {(accountLogin ?? "SC").slice(0, 2).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-[var(--console-ink)]">
                  {accountLogin || "Google account"}
                </p>
                <p className="truncate text-[11px] text-[var(--console-faint)]">
                  {scope ? `Scopes: ${scope}` : "OAuth connected"}
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={disconnect}
              className="h-8 rounded-md text-[12px]"
            >
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Disconnect
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!oauthAppConfigured || pending}
              className="h-8 rounded-md bg-[var(--console-ink)] text-[12px] text-white hover:bg-[var(--console-accent)] disabled:opacity-50"
              onClick={() => {
                window.location.href =
                  "/api/connectors/search-console/oauth/start";
              }}
            >
              <ConnectorLogo
                connectorKey="search-console"
                className="size-3.5"
              />
              Connect Search Console
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
