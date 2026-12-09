import {
  buildForgeSystemPrompt,
  formatWorkspaceBriefForPrompt,
  mockAssistantReply,
} from "@/lib/ai";
import {
  addMessage,
  assertOrgAccess,
  buildWorkspaceBrief,
  listMessages,
  type Message,
} from "@/lib/factory";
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
import type { ChatTurn } from "@/lib/models/types";
import { createProposal, knownRepos } from "@/lib/proposals";
import { inferWorkProposal } from "@/lib/proposals/infer";
import { REPO_INPUT_KEY } from "@/lib/proposals/types";
import { deriveTitle, renameChatSession, toChatTurns } from "@/lib/sessions";
import type { DiscordBotConfig } from "@/lib/discord/config";
import { resolveDiscordSession } from "@/lib/discord/threads";

const HISTORY_TURNS = 12;
const DISCORD_CONTENT_LIMIT = 1900;

export type DiscordForgeResult = {
  reply: string;
  sessionId: string;
  sessionPath: string;
};

function truncateForDiscord(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= DISCORD_CONTENT_LIMIT) return trimmed;
  return `${trimmed.slice(0, DISCORD_CONTENT_LIMIT - 1)}…`;
}

function sessionPath(sessionId: string, publicUrl: string | null): string {
  const path = `/app/sessions/${sessionId}`;
  return publicUrl ? `${publicUrl}${path}` : path;
}

/**
 * Run one Forge home turn for a Discord slash command. Proposals are drafted
 * in Consol; Discord gets a text summary plus a link to confirm in the app.
 */
export async function runDiscordForgeTurn(input: {
  config: DiscordBotConfig;
  message: string;
  guildId: string;
  channelId: string;
  discordUserId: string;
  discordUserLabel: string;
  reset?: boolean;
}): Promise<DiscordForgeResult> {
  const { config } = input;
  const message = input.message.trim();
  if (!message) {
    throw new Error("message required");
  }

  const allowed = await assertOrgAccess(config.organizationId, config.actorSub);
  if (!allowed) {
    throw new Error(
      "CONSOL_DISCORD_ACTOR_SUB is not a member of CONSOL_DISCORD_ORG_ID",
    );
  }

  const sessionId = await resolveDiscordSession(
    {
      organizationId: config.organizationId,
      guildId: input.guildId,
      channelId: input.channelId,
      discordUserId: input.discordUserId,
    },
    config.actorSub,
    { reset: input.reset },
  );

  const history: Message[] = await listMessages({ sessionId });
  if (history.length === 0) {
    await renameChatSession(sessionId, deriveTitle(message));
  }

  const brief = await buildWorkspaceBrief(config.organizationId);
  const workspaceBriefText = formatWorkspaceBriefForPrompt(brief);
  const briefWorkItemIds = brief.attention.map((item) => item.id);
  const authorName = `${input.discordUserLabel} (Discord)`;

  const userMessage = await addMessage({
    organizationId: config.organizationId,
    sessionId,
    role: "user",
    content: message,
    authorSub: config.actorSub,
    authorName,
  });

  const model = getTextModel(null);
  const link = sessionPath(sessionId, config.publicUrl);

  if (mightRequestKnowledgeWrite(message)) {
    const recent = history
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));
    const context = await gatherKnowledgeContext({
      organizationId: config.organizationId,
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
        ? "I couldn't draft that knowledge base entry just now. Try again, or open Consol → Knowledge."
        : "Drafting a knowledge entry needs a model. Connect one under Connectors → Models, then try again.";
      await addMessage({
        organizationId: config.organizationId,
        sessionId,
        role: "assistant",
        content: reply,
        authorName: "Forge AI",
      });
      return { reply: truncateForDiscord(`${reply}\n\n${link}`), sessionId, sessionPath: link };
    }
    if (inferred?.kind === "draft") {
      const { draft } = inferred;
      const reply =
        draft.action === "update"
          ? `Here's a knowledge update for **${draft.targetTitle ?? draft.title}**. Open Consol to review and Save — nothing is written until you confirm.\n${link}`
          : `Here's a knowledge draft. Open Consol to review and Save — nothing is written until you confirm.\n${link}`;
      const assistantMessage = await addMessage({
        organizationId: config.organizationId,
        sessionId,
        role: "assistant",
        content: reply,
        authorName: "Forge AI",
      });
      await createKnowledgeProposal({
        organizationId: config.organizationId,
        sessionId,
        messageId: assistantMessage.id,
        sourceMessageId: userMessage.id,
        draft,
        createdBy: config.actorSub,
      });
      return { reply: truncateForDiscord(reply), sessionId, sessionPath: link };
    }
  }

  {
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
        `I can start this as a **${flow.name}** flow. Open Consol to review and press Start — nothing runs until you confirm.`,
        missingRepo ? "You'll need to pick the repository there." : "",
        link,
      ]
        .filter(Boolean)
        .join("\n");
      const assistantMessage = await addMessage({
        organizationId: config.organizationId,
        sessionId,
        role: "assistant",
        content: reply,
        authorName: "Forge AI",
      });
      await createProposal({
        organizationId: config.organizationId,
        sessionId,
        messageId: assistantMessage.id,
        sourceMessageId: userMessage.id,
        flowKey: flow.key,
        inputs: inferred.inputs,
        createdBy: config.actorSub,
      });
      return { reply: truncateForDiscord(reply), sessionId, sessionPath: link };
    }
  }

  if (!model) {
    const reply = mockAssistantReply({
      userMessage: message,
      contextLabel: "your factory floor",
      workspaceBrief: workspaceBriefText,
    });
    await addMessage({
      organizationId: config.organizationId,
      sessionId,
      role: "assistant",
      content: reply,
      authorName: "Forge AI",
    });
    return {
      reply: truncateForDiscord(`${reply}\n\n_${link}_`),
      sessionId,
      sessionPath: link,
    };
  }

  const knowledge = await knowledgeContextFor(config.organizationId, [
    message,
    "your factory floor",
  ]);
  const baseSystem = buildForgeSystemPrompt({
    workspaceBrief: workspaceBriefText,
    contextLabel: "your factory floor",
  });
  const system = knowledge.text
    ? `${baseSystem}\n\n${knowledge.text}`
    : baseSystem;

  const turns: ChatTurn[] = toChatTurns(
    [...history, { role: "user", content: message }],
    HISTORY_TURNS,
  );

  let text = "";
  try {
    for await (const chunk of model.stream({
      system,
      messages: turns,
      effort: "low",
    })) {
      text += chunk;
    }
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "Model request failed";
    text += `\n\n_Model error (${model.ref}): ${detail}_`;
  }

  if (text.trim()) {
    await addMessage({
      organizationId: config.organizationId,
      sessionId,
      role: "assistant",
      content: text,
      authorName: "Forge AI",
    });
  }

  const reply = text.trim() || "I didn't get a reply from the model. Try again.";
  return {
    reply: truncateForDiscord(reply),
    sessionId,
    sessionPath: link,
  };
}
