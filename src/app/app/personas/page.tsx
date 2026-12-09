import { PersonaRoster } from "@/components/personas/persona-roster";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listWorkspacePersonas } from "@/lib/personas";
import { resolveActiveWorkspace } from "@/lib/workspace";

export default async function PersonasPage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });

  const personas = active.id
    ? await listWorkspacePersonas(active.id)
    : [];

  return (
    <PersonaRoster
      personas={personas}
      projectName={active.name || org.name}
    />
  );
}
