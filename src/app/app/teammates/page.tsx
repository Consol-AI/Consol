import { SignInRequired } from "@/components/sign-in-required";
import { TeammateRoster } from "@/components/teammate-roster";
import { getViewer } from "@/lib/auth";
import { listTeammates } from "@/lib/teammates/registry";

export default async function TeammatesPage() {
  const viewer = await getViewer();
  if (!viewer) {
    return <SignInRequired />;
  }

  // Don't probe local agent runtimes during RSC — each probe can hang up to
  // the fetch timeout and blocks the whole navigation. Status refreshes on
  // the teammate chat page (and when starting a turn).
  const teammates = await listTeammates();

  return <TeammateRoster teammates={teammates} />;
}
