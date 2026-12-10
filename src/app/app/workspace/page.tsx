import { redirect } from "next/navigation";
import { WorkspaceHub } from "@/components/workspace/workspace-hub";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listPackStatuses } from "@/lib/packs";
import { listActivatedPacks } from "@/lib/packs/store";
import { listTargetsWithProgress } from "@/lib/targets";
import {
  listWorkspaceConnectors,
  recommendAgentsForPacks,
  recommendConnectorsForPacks,
  resolveActiveWorkspace,
} from "@/lib/workspace";

export default async function WorkspacePage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });

  if (active.setupStatus !== "ready") {
    redirect("/app/workspace/setup");
  }

  const [packStatuses, targets, projectConnectors, activated] =
    await Promise.all([
      listPackStatuses(org.id, active.id),
      listTargetsWithProgress(active.id),
      listWorkspaceConnectors(active.id),
      listActivatedPacks(active.id),
    ]);

  const packIds = activated.map((row) => row.packId);
  const recommendedAgents = recommendAgentsForPacks(packIds);
  const recommendedConnectors = recommendConnectorsForPacks(packIds);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <WorkspaceHub
        orgName={org.name}
        profile={active}
        packStatuses={packStatuses}
        targets={targets}
        projectConnectors={projectConnectors}
        recommendedAgents={recommendedAgents}
        recommendedConnectors={recommendedConnectors}
      />
    </div>
  );
}
