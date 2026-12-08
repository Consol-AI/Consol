import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ConnectorLogoTile } from "@/components/connector-logo";
import {
  ConnectorStatusCard,
  type ConnectorSettingsState,
} from "@/components/connector-status-card";
import { requirePageViewer } from "@/lib/auth";
import { getConnectorConnection } from "@/lib/connectors/connections";
import { deriveHealth } from "@/lib/connectors/health";
import { connectorSupportsWrite, getConnectorSettings } from "@/lib/connectors/lifecycle";
import { getConnector } from "@/lib/connectors/registry";
import { isConnectorSyncing, listConnectorSyncRuns } from "@/lib/connectors/sync";
import { ensureWorkspace } from "@/lib/factory";
import type { ConnectorKey } from "@/lib/integrations/catalog";

/**
 * Generic page for connectors built on the framework (including Google
 * Search Console). Dedicated pages (github, …) are static segments and take
 * priority.
 */
export default async function ConnectorPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{
    error?: string;
    connected?: string;
    synced?: string;
    saved?: string;
    warning?: string;
  }>;
}) {
  const viewer = await requirePageViewer();
  const { key } = await params;
  const adapter = getConnector(key);
  if (!adapter) notFound();

  const org = await ensureWorkspace(viewer);
  const query = await searchParams;
  const connection = await getConnectorConnection(org.id, adapter.key);
  const [syncing, runs, settingsResult] = connection
    ? await Promise.all([
        isConnectorSyncing(connection.id),
        listConnectorSyncRuns(connection.id, 10),
        getConnectorSettings(org.id, adapter.key),
      ])
    : [false, [], null];
  const health = deriveHealth(connection, adapter, new Date(), { syncing });
  const settings: ConnectorSettingsState = settingsResult
    ? settingsResult.ok
      ? { ok: true, fields: settingsResult.fields }
      : { ok: false, error: settingsResult.error }
    : null;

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
          <ConnectorLogoTile connectorKey={adapter.key as ConnectorKey} size="lg" />
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            {adapter.name}
          </h1>
        </div>
        {adapter.description ? (
          <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
            {adapter.description}
          </p>
        ) : null}
      </div>
      <ConnectorStatusCard
        health={health}
        apiKeyLabel={adapter.auth.kind === "api_key" ? adapter.auth.label : undefined}
        apiKeyHelp={adapter.auth.kind === "api_key" ? adapter.auth.help : undefined}
        writeScopes={adapter.auth.kind === "oauth2" ? (adapter.auth.scopes.write ?? []) : []}
        supportsWrite={connectorSupportsWrite(adapter)}
        runs={runs}
        timezone={connection?.scheduleTimezone ?? adapter.defaults.scheduleTimezone ?? "UTC"}
        settings={settings}
        query={query}
      />
    </div>
  );
}
