import {
  WorkJobsList,
  type WorkView,
} from "@/components/work-jobs-list";
import { requirePageViewer } from "@/lib/auth";
import {
  ensureWorkspace,
  listOrganizationWorkItems,
} from "@/lib/factory";
import { resolveActiveWorkspace } from "@/lib/workspace";

function parseView(raw: string | undefined): WorkView {
  return raw === "board" ? "board" : "list";
}

export default async function WorkPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const viewer = await requirePageViewer();
  const { view: viewParam } = await searchParams;

  const org = await ensureWorkspace(viewer);
  const [items, active] = await Promise.all([
    listOrganizationWorkItems(org.id),
    resolveActiveWorkspace({
      organizationId: org.id,
      actorSub: viewer.sub,
    }),
  ]);

  return (
    <WorkJobsList
      items={items}
      spaceName={active.id ? active.name : org.name}
      view={parseView(viewParam)}
    />
  );
}
