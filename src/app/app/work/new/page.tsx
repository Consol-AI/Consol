import { notFound } from "next/navigation";
import { StartWorkFlowWizard } from "@/components/start-work-flow-wizard";
import { getViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listFlows } from "@/lib/flows";
import { listActiveCustomFlowDefinitions } from "@/lib/flows/custom";

export default async function StartWorkPage({
  searchParams,
}: {
  searchParams: Promise<{ flow?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer) notFound();

  const { flow: flowParam } = await searchParams;
  const org = await ensureWorkspace(viewer);
  const flows = [
    ...(await listActiveCustomFlowDefinitions(org.id)),
    ...listFlows(),
  ];

  return (
    <StartWorkFlowWizard flows={flows} initialFlowKey={flowParam} />
  );
}
