"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FORGE_SUGGESTIONS, newSessionHref } from "@/lib/sessions/suggestions";

/**
 * One-line Forge launcher. Home stays an overview: submitting opens a new
 * session that sends the text as its first message.
 */
export function HomeQuickStart() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [going, setGoing] = useState(false);

  function start(prompt: string) {
    if (!prompt.trim() || going) return;
    setGoing(true);
    router.push(newSessionHref(prompt));
  }

  return (
    <div className="flex flex-col gap-2.5">
      <form
        className="flex items-center gap-2 rounded-xl bg-white p-1.5 pl-3 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)] focus-within:ring-[var(--console-accent)]"
        onSubmit={(e) => {
          e.preventDefault();
          start(text);
        }}
      >
        <Sparkles
          className="size-3.5 shrink-0 text-[var(--console-accent)]"
          aria-hidden
        />
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask Forge to coordinate a task or decision…"
          aria-label="Ask Forge"
          className="h-8 border-0 bg-transparent px-0 text-[13px] shadow-none focus-visible:ring-0"
        />
        <Button
          type="submit"
          size="sm"
          disabled={!text.trim() || going}
          className="h-8 shrink-0 gap-1.5 rounded-md bg-[var(--console-ink)] text-[12px] text-white hover:bg-[var(--console-accent)]"
        >
          Ask
          <ArrowRight className="size-3.5" aria-hidden />
        </Button>
      </form>
      <div className="flex flex-wrap gap-1.5">
        {FORGE_SUGGESTIONS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={going}
            onClick={() => start(prompt)}
            className="rounded-md bg-[var(--console-panel)] px-2.5 py-1 text-left text-[12px] text-[var(--console-ink)] transition hover:bg-[var(--console-line)] disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  );
}
