import {
  buildForgeSystemPrompt,
  formatWorkspaceBriefForPrompt,
  mockAssistantReply,
} from "@/lib/ai";
import { getRequestViewer } from "@/lib/auth";
import {
  contextPicturePromptFor,
  createContextPictureProposal,
  getOrCreateContextPicture,
} from "@/lib/context-picture";
import {
  inferContextPicturePatch,
  mightUpdateContextPicture,
} from "@/lib/context-picture/infer";
import { getFlow, listFlows } from "@/lib/flows";
import { knowledgeContextFor } from "@/lib/knowledge";
import {
  createKnowledgeProposal,
  gatherKnowledgeContext,
} from "@/lib/knowledge-proposals";
import {
  inferKnowledgeProposal,
  mightRequestKnowledgeWrite,
} from "@/lib/knowledge-proposals/infer";
import { getTextModel } from "@/lib/models";
import {
  addMessage,
  assertOrgAccess,
  assertProcessAccess,
  buildWorkspaceBrief,
  getProcess,
  getWorkItem,
  listMessages,
  listStages,
  type Message,
} from "@/lib/factory";
import type { ChatTurn } from "@/lib/models/types";
import { createProposal, knownRepos } from "@/lib/proposals";
import { inferWorkProposal } from "@/lib/proposals/infer";
import { REPO_INPUT_KEY } from "@/lib/proposals/types";
import {
  archiveChatSession,
  assertSessionAccess,
  createChatSession,
  deriveTitle,
  ensureWorkspaceRoom,
  toChatTurns,
} from "@/lib/sessions";

export const runtime = "nodejs";

/** Session turns (including the new message) sent to the model. */
const HISTORY_TURNS = 12;

type ChatBody = {
  message?: string;
  processId?: string;
  workItemId?: string;
  organizationId?: string;
  /** Home chat session; omitted on the first message of a new session. */
  sessionId?: string;
  /** Optional model ref override ("gateway:anthropic/claude-sonnet-4.5", etc.). */
  model?: string;
  /** When true, never reply with a work proposal. */
  skipProposal?: boolean;
};

export async function POST(request: Request) {
  const viewer = await getRequestViewer(request);
  if (!viewer) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as ChatBody;
  const message = body.message?.trim() ?? "";
  if (!message) {
    return Response.json({ error: "message required" }, { status: 400 });
  }

  let processId = body.processId ?? null;
  const workItemId = body.workItemId ?? null;
  let organizationId = body.organizationId ?? null;
  let sessionId: string | null = null;
  let contextLabel = "this workspace";
  let stageNames: string[] = [];
  let workspaceBriefText: string | undefined;
  let briefWorkItemIds: string[] = [];

  if (workItemId) {
    const item = await getWorkItem(workItemId);
    if (!item) return Response.json({ error: "item not found" }, { status: 404 });
    const process = await assertProcessAccess(item.process_id, viewer.sub);
    if (!process) return Response.json({ error: "forbidden" }, { status: 403 });
    processId = process.id;
    organizationId = process.organization_id;
    contextLabel = `${item.title} (${process.name})`;
    stageNames = (await listStages(process.id)).map((s) => s.name);
  } else if (processId) {
    const process = await assertProcessAccess(processId, viewer.sub);
    if (!process) {
      const missing = await getProcess(processId);
      if (!missing) {
        return Response.json({ error: "process not found" }, { status: 404 });
      }
      return Response.json({ error: "forbidden" }, { status: 403 });
    }
    organizationId = process.organization_id;
    contextLabel = process.name;
    stageNames = (await listStages(process.id)).map((s) => s.name);
  } else if (organizationId) {
    const ok = await assertOrgAccess(organizationId, viewer.sub);
    if (!ok) return Response.json({ error: "forbidden" }, { status: 403 });
    if (body.sessionId) {
      const access = await assertSessionAccess(body.sessionId, viewer.sub);
      if (!access.ok) {
        return Response.json({ error: access.error }, { status: access.status });
      }
      if (access.session.organization_id !== organizationId) {
        return Response.json({ error: "forbidden" }, { status: 403 });
      }
      if (access.session.archived_at) {
        // Writing in an archived session brings it back to the sidebar.
        await archiveChatSession(access.session.id, false);
      }
      sessionId = access.session.id;
    } else {
      // First message of a topic thread: created only now so abandoned
      // "New" screens never leave empty sessions behind. Topics link to
      // the Workspace Room and inherit its Context Picture via prompts.
      const room = await ensureWorkspaceRoom(organizationId);
      sessionId = (
        await createChatSession({
          organizationId,
          createdBy: viewer.sub,
          title: deriveTitle(message),
          kind: "topic",
          parentSessionId: room.id,
        })
      ).id;
    }
    const brief = await buildWorkspaceBrief(organizationId);
    workspaceBriefText = formatWorkspaceBriefForPrompt(brief);
    briefWorkItemIds = brief.attention.map((item) => item.id);
    contextLabel = "your factory floor";
  } else {
    return Response.json({ error: "context required" }, { status: 400 });
  }

  const isHome = Boolean(sessionId);
  // Session history (before this message): context for proposals and the model.
  const history: Message[] = sessionId
    ? await listMessages({ sessionId })
    : [];
  const sessionHeaders: Record<string, string> = sessionId
    ? { "X-Chat-Session-Id": sessionId }
    : {};

  const userMessage = await addMessage({
    organizationId,
    processId,
    workItemId,
    sessionId,
    role: "user",
    content: message,
    authorSub: viewer.sub,
    authorName: viewer.name,
  });

  const model = getTextModel(body.model?.trim() || null);

  // Home / Room: durable decisions → Context Picture proposal (confirm first).
  // Checked before knowledge/work proposals so "we decided …" lands here.
  if (
    organizationId &&
    sessionId &&
    !body.skipProposal &&
    mightUpdateContextPicture(message)
  ) {
    const recent = history
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));
    const picture = await getOrCreateContextPicture(organizationId);
    const patch = await inferContextPicturePatch({
      message,
      history: recent,
      picture: picture.content,
      model,
    });
    if (patch) {
      const reply =
        "Here's how I'd update the **Context Picture** — the shared understanding beside this Room. Confirm to apply it for the whole workspace; nothing changes until you do.";
      const assistantMessage = await addMessage({
        organizationId,
        sessionId,
        role: "assistant",
        content: reply,
        authorName: "Forge AI",
      });
      const pictureProposal = await createContextPictureProposal({
        organizationId,
        sessionId,
        messageId: assistantMessage.id,
        sourceMessageId: userMessage.id,
        patch,
        createdBy: viewer.sub,
      });
      return Response.json(
        { reply, message: assistantMessage, pictureProposal, sessionId },
        { headers: sessionHeaders },
      );
    }
  }

  // Home chat: "document this in the knowledge base" → a knowledge base
  // proposal block. Checked before work proposals, whose verbs ("add",
  // "write", "update") would otherwise claim these requests. Nothing is
  // written until the user confirms.
  if (
    organizationId &&
    sessionId &&
    !body.skipProposal &&
    mightRequestKnowledgeWrite(message)
  ) {
    const recent = history
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));
    const context = await gatherKnowledgeContext({
      organizationId,
      sessionId,
      message,
      history: recent,
      briefWorkItemIds,
    });
    const inferred = await inferKnowledgeProposal({
      message,
      history: recent,
      ...context,
      model,
    });
    if (inferred?.kind === "needs-model") {
      const reply = model
        ? "I couldn't draft that knowledge base entry just now — the model request failed. Try again in a moment, or add the entry from **Knowledge → New note**."
        : "I can save entries to the knowledge base, but drafting one needs a model. Connect one under **Connectors → Models**, or add the entry from **Knowledge → New note**.";
      const assistantMessage = await addMessage({
        organizationId,
        sessionId,
        role: "assistant",
        content: reply,
        authorName: "Forge AI",
      });
      return Response.json(
        { reply, message: assistantMessage, sessionId },
        { headers: sessionHeaders },
      );
    }
    if (inferred?.kind === "draft") {
      const { draft } = inferred;
      const reply =
        draft.action === "update"
          ? `Here's how I'd update **${draft.targetTitle ?? draft.title}** in the knowledge base. Review it and press **Save** — nothing is written until you do.`
          : "Here's what I'll add to the knowledge base. Review it and press **Save** — nothing is written until you do.";
      const assistantMessage = await addMessage({
        organizationId,
        sessionId,
        role: "assistant",
        content: reply,
        authorName: "Forge AI",
      });
      const knowledgeProposal = await createKnowledgeProposal({
        organizationId,
        sessionId,
        messageId: assistantMessage.id,
        sourceMessageId: userMessage.id,
        draft,
        createdBy: viewer.sub,
      });
      return Response.json(
        { reply, message: assistantMessage, knowledgeProposal, sessionId },
        { headers: sessionHeaders },
      );
    }
  }

  // Home chat: when the message asks to start work, reply with a Work
  // Proposal block instead of acting. Nothing starts until the user confirms.
  if (organizationId && sessionId && !body.skipProposal) {
    const flows = listFlows();
    const inferred = await inferWorkProposal({
      message,
      history: history
        .slice(-8)
        .map((m) => ({ role: m.role, content: m.content })),
      flows,
      knownRepos: await knownRepos(),
      model,
    });
    const flow = inferred ? getFlow(inferred.flowKey) : undefined;
    if (inferred && flow) {
      const missingRepo = flow.inputs.some(
        (field) =>
          field.key === REPO_INPUT_KEY && !inferred.inputs[REPO_INPUT_KEY],
      );
      const reply = [
        `I can start this as a **${flow.name}** flow. Check the details below and press **Start** when they look right — nothing runs until you do.`,
        missingRepo ? "Pick the repository it should run against." : "",
      ]
        .filter(Boolean)
        .join(" ");
      const assistantMessage = await addMessage({
        organizationId,
        sessionId,
        role: "assistant",
        content: reply,
        authorName: "Forge AI",
      });
      const proposal = await createProposal({
        organizationId,
        sessionId,
        messageId: assistantMessage.id,
        sourceMessageId: userMessage.id,
        flowKey: flow.key,
        inputs: inferred.inputs,
        createdBy: viewer.sub,
      });
      return Response.json(
        { reply, message: assistantMessage, proposal, sessionId },
        { headers: sessionHeaders },
      );
    }
  }

  if (!model) {
    const reply = mockAssistantReply({
      userMessage: message,
      contextLabel,
      stageNames,
      workspaceBrief: workspaceBriefText,
    });
    const assistantMessage = await addMessage({
      organizationId,
      processId,
      workItemId,
      sessionId,
      role: "assistant",
      content: reply,
      authorName: "Forge AI",
    });
    return Response.json(
      {
        reply,
        mock: true,
        ...(isHome ? { message: assistantMessage, sessionId } : {}),
      },
      { headers: sessionHeaders },
    );
  }

  const knowledge = await knowledgeContextFor(organizationId, [
    message,
    contextLabel,
  ]);
  const contextPictureText = await contextPicturePromptFor(organizationId);

  const baseSystem = buildForgeSystemPrompt({
    workspaceBrief: workspaceBriefText,
    contextPicture: contextPictureText ?? undefined,
    contextLabel,
    stageNames,
  });
  const system = knowledge.text
    ? `${baseSystem}\n\n${knowledge.text}`
    : baseSystem;

  // Home sessions send their recent history so follow-ups work; other scopes
  // (work item / process chat) keep sending only the current message.
  const turns: ChatTurn[] = isHome
    ? toChatTurns(
        [...history, { role: "user", content: message }],
        HISTORY_TURNS,
      )
    : [{ role: "user", content: message }];

  const textModel = model;
  const encoder = new TextEncoder();
  // The browser may drop the connection mid-reply (e.g. the user switches
  // sessions). Keep generating and always save the reply; only stop writing.
  let clientGone = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const push = (chunk: string) => {
        if (clientGone) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          clientGone = true;
        }
      };
      let text = "";
      try {
        for await (const chunk of textModel.stream({
          system,
          messages: turns,
          effort: "low",
        })) {
          text += chunk;
          push(chunk);
        }
      } catch (error) {
        const detail =
          error instanceof Error ? error.message : "Model request failed";
        const note = `\n\n_Model error (${textModel.ref}): ${detail}_`;
        text += note;
        push(note);
      } finally {
        // Save before closing so a client that refreshes on stream end sees it.
        if (text.trim()) {
          try {
            await addMessage({
              organizationId,
              processId,
              workItemId,
              sessionId,
              role: "assistant",
              content: text,
              authorName: "Forge AI",
            });
          } catch (error) {
            console.error("[chat] failed to save assistant reply", error);
          }
        }
        if (!clientGone) {
          try {
            controller.close();
          } catch {
            // Already closed or errored by a disconnect.
          }
        }
      }
    },
    cancel() {
      clientGone = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      ...sessionHeaders,
    },
  });
}
