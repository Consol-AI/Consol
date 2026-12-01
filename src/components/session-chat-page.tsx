import { notFound } from "next/navigation";
import { SessionChat } from "@/components/home-chat";
import { requirePageViewer } from "@/lib/auth";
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
import { listOpenProposals } from "@/lib/home/overview";
import { assertSessionAccess, UNTITLED_SESSION } from "@/lib/sessions";

/**
 * Server shell for a Home chat session. `sessionId: null` renders the empty
 * "new session" composer; nothing is stored until the first message.
 */
export async function SessionChatPage({
  sessionId,
  initialPrompt = null,
}: {
  sessionId: string | null;
  /** New sessions only: sent once as the first message (Home quick start). */
  initialPrompt?: string | null;
}) {
  const viewer = await requirePageViewer();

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

  // Header counts: same buckets and proposal rule as Home.
  const [brief, openProposals, repos] = await Promise.all([
    buildWorkspaceBrief(organizationId, 1),
    listOpenProposals({ organizationId, viewerSub: viewer.sub }),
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
      initialPrompt={sessionId ? null : initialPrompt}
      status={{
        needsYou: brief.needsYou,
        proposals: openProposals.length,
        agentsWorking: brief.agentsWorking,
        failed: brief.failed,
      }}
      modelOptions={listConfiguredModelOptions()}
      defaultModelRef={getActiveModelRef()}
    />
  );
}
