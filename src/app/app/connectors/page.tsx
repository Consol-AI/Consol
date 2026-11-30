import { ConnectorsCatalog } from "@/components/connectors-catalog";
import { SignInRequired } from "@/components/sign-in-required";
import { getViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listConnectors } from "@/lib/integrations/catalog";
import { listOrganizationConnections } from "@/lib/integrations/connections";
import { hasTextModel } from "@/lib/models";

export default async function ConnectorsPage() {
  const viewer = await getViewer();
  if (!viewer) {
    return <SignInRequired />;
  }

  const org = await ensureWorkspace(viewer);
  const connections = await listOrganizationConnections(org.id);
  const connectedCounts: Record<string, number> = {};
  for (const row of connections) {
    if (row.status !== "connected") continue;
    connectedCounts[row.provider] = 1;
  }
  if (hasTextModel()) connectedCounts.models = 1;

  return (
    <ConnectorsCatalog
      connectors={listConnectors()}
      connectedCounts={connectedCounts}
    />
  );
}
