import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ConnectorStatusCard } from "@/components/connector-status-card";
import { requirePageViewer } from "@/lib/auth";
import { getConnectorConnection } from "@/lib/connectors/connections";
import { deriveHealth } from "@/lib/connectors/health";
import { connectorSupportsWrite } from "@/lib/connectors/lifecycle";
import { getConnector } from "@/lib/connectors/registry";
import { isConnectorSyncing, listConnectorSyncRuns } from "@/lib/connectors/sync";
import { ensureWorkspace } from "@/lib/factory";

/**
 * Generic page for connectors built on the framework. Dedicated pages
 * (github, search-console, …) are static segments and take priority.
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
  const [syncing, runs] = connection
    ? await Promise.all([isConnectorSyncing(connection.id), listConnectorSyncRuns(connection.id, 10)])
    : [false, []];
  const health = deriveHealth(connection, adapter, new Date(), { syncing });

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
        <h1 className="mt-3 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          {adapter.name}
        </h1>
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
        query={query}
      />
    </div>
  );
}
