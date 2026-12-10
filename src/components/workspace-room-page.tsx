import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { ContextPictureRail } from "@/components/context-picture-rail";
import { SessionChat } from "@/components/home-chat";
import { requirePageViewer } from "@/lib/auth";
import {
  getOrCreateContextPicture,
  listContextPictureProposals,
} from "@/lib/context-picture";
import {
  buildWorkspaceBrief,
  ensureWorkspace,
  listFlows,
  listMessages,
} from "@/lib/factory";
import { listOpenProposals } from "@/lib/home/overview";
import {
  listKnowledgeProposals,
} from "@/lib/knowledge-proposals";
import {
  getActiveModelRef,
  listConfiguredModelOptions,
} from "@/lib/models";
import { knownRepos, listProposals } from "@/lib/proposals";
import { toProposalFlowOption } from "@/lib/proposals/types";
import { ensureWorkspaceRoom } from "@/lib/sessions";
import { QUICK_START_MAX } from "@/lib/sessions/suggestions";

/**
 * Shared Workspace Room + Context Picture rail. Home quick-start lands here.
 */
export async function WorkspaceRoomPage({
  initialPrompt = null,
}: {
  initialPrompt?: string | null;
}) {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const room = await ensureWorkspaceRoom(org.id);
  const [
    messages,
    proposals,
    knowledgeProposals,
    pictureProposals,
    picture,
    brief,
    openProposals,
    repos,
  ] = await Promise.all([
    listMessages({ sessionId: room.id }),
    listProposals(org.id, { sessionId: room.id }),
    listKnowledgeProposals(org.id, { sessionId: room.id }),
    listContextPictureProposals(org.id, { sessionId: room.id }),
    getOrCreateContextPicture(org.id),
    buildWorkspaceBrief(org.id, 1),
    listOpenProposals({ organizationId: org.id, viewerSub: viewer.sub }),
    knownRepos(),
  ]);

  const prompt = initialPrompt?.trim().slice(0, QUICK_START_MAX) || null;

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--console-line)] px-5 py-2 md:px-8">
          <p className="text-[12px] text-[var(--console-muted)]">
            Shared room · everyone in this workspace can read and write. Forge
            keeps the Context Picture beside you.
          </p>
          <Link
            href="/app/sessions/new"
            className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--console-faint)] hover:text-[var(--console-ink)]"
          >
            Topic deep-work
            <ArrowUpRight className="size-3 text-[var(--console-accent)]" aria-hidden />
          </Link>
        </div>
        <SessionChat
          key={room.id}
          organizationId={org.id}
          orgName={org.name}
          sessionId={room.id}
          title={room.title || "Workspace Room"}
          variant="room"
          initialMessages={messages}
          initialProposals={proposals}
          initialKnowledgeProposals={knowledgeProposals}
          initialPictureProposals={pictureProposals}
          flows={listFlows().map(toProposalFlowOption)}
          knownRepos={repos}
          initialPrompt={prompt}
          status={{
            needsYou: brief.needsYou,
            proposals: openProposals.length,
            agentsWorking: brief.agentsWorking,
            failed: brief.failed,
          }}
          modelOptions={listConfiguredModelOptions()}
          defaultModelRef={getActiveModelRef()}
        />
      </div>
      <ContextPictureRail organizationId={org.id} picture={picture} />
    </div>
  );
}
