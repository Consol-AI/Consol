"use client";

import { useState, type ReactNode } from "react";
import { Markdown } from "@/components/markdown";
import { cn } from "@/lib/utils";

export type ChatRole = "user" | "assistant" | "system";

/**
 * Entry motion for bubbles added during this visit. Every class is gated on
 * `motion-safe:` so reduced-motion users get no movement or fade.
 */
export const CHAT_ENTER_CLASSES =
  "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-200 motion-safe:ease-[var(--chat-ease-out)]";

/**
 * IDs present when the thread mounted. Those came from history (including
 * the remount after a new session's redirect) and must not animate.
 */
export function useInitialIds(ids: readonly string[]): ReadonlySet<string> {
  const [initial] = useState(() => new Set(ids));
  return initial;
}

type Props = {
  role: ChatRole;
  /** Speaker name ("You", "Forge", a teammate). */
  label: string;
  content: string;
  /** Added during this visit: animate in once, on first render. */
  isNew?: boolean;
  /** Tighter padding for side panels. */
  compact?: boolean;
  /**
   * Show the label visually on user bubbles too (shared threads with
   * several people). Assistant labels are always visible.
   */
  showLabel?: boolean;
  /** Replaces the default body (e.g. a collapsible renderer). */
  children?: ReactNode;
};

/**
 * One chat bubble. User text is plain (pre-wrapped); assistant and system
 * text renders as Markdown. Animation classes are static per mount, so
 * streamed content updates never restart the entry motion.
 */
export function ChatMessage({
  role,
  label,
  content,
  isNew = false,
  compact = false,
  showLabel = false,
  children,
}: Props) {
  const isUser = role === "user";
  const labelHidden = isUser && !showLabel;
  return (
    <div
      data-role={role}
      className={cn(
        "flex w-full",
        isUser ? "justify-end" : "justify-start",
        isNew && CHAT_ENTER_CLASSES,
      )}
    >
      <div
        className={cn(
          "min-w-0 text-[13.5px] leading-[1.65]",
          compact ? "px-3 py-2" : "px-4 py-3",
          isUser
            ? "max-w-[85%] rounded-2xl rounded-br-md bg-[var(--console-ink)] text-white shadow-[var(--chat-shadow-bubble)]"
            : role === "system"
              ? "w-full rounded-xl bg-[var(--console-panel)] text-[var(--console-muted)]"
              : cn(
                  "rounded-2xl rounded-tl-md bg-[var(--console-surface)] text-[var(--console-ink)] shadow-[var(--chat-shadow-bubble)] ring-1 ring-[var(--console-line)]",
                  compact ? "w-full" : "max-w-[92%]",
                ),
        )}
      >
        <p
          className={cn(
            "text-[11px] font-medium tracking-[0.01em]",
            labelHidden
              ? "sr-only"
              : isUser
                ? "mb-1 text-white/60"
                : "mb-1.5 flex items-center gap-1.5 text-[var(--console-muted)]",
          )}
        >
          {isUser ? null : (
            <span
              aria-hidden
              className={cn(
                "size-1.5 rounded-full",
                role === "assistant"
                  ? "bg-[var(--console-accent)]"
                  : "bg-[var(--console-faint)]",
              )}
            />
          )}
          {label}
        </p>
        {children ??
          (isUser ? (
            <div className="whitespace-pre-wrap break-words">{content}</div>
          ) : (
            <Markdown className="text-[13.5px] leading-[1.65]">
              {content}
            </Markdown>
          ))}
      </div>
    </div>
  );
}
