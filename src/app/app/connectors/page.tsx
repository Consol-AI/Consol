import { ConnectorsCatalog } from "@/components/connectors-catalog";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listConnectors } from "@/lib/integrations/catalog";
import { listOrganizationConnections } from "@/lib/integrations/connections";
import {
  localCliConnectedConnectors,
  probeLocalClis,
} from "@/lib/integrations/local-clis";
import { getGithubTokenWithSource } from "@/lib/integrations/local";
import { hasTextModel } from "@/lib/models";

export default async function ConnectorsPage() {
  const viewer = await requirePageViewer();

  const org = await ensureWorkspace(viewer);
  const [connections, localCliProbes, localCliConnectors, githubToken] =
    await Promise.all([
      listOrganizationConnections(org.id),
      probeLocalClis(),
      localCliConnectedConnectors(),
      getGithubTokenWithSource(org.id),
    ]);
  const connectedCounts: Record<string, number> = {};
  for (const row of connections) {
    if (row.status !== "connected") continue;
    connectedCounts[row.provider] = 1;
  }
  if (hasTextModel() || localCliConnectors.models) connectedCounts.models = 1;
  if (localCliConnectors.cursor) connectedCounts.cursor = 1;
  if (githubToken || localCliConnectors.github) connectedCounts.github = 1;

  return (
    <ConnectorsCatalog
      connectors={listConnectors()}
      connectedCounts={connectedCounts}
      localCliConnectors={localCliConnectors}
      localCliProbes={localCliProbes}
    />
  );
}
