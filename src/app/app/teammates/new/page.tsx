import { CreateTeammateWizard } from "@/components/create-teammate-wizard";
import { SignInRequired } from "@/components/sign-in-required";
import { getViewer } from "@/lib/auth";

export default async function NewTeammatePage() {
  const viewer = await getViewer();
  if (!viewer) {
    return <SignInRequired />;
  }

  return <CreateTeammateWizard />;
}
