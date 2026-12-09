import { sql } from "@/lib/db";
import {
  getConnector,
  type ConnectorKey,
} from "@/lib/integrations/catalog";
import {
  recommendConnectorsForPacks,
  type RecommendedConnector,
} from "@/lib/workspace/recommendations";

export type WorkspaceConnector = {
  key: ConnectorKey;
  name: string;
  description: string;
  href: string;
  enabledAt: string;
  enabledBy: string;
};

type Row = {
  connector_key: string;
  enabled_by: string;
  enabled_at: string | Date;
};

function toRow(row: Row): WorkspaceConnector | null {
  const key = row.connector_key as ConnectorKey;
  const def = getConnector(key);
  if (!def) return null;
  return {
    key,
    name: def.name,
    description: def.description,
    href: def.href,
    enabledAt: new Date(row.enabled_at).toISOString(),
    enabledBy: row.enabled_by,
  };
}

export async function listWorkspaceConnectors(
  workspaceId: string,
): Promise<WorkspaceConnector[]> {
  const rows = await sql<Row>(
    `select connector_key, enabled_by, enabled_at
       from workspace_connectors
      where workspace_id = $1
      order by enabled_at asc`,
    [workspaceId],
  );
  return rows.map(toRow).filter((r): r is WorkspaceConnector => Boolean(r));
}

export async function enableWorkspaceConnector(input: {
  workspaceId: string;
  organizationId: string;
  connectorKey: string;
  actorSub: string;
}): Promise<WorkspaceConnector | null> {
  const def = getConnector(input.connectorKey as ConnectorKey);
  if (!def) return null;

  await sql(
    `insert into workspace_connectors (
       workspace_id, organization_id, connector_key, enabled_by
     ) values ($1, $2, $3, $4)
     on conflict (workspace_id, connector_key) do nothing`,
    [input.workspaceId, input.organizationId, def.key, input.actorSub],
  );

  const rows = await sql<Row>(
    `select connector_key, enabled_by, enabled_at
       from workspace_connectors
      where workspace_id = $1
        and connector_key = $2
      limit 1`,
    [input.workspaceId, def.key],
  );
  return rows[0] ? toRow(rows[0]) : null;
}

export async function disableWorkspaceConnector(input: {
  workspaceId: string;
  connectorKey: string;
}): Promise<void> {
  await sql(
    `delete from workspace_connectors
      where workspace_id = $1
        and connector_key = $2`,
    [input.workspaceId, input.connectorKey],
  );
}

/** Attach recommended connectors for selected packs (idempotent). */
export async function enableRecommendedConnectors(input: {
  workspaceId: string;
  organizationId: string;
  actorSub: string;
  packIds: string[];
}): Promise<RecommendedConnector[]> {
  const recommended = recommendConnectorsForPacks(input.packIds);
  for (const item of recommended) {
    await enableWorkspaceConnector({
      workspaceId: input.workspaceId,
      organizationId: input.organizationId,
      connectorKey: item.key,
      actorSub: input.actorSub,
    });
  }
  return recommended;
}
