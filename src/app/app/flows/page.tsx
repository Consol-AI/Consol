import { CustomFlowList } from "@/components/custom-flow-list";
import { FlowCatalog } from "@/components/flow-catalog";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listFlows } from "@/lib/flows";
import { listCustomFlows } from "@/lib/flows/custom";

export default async function FlowsPage() {
  const viewer = await requirePageViewer();

  const org = await ensureWorkspace(viewer);
  const customFlows = await listCustomFlows(org.id);

  return (
    <FlowCatalog flows={listFlows()}>
      <CustomFlowList flows={customFlows} />
    </FlowCatalog>
  );
}
