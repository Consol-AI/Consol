"use client";

import Link from "next/link";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatMessage, useInitialIds } from "@/components/chat/chat-message";
import { ChatThread } from "@/components/chat/chat-thread";
import { TypingIndicator } from "@/components/chat/typing-indicator";
import {
  ModelPicker,
  usePreferredModelRef,
} from "@/components/model-picker";
import { ContextPictureProposalBlock } from "@/components/context-picture-proposal-block";
import { KnowledgeProposalBlock } from "@/components/knowledge-proposal-block";
import { WorkProposalBlock } from "@/components/work-proposal-block";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { ArrowUpRight, MessageSquareText, Sparkles } from "lucide-react";
import type { ContextPictureProposalView } from "@/lib/context-picture/types";
import type { Message } from "@/lib/factory";
import { statusLine, type StatusCounts } from "@/lib/home/status";
import type { KnowledgeProposalView } from "@/lib/knowledge-proposals/types";
import type { ModelOption } from "@/lib/models";
import type {
  ProposalFlowOption,
  WorkProposalView,
} from "@/lib/proposals/types";
import { FORGE_SUGGESTIONS, scheduleOnce } from "@/lib/sessions/suggestions";

let tempMessageSeq = 0;
/** Client-only id for optimistic messages until the server echoes them. */
function tempMessageId(prefix: string): string {
  tempMessageSeq += 1;
  return `${prefix}_${tempMessageSeq}`;
}

const DRAFT_PREFIX = "consol:session-draft:";

/** Unsent text per session survives switching sessions within the tab. */
function draftKey(sessionId: string | null): string {
  return `${DRAFT_PREFIX}${sessionId ?? "new"}`;
}

function readDraft(sessionId: string | null): string {
  try {
    return window.sessionStorage.getItem(draftKey(sessionId)) ?? "";
  } catch {
    return "";
  }
}

function writeDraft(sessionId: string | null, value: string) {
  try {
    if (value) window.sessionStorage.setItem(draftKey(sessionId), value);
    else window.sessionStorage.removeItem(draftKey(sessionId));
  } catch {
    // Storage unavailable (private mode, quota): drafts just aren't kept.
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

type Props = {
  organizationId: string;
  orgName: string;
  /** null = a new session; the row is created on the first send. */
  sessionId: string | null;
  title: string;
  /** Shared Workspace Room vs private/topic deep-work. */
  variant?: "session" | "room";
  initialMessages: Message[];
  initialProposals: WorkProposalView[];
  initialKnowledgeProposals: KnowledgeProposalView[];
  initialPictureProposals?: ContextPictureProposalView[];
  flows: ProposalFlowOption[];
  knownRepos: string[];
  /** Sent once as the first message on mount (Room quick-start or new session). */
  initialPrompt?: string | null;
  /** Workspace counts for the header; same numbers as Home. */
  status: StatusCounts;
  modelOptions: ModelOption[];
  defaultModelRef: string | null;
};

/**
 * One Home chat session. Render with `key={sessionId}` so switching sessions
 * resets all local state (messages, proposals, draft, pending reply).
 */
export function SessionChat({
  organizationId,
  orgName,
  sessionId,
  title,
  variant = "session",
  initialMessages,
  initialProposals,
  initialKnowledgeProposals,
  initialPictureProposals = [],
  flows,
  knownRepos,
  initialPrompt = null,
  status,
  modelOptions,
  defaultModelRef,
}: Props) {
  const isRoom = variant === "room";
  const router = useRouter();
  const [messages, setMessages] = useState(initialMessages);
  const [proposals, setProposals] = useState(initialProposals);
  const [draft, setDraftState] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [modelRef, setModelRef] = usePreferredModelRef(
    modelOptions,
    defaultModelRef,
  );
  const abortRef = useRef<AbortController | null>(null);
  /** Set when the reader pressed Stop/Esc (vs. leaving the session). */
  const stoppedRef = useRef<AbortController | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pinKey, setPinKey] = useState(0);
  const initialIds = useInitialIds(initialMessages.map((m) => m.id));

  // Restore this session's unsent draft after hydration.
  useEffect(() => {
    const saved = readDraft(sessionId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is client-only
    if (saved) setDraftState(saved);
  }, [sessionId]);

  // Leaving the session (switch / navigate) stops reading the reply; the
  // server keeps generating and saves it, so it's there on return.
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const setDraft = useCallback(
    (value: string) => {
      setDraftState(value);
      writeDraft(sessionId, value);
    },
    [sessionId],
  );

  /** Proposal blocks render directly under the assistant message they belong to. */
  const proposalsByMessage = useMemo(() => {
    const map = new Map<string, WorkProposalView>();
    for (const proposal of proposals) {
      if (proposal.message_id) map.set(proposal.message_id, proposal);
    }
    return map;
  }, [proposals]);

  const upsertProposal = useCallback((next: WorkProposalView) => {
    setProposals((prev) => {
      const others = prev.filter((p) => p.id !== next.id);
      // A new open proposal supersedes any other open one in this session
      // (mirrors the server).
      const updated =
        next.state === "proposed"
          ? others.map((p) =>
              p.state === "proposed"
                ? { ...p, state: "superseded" as const }
                : p,
            )
          : others;
      return [...updated, next];
    });
  }, []);

  const [knowledgeProposals, setKnowledgeProposals] = useState(
    initialKnowledgeProposals,
  );

  const knowledgeByMessage = useMemo(() => {
    const map = new Map<string, KnowledgeProposalView>();
    for (const proposal of knowledgeProposals) {
      if (proposal.message_id) map.set(proposal.message_id, proposal);
    }
    return map;
  }, [knowledgeProposals]);

  /** Same rule as work proposals: one open knowledge draft per session. */
  const upsertKnowledgeProposal = useCallback((next: KnowledgeProposalView) => {
    setKnowledgeProposals((prev) => {
      const others = prev.filter((p) => p.id !== next.id);
      const updated =
        next.state === "proposed"
          ? others.map((p) =>
              p.state === "proposed" ? { ...p, state: "superseded" as const } : p,
            )
          : others;
      return [...updated, next];
    });
  }, []);

  const [pictureProposals, setPictureProposals] = useState(
    initialPictureProposals,
  );

  const pictureByMessage = useMemo(() => {
    const map = new Map<string, ContextPictureProposalView>();
    for (const proposal of pictureProposals) {
      if (proposal.message_id) map.set(proposal.message_id, proposal);
    }
    return map;
  }, [pictureProposals]);

  const upsertPictureProposal = useCallback(
    (next: ContextPictureProposalView) => {
      setPictureProposals((prev) => {
        const others = prev.filter((p) => p.id !== next.id);
        const updated =
          next.state === "proposed"
            ? others.map((p) =>
                p.state === "proposed"
                  ? { ...p, state: "superseded" as const }
                  : p,
              )
            : others;
        return [...updated, next];
      });
    },
    [],
  );

  const appendMessage = useCallback((message: Message) => {
    setMessages((prev) =>
      prev.some((m) => m.id === message.id) ? prev : [...prev, message],
    );
  }, []);

  function send(contentOverride?: string) {
    const content = (contentOverride ?? draft).trim();
    if (!content || pending) return;
    setError(null);
    setNotice(null);
    setDraft("");
    setPinKey((k) => k + 1);
    const localMessage = (
      role: "user" | "assistant",
      text: string,
    ): Message => ({
      id: tempMessageId(role === "user" ? "tmp" : "tmp_ai"),
      organization_id: organizationId,
      process_id: null,
      work_item_id: null,
      session_id: sessionId,
      role,
      content: text,
      author_sub: null,
      author_name: role === "user" ? "You" : "Forge AI",
      created_at: new Date().toISOString(),
    });
    setMessages((prev) => [...prev, localMessage("user", content)]);

    const controller = new AbortController();
    abortRef.current = controller;

    startTransition(async () => {
      let savedSessionId = sessionId;
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            message: content,
            organizationId,
            sessionId: sessionId ?? undefined,
            model: modelRef || undefined,
          }),
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => "");
          throw new Error(detail || "AI request failed");
        }
        savedSessionId = res.headers.get("x-chat-session-id") ?? sessionId;
        const contentType = res.headers.get("content-type") ?? "";
        if (contentType.includes("application/json")) {
          const data = (await res.json()) as {
            reply: string;
            message?: Message;
            proposal?: WorkProposalView;
            knowledgeProposal?: KnowledgeProposalView;
            pictureProposal?: ContextPictureProposalView;
            sessionId?: string;
          };
          savedSessionId = data.sessionId ?? savedSessionId;
          appendMessage(data.message ?? localMessage("assistant", data.reply));
          if (data.proposal) upsertProposal(data.proposal);
          if (data.knowledgeProposal) {
            upsertKnowledgeProposal(data.knowledgeProposal);
          }
          if (data.pictureProposal) {
            upsertPictureProposal(data.pictureProposal);
          }
        } else {
          const reader = res.body?.getReader();
          if (!reader) throw new Error("No stream");
          const decoder = new TextDecoder();
          let text = "";
          const streaming = localMessage("assistant", "");
          setMessages((prev) => [...prev, streaming]);
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            text += decoder.decode(value, { stream: true });
            const snapshot = text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === streaming.id ? { ...m, content: snapshot } : m,
              ),
            );
          }
        }
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) {
          // Leaving the session: nothing to update on this (unmounted) view.
          if (stoppedRef.current !== controller) return;
        } else {
          const message =
            err instanceof Error && err.message
              ? err.message
              : "Could not reach Forge. Try again.";
          setError(message.slice(0, 240));
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
      if (stoppedRef.current === controller) {
        stoppedRef.current = null;
        // Abort only stops reading; the server finishes and saves the reply.
        // Fall through: if a new session was already created server-side,
        // move to it so follow-ups don't start another one.
        setNotice(
          "Stopped. Forge may still finish this reply — the full reply appears when you reload.",
        );
      } else if (controller.signal.aborted) {
        return;
      }
      if (!sessionId && savedSessionId) {
        // First message of a new session: move to its own URL. The page
        // remounts from the server copy (the reply is saved before the
        // stream ends), and the refresh puts it at the top of the sidebar.
        writeDraft(null, "");
        router.replace(`/app/sessions/${savedSessionId}`);
      }
      // Re-sort the sidebar by last activity.
      router.refresh();
    });
  }

  const last = messages[messages.length - 1];
  /** Sent, but no reply text yet. */
  const awaitingReply =
    pending && !(last?.role === "assistant" && last.content);

  function stop() {
    const controller = abortRef.current;
    if (!controller) return;
    stoppedRef.current = controller;
    controller.abort();
  }

  // Quick start (`?q=`) — new sessions or Room: send once, then drop from URL.
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });
  const initialPromptSent = useRef(false);
  useEffect(() => {
    if (!initialPrompt) return;
    // New session: only when no sessionId yet. Room: sessionId already exists.
    if (!isRoom && sessionId) return;
    return scheduleOnce(initialPromptSent, () => {
      window.history.replaceState(null, "", window.location.pathname);
      sendRef.current(initialPrompt);
    });
  }, [sessionId, initialPrompt, isRoom]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-start justify-between gap-4 border-b border-[var(--console-line)] px-5 py-4 md:px-8">
        <div className="animate-rise min-w-0">
          <p className="text-[12px] text-[var(--console-faint)]">{orgName}</p>
          <div className="mt-1 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-full bg-[var(--console-agent)] text-[var(--console-accent)]">
              <Sparkles className="size-3.5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h1
                className="truncate text-[18px] font-semibold tracking-tight text-[var(--console-ink)]"
                title={title}
              >
                {title}
              </h1>
              <p className="text-[12px] text-[var(--console-muted)]">
                {isRoom
                  ? "Workspace Room · shared with the team"
                  : sessionId
                    ? "Topic deep-work with Forge"
                    : "New topic · inherits the Context Picture from the Room"}
              </p>
            </div>
          </div>
        </div>
        <Link
          href="/app"
          className="animate-rise-delay hidden shrink-0 items-center gap-1 text-[11px] text-[var(--console-faint)] hover:text-[var(--console-ink)] sm:inline-flex"
        >
          {statusLine(status)}
          <ArrowUpRight
            className="size-3 text-[var(--console-accent)]"
            aria-hidden
          />
        </Link>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ChatThread
            pinKey={pinKey}
            className="px-5 md:px-8"
            contentClassName="mx-auto flex max-w-[720px] flex-col gap-4 py-6"
          >
              {messages.length === 0 && !initialPrompt ? (
                <div className="rounded-2xl bg-[var(--console-surface)] px-5 py-5 shadow-[var(--chat-shadow-bubble)] ring-1 ring-[var(--console-line)]">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--console-agent)] text-[var(--console-accent)]">
                      <MessageSquareText className="size-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[var(--console-ink)]">
                        {isRoom
                          ? "Describe the work together"
                          : "Ask Forge to coordinate"}
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-[var(--console-muted)]">
                        {isRoom
                          ? "Ask questions, capture requirements, and settle decisions. Forge updates the Context Picture as understanding grows — confirm each change so the whole team stays aligned."
                          : "Deep-work topics inherit the Context Picture from the Workspace Room. Write decisions back by confirming picture updates here."}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {FORGE_SUGGESTIONS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={pending}
                        onClick={() => send(prompt)}
                        className="rounded-full bg-[var(--console-surface)] px-3 py-1.5 text-left text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] transition-colors hover:bg-[var(--console-hover)] hover:ring-[var(--console-faint)]/50 disabled:opacity-50"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {messages.map((m) => {
                const proposal = proposalsByMessage.get(m.id);
                const knowledgeProposal = knowledgeByMessage.get(m.id);
                const pictureProposal = pictureByMessage.get(m.id);
                // The streaming bubble appears with its first text; until
                // then the typing indicator stands in for it.
                if (
                  !m.content &&
                  !proposal &&
                  !knowledgeProposal &&
                  !pictureProposal
                ) {
                  return null;
                }
                return (
                  <div key={m.id} className="flex flex-col gap-2">
                    <ChatMessage
                      role={m.role === "user" ? "user" : "assistant"}
                      label={
                        m.role === "user"
                          ? m.author_name && m.author_name !== "You"
                            ? m.author_name
                            : "You"
                          : "Forge"
                      }
                      content={m.content}
                      isNew={!initialIds.has(m.id)}
                    />
                    {proposal ? (
                      <WorkProposalBlock
                        proposal={proposal}
                        flows={flows}
                        knownRepos={knownRepos}
                        onChange={upsertProposal}
                        onMessage={appendMessage}
                      />
                    ) : null}
                    {knowledgeProposal ? (
                      <KnowledgeProposalBlock
                        proposal={knowledgeProposal}
                        onChange={upsertKnowledgeProposal}
                        onMessage={appendMessage}
                      />
                    ) : null}
                    {pictureProposal ? (
                      <ContextPictureProposalBlock
                        proposal={pictureProposal}
                        onChange={upsertPictureProposal}
                        onMessage={appendMessage}
                      />
                    ) : null}
                  </div>
                );
              })}

              {awaitingReply ? <TypingIndicator name="Forge" /> : null}
          </ChatThread>

          <div className="px-5 pt-2 pb-4 md:px-8">
            <div className="mx-auto max-w-[720px]">
              <ChatComposer
                value={draft}
                onChange={setDraft}
                onSend={() => send()}
                onStop={stop}
                pending={pending}
                placeholder="Ask Forge to coordinate a task or decision…"
                autoFocus
                error={error}
                notice={notice}
                toolbar={
                  <ModelPicker
                    options={modelOptions}
                    defaultRef={defaultModelRef}
                    value={modelRef}
                    onChange={setModelRef}
                    compact
                  />
                }
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
