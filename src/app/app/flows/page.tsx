import { CustomFlowList } from "@/components/custom-flow-list";
import { FlowCatalog } from "@/components/flow-catalog";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listFlows } from "@/lib/flows";
import { listCustomFlows } from "@/lib/flows/custom";
import { resolveActiveWorkspace } from "@/lib/workspace";

export default async function FlowsPage() {
  const viewer = await requirePageViewer();

  const org = await ensureWorkspace(viewer);
  const [customFlows, active] = await Promise.all([
    listCustomFlows(org.id),
    resolveActiveWorkspace({
      organizationId: org.id,
      actorSub: viewer.sub,
    }),
  ]);

  return (
    <FlowCatalog
      flows={listFlows()}
      spaceName={active.id ? active.name : org.name}
    >
      <CustomFlowList flows={customFlows} />
    </FlowCatalog>
  );
}
