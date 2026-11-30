import { CustomFlowList } from "@/components/custom-flow-list";
import { FlowCatalog } from "@/components/flow-catalog";
import { SignInRequired } from "@/components/sign-in-required";
import { getViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listFlows } from "@/lib/flows";
import { listCustomFlows } from "@/lib/flows/custom";

export default async function FlowsPage() {
  const viewer = await getViewer();
  if (!viewer) {
    return <SignInRequired />;
  }

  const org = await ensureWorkspace(viewer);
  const customFlows = await listCustomFlows(org.id);

  return (
    <FlowCatalog flows={listFlows()}>
      <CustomFlowList flows={customFlows} />
    </FlowCatalog>
  );
}
