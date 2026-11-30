"use client";

import { Markdown } from "@/components/markdown";
import Link from "next/link";
import { LiveDot } from "@/components/live-dot";
import {
  ModelPicker,
  usePreferredModelRef,
} from "@/components/model-picker";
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
import {
  ArrowUpRight,
  Loader2,
  MessageSquareText,
  Send,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Message, WorkspaceAttentionItem } from "@/lib/factory";
import type { KnowledgeProposalView } from "@/lib/knowledge-proposals/types";
import type { ModelOption } from "@/lib/models";
import type {
  ProposalFlowOption,
  WorkProposalView,
} from "@/lib/proposals/types";
import { workItemHref } from "@/lib/work-links";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "What needs my decision today?",
  "Implement a subtle footer changelog link",
  "Summarize open work across flows",
  "Help me prioritize what to ship next",
] as const;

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
  initialMessages: Message[];
  initialProposals: WorkProposalView[];
  initialKnowledgeProposals: KnowledgeProposalView[];
  flows: ProposalFlowOption[];
  knownRepos: string[];
  attention: WorkspaceAttentionItem[];
  needsYou: number;
  agentsWorking: number;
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
  initialMessages,
  initialProposals,
  initialKnowledgeProposals,
  flows,
  knownRepos,
  attention,
  needsYou,
  agentsWorking,
  modelOptions,
  defaultModelRef,
}: Props) {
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

  const appendMessage = useCallback((message: Message) => {
    setMessages((prev) =>
      prev.some((m) => m.id === message.id) ? prev : [...prev, message],
    );
  }, []);

  function send(contentOverride?: string) {
    const content = (contentOverride ?? draft).trim();
    if (!content || pending) return;
    setError(null);
    setDraft("");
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
            sessionId?: string;
          };
          savedSessionId = data.sessionId ?? savedSessionId;
          appendMessage(data.message ?? localMessage("assistant", data.reply));
          if (data.proposal) upsertProposal(data.proposal);
          if (data.knowledgeProposal) {
            upsertKnowledgeProposal(data.knowledgeProposal);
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
        if (isAbortError(err) || controller.signal.aborted) return;
        const message =
          err instanceof Error && err.message
            ? err.message
            : "Could not reach Forge. Try again.";
        setError(message.slice(0, 240));
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
      if (controller.signal.aborted) return;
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

  const spotlight = attention.slice(0, 4);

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
                {sessionId
                  ? "Session with Forge"
                  : "New session · Forge coordinates tasks and decisions across the factory"}
              </p>
            </div>
          </div>
        </div>
        <div className="animate-rise-delay hidden shrink-0 items-center gap-3 text-[11px] text-[var(--console-faint)] sm:flex">
          <span>
            {needsYou} need you · {agentsWorking} agents
          </span>
          <Link
            href="/app/work"
            className="inline-flex items-center gap-0.5 font-medium text-[var(--console-accent)] hover:text-[var(--console-accent-hover)]"
          >
            Work
            <ArrowUpRight className="size-3" aria-hidden />
          </Link>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ScrollArea className="flex-1 px-5 py-4 md:px-8">
            <div className="mx-auto flex max-w-[720px] flex-col gap-3">
              {messages.length === 0 ? (
                <div className="animate-rise rounded-xl bg-[var(--console-surface)] px-4 py-5 ring-1 ring-[var(--console-line)]">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--console-panel)] text-[var(--console-muted)]">
                      <MessageSquareText className="size-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[var(--console-ink)]">
                        Ask Forge to coordinate
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-[var(--console-muted)]">
                        Clear decisions, prioritize open work, brief a new
                        initiative, or steer agent stages. Each session keeps
                        its own context — start a new one any time.
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {SUGGESTIONS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={pending}
                        onClick={() => send(prompt)}
                        className="rounded-md bg-[var(--console-panel)] px-2.5 py-1.5 text-left text-[12px] text-[var(--console-ink)] transition hover:bg-[var(--console-line)] disabled:opacity-50"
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
                return (
                  <div key={m.id} className="flex flex-col gap-2">
                    <div
                      className={cn(
                        "rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed",
                        m.role === "user"
                          ? "ml-8 bg-[var(--console-ink)] text-white"
                          : "mr-8 bg-[var(--console-surface)] text-[var(--console-ink)] ring-1 ring-[var(--console-line)]",
                      )}
                    >
                      <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.06em] opacity-60">
                        {m.role === "user" ? "You" : "Forge"}
                      </p>
                      {m.role === "user" ? (
                        <div className="whitespace-pre-wrap">{m.content}</div>
                      ) : (
                        <Markdown>{m.content}</Markdown>
                      )}
                    </div>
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
                  </div>
                );
              })}
            </div>
          </ScrollArea>

          <div className="border-t border-[var(--console-line)] bg-[var(--console-surface)] px-5 py-3 md:px-8">
            <div className="mx-auto flex max-w-[720px] flex-col gap-2">
              {error ? (
                <p className="rounded-md bg-red-50 px-2.5 py-1.5 text-[12px] text-red-700">
                  {error}
                </p>
              ) : null}
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask Forge to coordinate a task or decision…"
                className="min-h-20 resize-none rounded-md border-[var(--console-line)] bg-white text-[13px]"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <ModelPicker
                    options={modelOptions}
                    defaultRef={defaultModelRef}
                    value={modelRef}
                    onChange={setModelRef}
                    compact
                  />
                  <p className="text-[11px] text-[var(--console-faint)]">
                    ⌘/Ctrl + Enter
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => send()}
                  disabled={pending || !draft.trim()}
                  className="h-8 gap-1.5 rounded-md bg-[var(--console-ink)] text-[12px] text-white hover:bg-[var(--console-accent)]"
                >
                  {pending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Send className="size-3.5" />
                  )}
                  {pending ? "Thinking…" : "Send"}
                </Button>
              </div>
            </div>
          </div>
        </div>

        <aside className="hidden w-[280px] shrink-0 flex-col border-l border-[var(--console-line)] bg-[var(--console-sidebar)] lg:flex">
          <div className="border-b border-[var(--console-line)] px-4 py-3">
            <p className="text-[12px] font-semibold text-[var(--console-ink)]">
              Needs attention
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--console-faint)]">
              Decisions and agent work from across flows
            </p>
          </div>
          <ScrollArea className="flex-1">
            {spotlight.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-[12px] text-[var(--console-muted)]">
                  No open work yet. Start a flow, or ask Forge to ship a change.
                </p>
                <Link href="/app/work/new" className="mt-3 inline-block">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-md border-[var(--console-line)] text-[12px]"
                  >
                    Start a flow
                  </Button>
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--console-line)]">
                {spotlight.map((item) => {
                  const needsHuman =
                    item.stage_type === "human" || item.stage_type === "legacy";
                  return (
                    <li key={item.id}>
                      <Link
                        href={workItemHref(item)}
                        className="block px-4 py-3 transition hover:bg-white/70"
                      >
                        <p className="truncate text-[12px] font-medium text-[var(--console-ink)]">
                          {item.title}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--console-muted)]">
                          {item.process_name} · {item.stage_name}
                        </p>
                        <p
                          className={cn(
                            "mt-1.5 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.06em]",
                            needsHuman
                              ? "text-amber-700"
                              : item.stage_type === "agent"
                                ? "text-[var(--console-accent)]"
                                : "text-[var(--console-faint)]",
                          )}
                        >
                          {!needsHuman && item.stage_type === "agent" ? (
                            <LiveDot className="size-1.5 [&>span]:size-1.5" />
                          ) : null}
                          {needsHuman
                            ? "Needs you"
                            : item.stage_type === "agent"
                              ? "Agents working"
                              : "Waiting"}
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </ScrollArea>
        </aside>
      </div>
    </div>
  );
}
