import { CreateTeammateWizard } from "@/components/create-teammate-wizard";
import { requirePageViewer } from "@/lib/auth";

export default async function NewTeammatePage() {
  await requirePageViewer();

  return <CreateTeammateWizard />;
}
