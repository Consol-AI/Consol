import { notFound } from "next/navigation";
import { SessionChat } from "@/components/home-chat";
import { SignInRequired } from "@/components/sign-in-required";
import { getViewer } from "@/lib/auth";
import {
  buildWorkspaceBrief,
  ensureWorkspace,
  getOrganization,
  listFlows,
  listMessages,
  type Message,
} from "@/lib/factory";
import {
  getActiveModelRef,
  listConfiguredModelOptions,
} from "@/lib/models";
import {
  listKnowledgeProposals,
  type KnowledgeProposalView,
} from "@/lib/knowledge-proposals";
import { knownRepos, listProposals } from "@/lib/proposals";
import {
  toProposalFlowOption,
  type WorkProposalView,
} from "@/lib/proposals/types";
import { assertSessionAccess, UNTITLED_SESSION } from "@/lib/sessions";

/**
 * Server shell for a Home chat session. `sessionId: null` renders the empty
 * "new session" composer; nothing is stored until the first message.
 */
export async function SessionChatPage({
  sessionId,
}: {
  sessionId: string | null;
}) {
  const viewer = await getViewer();
  if (!viewer) return <SignInRequired />;

  let organizationId: string;
  let orgName: string;
  let title = UNTITLED_SESSION;
  let messages: Message[] = [];
  let proposals: WorkProposalView[] = [];
  let knowledgeProposals: KnowledgeProposalView[] = [];

  if (sessionId) {
    const access = await assertSessionAccess(sessionId, viewer.sub);
    if (!access.ok && access.status === 404) notFound();
    if (!access.ok) {
      return (
        <div className="mx-auto w-full max-w-[560px] px-5 py-16 text-center">
          <p className="text-[14px] font-medium text-[var(--console-ink)]">
            You don&apos;t have access to this session
          </p>
          <p className="mt-1 text-[12px] text-[var(--console-muted)]">
            It belongs to a workspace you&apos;re not a member of.
          </p>
        </div>
      );
    }
    const { session } = access;
    organizationId = session.organization_id;
    title = session.title || UNTITLED_SESSION;
    [messages, proposals, knowledgeProposals] = await Promise.all([
      listMessages({ sessionId: session.id }),
      listProposals(session.organization_id, { sessionId: session.id }),
      listKnowledgeProposals(session.organization_id, { sessionId: session.id }),
    ]);
    const org = await getOrganization(organizationId);
    orgName = org?.name ?? "";
  } else {
    const org = await ensureWorkspace(viewer);
    organizationId = org.id;
    orgName = org.name;
  }

  const [brief, repos] = await Promise.all([
    buildWorkspaceBrief(organizationId),
    knownRepos(),
  ]);

  return (
    <SessionChat
      key={sessionId ?? "new"}
      organizationId={organizationId}
      orgName={orgName}
      sessionId={sessionId}
      title={title}
      initialMessages={messages}
      initialProposals={proposals}
      initialKnowledgeProposals={knowledgeProposals}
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
