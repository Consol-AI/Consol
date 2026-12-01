import { notFound } from "next/navigation";
import { FlowEditor } from "@/components/flow-editor/flow-editor";
import { requirePageViewer } from "@/lib/auth";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import {
  customFlowBaseKey,
  getCustomFlow,
  listCustomFlowVersions,
} from "@/lib/flows/custom";
import { listFlowTriggers } from "@/lib/flows/triggers";
import { hasTextModel } from "@/lib/models";

export default async function EditFlowPage({
  params,
}: {
  params: Promise<{ flowId: string }>;
}) {
  const { flowId } = await params;
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) notFound();

  // Scoped to the viewer's workspace: other workspaces' flows read as missing.
  const [loaded, versions] = await Promise.all([
    getCustomFlow(org.id, flowId),
    listCustomFlowVersions(org.id, flowId),
  ]);
  if (!loaded) notFound();
  const flowKey = customFlowBaseKey(loaded.flow.id);
  const triggers = await listFlowTriggers(org.id, flowKey);

  return (
    <FlowEditor
      flowId={loaded.flow.id}
      flowKey={flowKey}
      triggers={triggers}
      initialName={loaded.flow.name}
      initialDescription={loaded.flow.description}
      initialGraph={loaded.graph}
      initialStatus={loaded.version.status}
      initialSource={loaded.version.source}
      versions={versions}
      hasModel={hasTextModel()}
    />
  );
}
