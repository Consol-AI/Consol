import { TeammateRoster } from "@/components/teammate-roster";
import { requirePageViewer } from "@/lib/auth";
import { listTeammates } from "@/lib/teammates/registry";

export default async function TeammatesPage() {
  await requirePageViewer();

  // Don't probe local agent runtimes during RSC — each probe can hang up to
  // the fetch timeout and blocks the whole navigation. Status refreshes on
  // the teammate chat page (and when starting a turn).
  const teammates = await listTeammates();

  return <TeammateRoster teammates={teammates} />;
}
