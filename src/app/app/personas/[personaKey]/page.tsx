import { notFound } from "next/navigation";
import { PersonaDetail } from "@/components/personas/persona-detail";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import {
  getPersonaDefinition,
  getWorkspacePersona,
  listPersonaTasks,
} from "@/lib/personas";
import { checkPersonaReadiness } from "@/lib/personas/readiness";
import { resolveActiveWorkspace } from "@/lib/workspace";

export default async function PersonaDetailPage({
  params,
}: {
  params: Promise<{ personaKey: string }>;
}) {
  const viewer = await requirePageViewer();
  const { personaKey } = await params;
  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });

  if (!active.id) notFound();

  const persona = await getWorkspacePersona({
    workspaceId: active.id,
    personaKey,
  });
  if (!persona) notFound();

  const [readiness, tasks] = await Promise.all([
    checkPersonaReadiness(persona),
    listPersonaTasks(persona.id),
  ]);
  const def = getPersonaDefinition(persona.personaKey);

  return (
    <PersonaDetail
      persona={persona}
      readiness={readiness}
      tasks={tasks}
      exampleTasks={def?.exampleTasks ?? []}
      projectName={active.name || org.name}
    />
  );
}
