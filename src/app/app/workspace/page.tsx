import { redirect } from "next/navigation";
import { WorkspaceHub } from "@/components/workspace/workspace-hub";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listPackStatuses } from "@/lib/packs";
import { getWorkspaceProfile } from "@/lib/workspace";

export default async function WorkspacePage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const profile = await getWorkspaceProfile(org.id);

  if (profile.setupStatus !== "ready") {
    redirect("/app/workspace/setup");
  }

  const packStatuses = await listPackStatuses(org.id);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <WorkspaceHub
        orgName={org.name}
        profile={profile}
        packStatuses={packStatuses}
      />
    </div>
  );
}
