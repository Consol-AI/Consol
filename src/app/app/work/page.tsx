import { WorkJobsList } from "@/components/work-jobs-list";
import { requirePageViewer } from "@/lib/auth";
import {
  ensureWorkspace,
  listOrganizationWorkItems,
} from "@/lib/factory";

export default async function WorkPage() {
  const viewer = await requirePageViewer();

  const org = await ensureWorkspace(viewer);
  const items = await listOrganizationWorkItems(org.id);

  return <WorkJobsList items={items} />;
}
