"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowUp, Loader2, Square } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { composerKeyAction } from "@/components/chat/composer-keys";
import { cn } from "@/lib/utils";

/** Focus only where a hardware keyboard is likely (no pop-up keyboards). */
function hasFinePointer(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(pointer: fine)").matches === true
  );
}

const BUTTON_CLASSES =
  "inline-flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground outline-none transition-[background-color,color,transform] duration-150 hover:bg-[var(--console-accent-hover)] focus-visible:ring-4 focus-visible:ring-[var(--console-accent-ring)] motion-safe:enabled:active:scale-95";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Called on Enter / Cmd+Enter / the send button. Guards stay in the caller. */
  onSend: () => void;
  /** Stops an in-flight reply. Omit when the surface can't stop. */
  onStop?: () => void;
  pending: boolean;
  placeholder: string;
  /** Focus on mount (desktop pointers only). */
  autoFocus?: boolean;
  /** Left side of the toolbar (model picker, etc.). */
  toolbar?: ReactNode;
  /** Error shown above the composer box. */
  error?: string | null;
  /** Neutral status shown above the composer box (e.g. "Stopped"). */
  notice?: string | null;
  compact?: boolean;
};

export function ChatError({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="rounded-lg bg-red-50 px-3 py-2 text-[12px] leading-relaxed text-red-700 ring-1 ring-red-100"
    >
      {children}
    </p>
  );
}

/**
 * One raised box: auto-growing textarea (capped at ~40vh) with the toolbar
 * and send/stop button inside. The textarea stays editable while a reply is
 * pending; only sending is blocked.
 */
export function ChatComposer({
  value,
  onChange,
  onSend,
  onStop,
  pending,
  placeholder,
  autoFocus = false,
  toolbar,
  error,
  notice,
  compact = false,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canSend = !pending && value.trim().length > 0;
  const canStop = pending && Boolean(onStop);

  useEffect(() => {
    if (!autoFocus || !hasFinePointer()) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [autoFocus]);

  function refocus() {
    if (hasFinePointer()) textareaRef.current?.focus({ preventScroll: true });
  }

  function send() {
    if (!canSend) return;
    onSend();
    refocus();
  }

  function stop() {
    onStop?.();
    refocus();
  }

  return (
    <div className="flex flex-col gap-2">
      {error ? <ChatError>{error}</ChatError> : null}
      {notice && !error ? (
        <p
          role="status"
          className="rounded-lg bg-[var(--console-panel)] px-3 py-2 text-[12px] leading-relaxed text-[var(--console-muted)]"
        >
          {notice}
        </p>
      ) : null}
      <div className="rounded-2xl border border-[var(--console-line)] bg-[var(--console-surface)] shadow-[var(--chat-shadow-composer)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--console-accent)]/40 focus-within:ring-4 focus-within:ring-[var(--console-accent-ring)]">
        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          rows={1}
          className={cn(
            "max-h-[40vh] resize-none overflow-y-auto rounded-2xl border-0 bg-transparent px-4 text-[14px] leading-relaxed text-[var(--console-ink)] shadow-none placeholder:text-[var(--console-faint)] focus-visible:border-0 focus-visible:ring-0 md:text-[14px] dark:bg-transparent",
            compact ? "min-h-11 pt-2.5 pb-1" : "min-h-14 pt-3.5 pb-1.5",
          )}
          onKeyDown={(e) => {
            const action = composerKeyAction(
              {
                key: e.key,
                shiftKey: e.shiftKey,
                metaKey: e.metaKey,
                ctrlKey: e.ctrlKey,
                altKey: e.altKey,
                isComposing: e.nativeEvent.isComposing,
                keyCode: e.keyCode,
              },
              { pending, canStop: Boolean(onStop) },
            );
            if (action === "send") {
              e.preventDefault();
              send();
            } else if (action === "stop") {
              e.preventDefault();
              stop();
            }
          }}
        />
        <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pl-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {toolbar}
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            <p className="hidden text-[11px] text-[var(--console-faint)] sm:block">
              {canStop
                ? "Esc to stop"
                : "Enter to send · Shift + Enter for new line"}
            </p>
            {canStop ? (
              <button
                type="button"
                onClick={stop}
                aria-label="Stop reply"
                title="Stop (Esc)"
                className={BUTTON_CLASSES}
              >
                <Square className="size-3 fill-current" aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                onClick={send}
                disabled={!canSend}
                aria-label={pending ? "Waiting for reply" : "Send message"}
                title="Send (Enter)"
                className={cn(BUTTON_CLASSES, "disabled:bg-[var(--console-panel)] disabled:text-[var(--console-faint)]")}
              >
                {pending ? (
                  <Loader2
                    className="size-3.5 motion-safe:animate-spin"
                    aria-hidden
                  />
                ) : (
                  <ArrowUp className="size-4" aria-hidden />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
