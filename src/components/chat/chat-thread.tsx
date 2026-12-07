"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

/** Within this many px of the bottom counts as "reading the latest". */
const PIN_THRESHOLD = 80;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

type Props = {
  children: ReactNode;
  /** Classes for the scroll root (padding, flex sizing). */
  className?: string;
  /** Classes for the content column inside the viewport. */
  contentClassName?: string;
  /**
   * Change this (e.g. a send counter) to jump to the bottom and re-pin,
   * even if the reader had scrolled up.
   */
  pinKey?: number;
};

/**
 * Scrollable message list that follows new content while the reader is at
 * the bottom, and offers "Jump to latest" once they scroll up.
 */
export function ChatThread({
  children,
  className,
  contentClassName,
  pinKey = 0,
}: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  /** Follow growth? Cleared only when the reader scrolls up. */
  const pinnedRef = useRef(true);
  const lastTopRef = useRef(0);
  const [showJump, setShowJump] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;

    const stickToBottom = () => {
      if (pinnedRef.current) viewport.scrollTop = viewport.scrollHeight;
    };

    const onScroll = () => {
      const top = viewport.scrollTop;
      const distance = viewport.scrollHeight - top - viewport.clientHeight;
      if (distance <= PIN_THRESHOLD) pinnedRef.current = true;
      // Programmatic follow only ever scrolls down, so an upward move is the
      // reader's own and releases the pin.
      else if (top < lastTopRef.current) pinnedRef.current = false;
      lastTopRef.current = top;
      setShowJump(!pinnedRef.current);
    };

    const observer = new ResizeObserver(stickToBottom);
    observer.observe(content);
    observer.observe(viewport);
    viewport.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    if (pinKey === 0) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    pinnedRef.current = true;
    viewport.scrollTo({
      top: viewport.scrollHeight,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [pinKey]);

  function jumpToLatest() {
    const viewport = viewportRef.current;
    if (!viewport) return;
    pinnedRef.current = true;
    setShowJump(false);
    viewport.scrollTo({
      top: viewport.scrollHeight,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ScrollArea
        viewportRef={viewportRef}
        className={cn("min-h-0 flex-1", className)}
      >
        <div ref={contentRef} className={contentClassName}>
          {children}
        </div>
      </ScrollArea>
      {showJump ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <button
            type="button"
            onClick={jumpToLatest}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-[var(--console-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--console-ink)] shadow-[var(--chat-shadow-float)] ring-1 ring-[var(--console-line)] transition-colors hover:bg-[var(--console-hover)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-150"
          >
            <ArrowDown className="size-3.5" aria-hidden />
            Jump to latest
          </button>
        </div>
      ) : null}
    </div>
  );
}
