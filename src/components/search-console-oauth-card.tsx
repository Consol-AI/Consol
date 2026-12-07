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
};

export function SearchConsoleOauthCard({
  oauthAppConfigured,
  connected,
  accountLogin,
  accountAvatarUrl,
  scope,
  error,
  justConnected,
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
            {error === "oauth_not_configured"
              ? "Google OAuth isn't set up for this deployment yet. Ask an administrator to configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, enable the Search Console API, and add the connector callback URI."
              : decodeURIComponent(error)}
          </div>
        ) : null}
        {justConnected ? (
          <div className="rounded-lg bg-[var(--console-accent-soft)] px-3 py-2 text-[12px] text-[var(--console-accent)]">
            Search Console connected
            {accountLogin ? ` as ${accountLogin}` : ""}.
          </div>
        ) : null}

        {!oauthAppConfigured ? (
          <div className="rounded-lg bg-[var(--console-panel)] px-3 py-3 text-[12px] text-[var(--console-muted)]">
            <p className="font-medium text-[var(--console-ink)]">
              Google OAuth isn&apos;t set up for this deployment
            </p>
            <p className="mt-1">
              An administrator needs to create a Google OAuth client (or reuse
              the sign-in client), enable the{" "}
              <strong>Google Search Console API</strong>, and add this callback
              URL:{" "}
              <code className="rounded bg-white px-1 py-0.5 text-[11px]">
                /api/connectors/search-console/oauth/callback
              </code>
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
              className="h-8 rounded-md bg-[var(--console-ink)] text-[12px] text-white hover:bg-[var(--console-accent)]"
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
