import { TeammateRoster } from "@/components/teammate-roster";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listTeammates } from "@/lib/teammates/registry";
import { resolveActiveWorkspace } from "@/lib/workspace";

export default async function TeammatesPage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });

  // Don't probe local agent runtimes during RSC — each probe can hang up to
  // the fetch timeout and blocks the whole navigation. Status refreshes on
  // the teammate chat page (and when starting a turn).
  const teammates = await listTeammates();

  return (
    <TeammateRoster
      teammates={teammates}
      spaceName={active.id ? active.name : org.name}
    />
  );
}
