import { cn } from "@/lib/utils";
import { CHAT_ENTER_CLASSES } from "@/components/chat/chat-message";

const DOT_DELAYS = ["[animation-delay:0ms]", "[animation-delay:160ms]", "[animation-delay:320ms]"];

/**
 * Shown between sending and the first streamed text. Three pulsing dots
 * plus a label; with reduced motion the dots are hidden and only the
 * static label remains.
 */
export function TypingIndicator({
  name,
  compact = false,
}: {
  name: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("flex justify-start", CHAT_ENTER_CLASSES)}
    >
      <div
        className={cn(
          "inline-flex items-center gap-2.5 rounded-2xl rounded-tl-md bg-[var(--console-surface)] shadow-[var(--chat-shadow-bubble)] ring-1 ring-[var(--console-line)]",
          compact ? "px-3 py-2" : "px-4 py-3",
        )}
      >
        <span aria-hidden className="flex items-center gap-1 motion-reduce:hidden">
          {DOT_DELAYS.map((delay) => (
            <span
              key={delay}
              className={cn(
                "size-1.5 rounded-full bg-[var(--console-accent)] opacity-60 motion-safe:animate-pulse",
                delay,
              )}
            />
          ))}
        </span>
        <span className="text-[12px] text-[var(--console-muted)]">
          {name} is thinking…
        </span>
      </div>
    </div>
  );
}
