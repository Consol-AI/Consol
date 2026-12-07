import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft } from "lucide-react";
import { ConnectorLogoTile } from "@/components/connector-logo";
import { SearchConsoleOauthCard } from "@/components/search-console-oauth-card";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { getPublicOrganizationConnection } from "@/lib/integrations/connections";
import { listSearchConsoleSites } from "@/lib/integrations/search-console/client";
import { getSearchConsoleAccessToken } from "@/lib/integrations/search-console/credentials";
import {
  defaultSearchConsoleRedirectUri,
  SEARCH_CONSOLE_PROVIDER,
  searchConsoleOAuthConfigured,
} from "@/lib/integrations/search-console/oauth";

function originFromHeaders(headerStore: Headers): string {
  const host =
    headerStore.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    headerStore.get("host")?.trim();
  if (!host) return "http://127.0.0.1:43123";
  const proto =
    headerStore.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (host.includes("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

export default async function SearchConsoleConnectorPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    connected?: string;
  }>;
}) {
  const viewer = await requirePageViewer();
  const { error, connected: connectedParam } = await searchParams;
  const headerStore = await headers();
  const redirectUri = defaultSearchConsoleRedirectUri(
    originFromHeaders(headerStore),
  );

  const org = await ensureWorkspace(viewer);
  const oauthConnection = await getPublicOrganizationConnection(
    org.id,
    SEARCH_CONSOLE_PROVIDER,
  );
  const oauthConnected =
    oauthConnection?.status === "connected" &&
    Boolean(oauthConnection.account_login);

  let sites: { siteUrl: string; permissionLevel: string }[] = [];
  let sitesError: string | null = null;
  if (oauthConnected) {
    try {
      const token = await getSearchConsoleAccessToken(org.id);
      if (token) {
        sites = await listSearchConsoleSites(token);
      }
    } catch (err) {
      sitesError =
        err instanceof Error ? err.message : "Could not load properties";
    }
  }

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 px-5 py-6 md:px-8 md:py-8">
      <div>
        <Link
          href="/app/connectors"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
        >
          <ArrowLeft className="size-3" />
          Connectors
        </Link>
        <div className="mt-3 flex items-center gap-3">
          <ConnectorLogoTile connectorKey="search-console" size="lg" />
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            Google Search Console
          </h1>
        </div>
        <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
          Read search impressions, clicks, and queries for verified properties.
          Growth packs use this for measurement — never invent GSC numbers.
        </p>
      </div>

      <SearchConsoleOauthCard
        oauthAppConfigured={searchConsoleOAuthConfigured()}
        connected={oauthConnected}
        accountLogin={oauthConnection?.account_login}
        accountAvatarUrl={oauthConnection?.account_avatar_url}
        scope={oauthConnection?.scope}
        error={error ?? null}
        justConnected={connectedParam === "1"}
        redirectUri={redirectUri}
      />

      {oauthConnected ? (
        <section className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
          <div className="border-b border-[var(--console-line)] px-4 py-3">
            <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">
              Verified properties
            </h2>
            <p className="mt-1 text-[12px] text-[var(--console-muted)]">
              Properties this Google account can read in Search Console.
            </p>
          </div>
          <div className="px-4 py-4">
            {sitesError ? (
              <p className="text-[12px] text-red-700">{sitesError}</p>
            ) : sites.length === 0 ? (
              <p className="text-[12px] text-[var(--console-muted)]">
                No properties found. Verify a site in Google Search Console,
                then reconnect if needed.
              </p>
            ) : (
              <ul className="space-y-2">
                {sites.map((site) => (
                  <li
                    key={site.siteUrl}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--console-panel)] px-3 py-2 text-[12px]"
                  >
                    <span className="min-w-0 break-all font-medium text-[var(--console-ink)]">
                      {site.siteUrl}
                    </span>
                    <span className="shrink-0 text-[var(--console-faint)]">
                      {site.permissionLevel}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
