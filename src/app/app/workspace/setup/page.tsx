import { WorkspaceSetupWizard } from "@/components/workspace/setup-wizard";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listPacks } from "@/lib/packs/registry";
import {
  listWorkspaceTemplates,
  resolveActiveWorkspace,
} from "@/lib/workspace";

export default async function WorkspaceSetupPage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const profile = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <WorkspaceSetupWizard
        workspaceName={profile.name}
        templates={listWorkspaceTemplates().map((t) => ({
          key: t.key,
          name: t.name,
          blurb: t.blurb,
        }))}
        packs={listPacks().map((p) => ({
          id: p.id,
          outcome: p.outcome,
          summary: p.summary,
        }))}
        initialProposal={
          profile.setupStatus === "proposed" ? profile.proposedMaterials : null
        }
      />
    </div>
  );
}
