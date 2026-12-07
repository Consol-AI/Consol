import { HomeOverview } from "@/components/home/home-overview";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { getHomeOverview } from "@/lib/home/overview";
import { listPackStatuses } from "@/lib/packs";

/**
 * Home: a workspace overview — what needs the viewer, what agents are doing,
 * recent sessions and recent activity. Capability packs let non-experts start
 * from a business outcome. Chats live in their own sessions; the quick-start
 * box here opens a new one at /app/sessions/new?q=….
 */
export default async function AppHomePage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const [overview, packStatuses] = await Promise.all([
    getHomeOverview({
      organizationId: org.id,
      viewerSub: viewer.sub,
    }),
    listPackStatuses(org.id),
  ]);
  return (
    <HomeOverview
      organizationId={org.id}
      orgName={org.name}
      overview={overview}
      packStatuses={packStatuses}
    />
  );
}
