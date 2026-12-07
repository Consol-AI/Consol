import { HomeOverview } from "@/components/home/home-overview";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { getHomeOverview } from "@/lib/home/overview";
import { listPackStatuses } from "@/lib/packs";
import { getWorkspaceProfile } from "@/lib/workspace";

/**
 * Home: workspace overview + capability packs once setup is ready.
 * Until then, Home points at workspace setup (template or describe → confirm).
 */
export default async function AppHomePage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const [overview, packStatuses, profile] = await Promise.all([
    getHomeOverview({
      organizationId: org.id,
      viewerSub: viewer.sub,
    }),
    listPackStatuses(org.id),
    getWorkspaceProfile(org.id),
  ]);
  return (
    <HomeOverview
      organizationId={org.id}
      orgName={org.name}
      overview={overview}
      packStatuses={packStatuses}
      workspaceSetupStatus={profile.setupStatus}
    />
  );
}
