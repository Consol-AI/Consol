"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatMessage } from "@/components/chat/chat-message";
import { ChatThread } from "@/components/chat/chat-thread";
import { TypingIndicator } from "@/components/chat/typing-indicator";
import type { TeammateRecord } from "@/lib/teammates/types";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  source?: "agent-sdk" | "mock";
};

export function TeammateChat({
  teammate,
  starterPrompt,
  autoSendTask = false,
}: {
  teammate: TeammateRecord;
  starterPrompt: string;
  /** When opened from a persona task request, send the task once. */
  autoSendTask?: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState(starterPrompt);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [continuationToken, setContinuationToken] = useState<string | null>(
    null,
  );
  const [pending, startTransition] = useTransition();
  const [pinKey, setPinKey] = useState(0);
  const autoSent = useRef(false);

  function send(contentOverride?: string) {
    const content = (contentOverride ?? draft).trim();
    if (!content || pending) return;
    setError(null);
    setDraft("");
    setPinKey((k) => k + 1);
    const optimistic: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content,
    };
    setMessages((prev) => [...prev, optimistic]);

    startTransition(async () => {
      try {
        const res = await fetch(`/api/teammates/${teammate.slug}/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            message: content,
            sessionId,
            continuationToken,
          }),
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => "");
          throw new Error(detail || "Chat request failed");
        }
        const data = (await res.json()) as {
          reply: string;
          source: "agent-sdk" | "mock";
          sessionId?: string;
          continuationToken?: string;
        };
        if (data.sessionId) setSessionId(data.sessionId);
        if (data.continuationToken) setContinuationToken(data.continuationToken);
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            content: data.reply,
            source: data.source,
          },
        ]);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Chat failed");
      }
    });
  }

  useEffect(() => {
    if (!autoSendTask || autoSent.current) return;
    if (!starterPrompt.trim()) return;
    autoSent.current = true;
    send(starterPrompt);
    // Intentionally once on mount for persona task handoff.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSendTask, starterPrompt]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-start justify-between gap-4 border-b border-[var(--console-line)] px-5 py-4 md:px-8">
        <div className="animate-rise min-w-0">
          <p className="text-[12px] text-[var(--console-faint)]">
            <Link
              href="/app/teammates"
              className="hover:text-[var(--console-ink)]"
            >
              Teammates
            </Link>
            <span className="mx-1.5">/</span>
            {teammate.slug}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-full bg-[var(--console-agent)] text-[var(--console-accent)]">
              <Bot className="size-3.5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-[18px] font-semibold tracking-tight text-[var(--console-ink)]">
                {teammate.name}
              </h1>
              <p className="truncate text-[12px] text-[var(--console-muted)]">
                {teammate.role} · {teammate.status} · port {teammate.port}
              </p>
            </div>
          </div>
        </div>
        <p className="hidden max-w-[220px] text-right text-[11px] leading-relaxed text-[var(--console-faint)] md:block">
          Live turns need{" "}
          <code className="text-[10px]">
            npm run agents:serve -- {teammate.slug}
          </code>
        </p>
      </header>

      <ChatThread
        pinKey={pinKey}
        className="px-5 md:px-8"
        contentClassName="mx-auto flex max-w-[720px] flex-col gap-4 py-6"
      >
          {messages.length === 0 ? (
            <div className="rounded-2xl bg-[var(--console-surface)] px-5 py-5 shadow-[var(--chat-shadow-bubble)] ring-1 ring-[var(--console-line)]">
              <p className="text-[13px] font-medium text-[var(--console-ink)]">
                First message
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-[var(--console-muted)]">
                {teammate.presetId
                  ? "Send a starter task for this role, or edit the draft below."
                  : "Brief this blank teammate: job, sources, output, and approval stops."}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-3 h-8 rounded-md border-[var(--console-line)] text-[12px]"
                onClick={() => send(starterPrompt)}
                disabled={pending}
              >
                Send starter prompt
              </Button>
            </div>
          ) : null}

          {messages.map((m) => (
            <ChatMessage
              key={m.id}
              role={m.role}
              label={
                m.role === "user"
                  ? "You"
                  : `${teammate.name}${m.source === "mock" ? " · mock" : ""}`
              }
              content={m.content}
              // Teammate threads start empty, so every message is new.
              isNew
            />
          ))}

          {pending ? <TypingIndicator name={teammate.name} /> : null}
      </ChatThread>

      <div className="px-5 pt-2 pb-4 md:px-8">
        <div className="mx-auto max-w-[720px]">
          <ChatComposer
            value={draft}
            onChange={setDraft}
            onSend={() => send()}
            pending={pending}
            placeholder={`Message ${teammate.name}…`}
            autoFocus
            error={error}
          />
        </div>
      </div>
    </div>
  );
}
