/**
 * "## Data sources" prompt section: per-connector status so Forge can say
 * how fresh synced numbers are ("GSC data is 3 days old"). Only health is
 * included here — never credentials or raw provider text.
 */
import { getConnectorHealth } from "@/lib/connectors/health";
import type { ConnectorHealth } from "@/lib/connectors/types";

function utcMinute(isoTime: string): string {
  return `${isoTime.slice(0, 16).replace("T", " ")} UTC`;
}

export function formatConnectorStatusLine(health: ConnectorHealth): string {
  if (health.state === "not_connected") {
    return `- ${health.name} — not connected (no data from this source).`;
  }
  const parts: string[] = [];
  const sync = health.lastSuccessAt
    ? `last successful sync ${health.ageText} ago (${utcMinute(health.lastSuccessAt)})`
    : "never synced successfully";
  parts.push(`${health.name} — ${health.state}: ${sync}`);
  if (health.dataThrough) parts.push(`data through ${health.dataThrough}`);
  if (health.syncing) parts.push("a sync is running now");
  let line = `- ${parts.join("; ")}.`;
  if (health.error) line += ` Error: ${health.error.message}.`;
  return line;
}

export function formatConnectorStatusContext(healths: ConnectorHealth[]): string {
  if (healths.length === 0) return "";
  return [
    "## Data sources",
    "Status of this workspace's connected data sources. Facts from a source are only as fresh as its last successful sync. Whenever you cite a figure from a source that is stale or in error, say how old the data is (for example \"Search Console data is 3 days old\"). Never claim a source is up to date unless it is listed as connected.",
    "",
    ...healths.map(formatConnectorStatusLine),
  ].join("\n");
}

/** Never throws: a status failure must not fail chat or an agent stage. */
export async function connectorStatusContextFor(
  organizationId: string | null | undefined,
  now = new Date(),
): Promise<string> {
  if (!organizationId) return "";
  try {
    return formatConnectorStatusContext(await getConnectorHealth(organizationId, now));
  } catch (error) {
    console.warn("[connectors] could not load status context", error);
    return "";
  }
}
