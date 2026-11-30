import { HomeChat } from "@/components/home-chat";
import { SignInRequired } from "@/components/sign-in-required";
import { getViewer } from "@/lib/auth";
import {
  buildWorkspaceBrief,
  ensureWorkspace,
  listFlows,
  listMessages,
} from "@/lib/factory";
import {
  getActiveModelRef,
  listConfiguredModelOptions,
} from "@/lib/models";
import { knownRepos, listProposals } from "@/lib/proposals";
import { toProposalFlowOption } from "@/lib/proposals/types";

export default async function AppHomePage() {
  const viewer = await getViewer();
  if (!viewer) {
    return <SignInRequired />;
  }

  const org = await ensureWorkspace(viewer);
  const [brief, messages, proposals, repos] = await Promise.all([
    buildWorkspaceBrief(org.id),
    listMessages({ organizationId: org.id }),
    listProposals(org.id),
    knownRepos(),
  ]);

  return (
    <HomeChat
      organizationId={org.id}
      orgName={org.name}
      initialMessages={messages}
      initialProposals={proposals}
      flows={listFlows().map(toProposalFlowOption)}
      knownRepos={repos}
      attention={brief.attention}
      needsYou={brief.needsYou}
      agentsWorking={brief.agentsWorking}
      modelOptions={listConfiguredModelOptions()}
      defaultModelRef={getActiveModelRef()}
    />
  );
}
