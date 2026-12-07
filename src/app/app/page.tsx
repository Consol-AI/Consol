import { HomeOverview } from "@/components/home/home-overview";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { getHomeOverview } from "@/lib/home/overview";
import { listPackStatuses } from "@/lib/packs";
import { resolveActiveWorkspace } from "@/lib/workspace";

/**
 * Home: workspace overview + capability packs once setup is ready.
 * Until then, Home points at workspace setup (template or describe → confirm).
 */
export default async function AppHomePage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });
  const [overview, packStatuses] = await Promise.all([
    getHomeOverview({
      organizationId: org.id,
      viewerSub: viewer.sub,
    }),
    active.id ? listPackStatuses(org.id, active.id) : Promise.resolve([]),
  ]);
  return (
    <HomeOverview
      organizationId={org.id}
      orgName={org.name}
      overview={overview}
      packStatuses={packStatuses}
      workspaceSetupStatus={active.setupStatus}
      workspaceName={active.name}
    />
  );
}
