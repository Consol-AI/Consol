import { PersonaCatalog } from "@/components/personas/persona-catalog";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import {
  listPersonaDefinitions,
  listWorkspacePersonas,
} from "@/lib/personas";
import { resolveActiveWorkspace } from "@/lib/workspace";

export default async function PersonaCatalogPage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });

  const onProject = active.id
    ? await listWorkspacePersonas(active.id)
    : [];

  return (
    <PersonaCatalog
      catalog={listPersonaDefinitions()}
      onProjectKeys={onProject.map((p) => p.personaKey)}
      projectName={active.name || org.name}
    />
  );
}
