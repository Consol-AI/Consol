"use client";

import { useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatMessage, useInitialIds } from "@/components/chat/chat-message";
import { ChatThread } from "@/components/chat/chat-thread";
import { TypingIndicator } from "@/components/chat/typing-indicator";
import {
  ModelPicker,
  usePreferredModelRef,
} from "@/components/model-picker";
import type { Message } from "@/lib/factory";
import type { ModelOption } from "@/lib/models";
import { cn } from "@/lib/utils";

/** Long agent drafts get clamped so the thread stays scannable. */
function CollapsibleMarkdown({ content }: { content: string }) {
  const [open, setOpen] = useState(false);
  const long = content.length > 600;
  return (
    <div>
      <div
        className={cn(
          long && !open && "max-h-40 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]",
        )}
      >
        <Markdown className="text-[13.5px] leading-[1.65]">{content}</Markdown>
      </div>
      {long ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-1 text-[11px] font-medium text-[var(--console-accent)] hover:underline"
        >
          {open ? "Show less" : "Show more"}
        </button>
      ) : null}
    </div>
  );
}

type Props = {
  processId: string;
  workItemId?: string;
  initialMessages: Message[];
  title?: string;
  /** When true, omit outer chrome (parent supplies header/surface). */
  embedded?: boolean;
  modelOptions?: ModelOption[];
  defaultModelRef?: string | null;
};

export function AiPanel({
  processId,
  workItemId,
  initialMessages,
  title = "AI collaborator",
  embedded = false,
  modelOptions = [],
  defaultModelRef = null,
}: Props) {
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [modelRef, setModelRef] = usePreferredModelRef(
    modelOptions,
    defaultModelRef,
  );
  const [pinKey, setPinKey] = useState(0);
  const initialIds = useInitialIds(initialMessages.map((m) => m.id));
  const last = messages[messages.length - 1];
  /** Sent, but no reply text yet. */
  const awaitingReply =
    pending && !(last?.role === "assistant" && last.content);

  function send() {
    const content = draft.trim();
    if (!content || pending) return;
    setError(null);
    setDraft("");
    setPinKey((k) => k + 1);
    const optimistic: Message = {
      id: `tmp_${Date.now()}`,
      organization_id: null,
      process_id: processId,
      work_item_id: workItemId ?? null,
      session_id: null,
      role: "user",
      content,
      author_sub: null,
      author_name: "You",
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);

    startTransition(async () => {
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            message: content,
            processId,
            workItemId,
            model: modelRef || undefined,
          }),
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => "");
          throw new Error(detail || "AI request failed");
        }
        const contentType = res.headers.get("content-type") ?? "";
        if (contentType.includes("application/json")) {
          const data = (await res.json()) as { reply: string };
          setMessages((prev) => [
            ...prev,
            {
              id: `tmp_ai_${Date.now()}`,
              organization_id: null,
              process_id: processId,
              work_item_id: workItemId ?? null,
              session_id: null,
              role: "assistant",
              content: data.reply,
              author_sub: null,
              author_name: "Forge AI",
              created_at: new Date().toISOString(),
            },
          ]);
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error("No stream");
        const decoder = new TextDecoder();
        let text = "";
        const streamId = `tmp_ai_${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          {
            id: streamId,
            organization_id: null,
            process_id: processId,
            work_item_id: workItemId ?? null,
            session_id: null,
            role: "assistant",
            content: "",
            author_sub: null,
            author_name: "Forge AI",
            created_at: new Date().toISOString(),
          },
        ]);
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          text += decoder.decode(value, { stream: true });
          const snapshot = text;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === streamId ? { ...m, content: snapshot } : m,
            ),
          );
        }
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : "Could not reach the AI assistant. Try again.";
        setError(message.slice(0, 240));
      }
    });
  }

  return (
    <div
      className={cn(
        "flex h-full min-h-[28rem] flex-col",
        !embedded &&
          "overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]",
      )}
    >
      {!embedded ? (
        <div className="border-b border-[var(--console-line)] px-4 py-3">
          <p className="text-[13px] font-semibold text-[var(--console-ink)]">
            {title}
          </p>
          <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
            Shared with your team — ask for next steps, briefs, or critiques.
          </p>
        </div>
      ) : (
        <div className="border-b border-[var(--console-line)] px-4 py-2.5">
          <p className="text-[12px] text-[var(--console-muted)]">
            Ask for next steps, briefs, or critiques on this process.
          </p>
        </div>
      )}
      <ChatThread
        pinKey={pinKey}
        className="px-4"
        contentClassName="flex flex-col gap-3 py-3"
      >
          {messages.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--console-line)] bg-[var(--console-panel)]/60 px-3 py-6 text-center">
              <p className="text-[12px] text-[var(--console-muted)]">
                No messages yet. Ask Forge to draft a brief, challenge a
                prioritization, or outline analysis questions.
              </p>
            </div>
          ) : (
            messages.map((m) =>
              // The streaming bubble appears with its first text.
              m.role === "assistant" && !m.content ? null : (
                <ChatMessage
                  key={m.id}
                  compact
                  role={
                    m.role === "assistant"
                      ? "assistant"
                      : m.role === "system"
                        ? "system"
                        : "user"
                  }
                  label={
                    m.role === "assistant"
                      ? "Forge AI"
                      : m.role === "system"
                        ? m.author_name || "Flow"
                        : m.author_name || "Teammate"
                  }
                  // Shared team thread: who wrote it matters.
                  showLabel
                  content={m.content}
                  isNew={!initialIds.has(m.id)}
                >
                  {m.role === "user" ? undefined : (
                    <CollapsibleMarkdown content={m.content} />
                  )}
                </ChatMessage>
              ),
            )
          )}
          {awaitingReply ? <TypingIndicator name="Forge" compact /> : null}
      </ChatThread>
      <div className="p-3">
        <ChatComposer
          compact
          value={draft}
          onChange={setDraft}
          onSend={send}
          pending={pending}
          placeholder="Ask about this work…"
          error={error}
          toolbar={
            modelOptions.length > 0 ? (
              <ModelPicker
                options={modelOptions}
                defaultRef={defaultModelRef}
                value={modelRef}
                onChange={setModelRef}
                compact
              />
            ) : null
          }
        />
      </div>
    </div>
  );
}
