import { getConnector, type ConnectorKey } from "@/lib/integrations/catalog";
import { listOrganizationConnections } from "@/lib/integrations/connections";
import { getGithubTokenWithSource } from "@/lib/integrations/local";
import { localCliConnectedConnectors } from "@/lib/integrations/local-clis";
import { listPacks } from "@/lib/packs/registry";
import { listActivatedPacks } from "@/lib/packs/store";
import type { PackConnectorStatus, PackStatus } from "@/lib/packs/types";

async function connectedProviders(
  organizationId: string,
): Promise<Set<string>> {
  const [connections, localCli, githubToken] = await Promise.all([
    listOrganizationConnections(organizationId),
    localCliConnectedConnectors(),
    getGithubTokenWithSource(organizationId),
  ]);
  const connected = new Set(
    connections
      .filter((row) => row.status === "connected")
      .map((row) => row.provider),
  );
  if (githubToken || localCli.github) connected.add("github");
  if (localCli.cursor) connected.add("cursor");
  if (process.env.CURSOR_API_KEY?.trim()) connected.add("cursor");
  return connected;
}

function connectorStatus(
  key: ConnectorKey,
  connected: Set<string>,
): PackConnectorStatus {
  const def = getConnector(key);
  return {
    key,
    name: def?.name ?? key,
    connected: connected.has(key),
    available: def?.available ?? false,
    href: def?.href ?? "/app/connectors",
  };
}

/** Per-pack activation + connector blocker status for Home / hub. */
export async function listPackStatuses(
  organizationId: string,
  workspaceId: string,
): Promise<PackStatus[]> {
  const [activated, connected] = await Promise.all([
    listActivatedPacks(workspaceId),
    connectedProviders(organizationId),
  ]);
  const activatedMap = new Map(
    activated.map((row) => [row.packId, row] as const),
  );

  return listPacks().map((pack) => {
    const row = activatedMap.get(pack.id);
    const missingConnectors = pack.requiredConnectors
      .map((key) => connectorStatus(key, connected))
      .filter((c) => !c.connected);
    return {
      pack,
      activated: Boolean(row),
      activatedAt: row?.activatedAt ?? null,
      missingConnectors,
      blocked: missingConnectors.length > 0,
    };
  });
}
