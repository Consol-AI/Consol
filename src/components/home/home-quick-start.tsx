"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FORGE_SUGGESTIONS,
  workspaceRoomHref,
} from "@/lib/sessions/suggestions";

/**
 * One-line Forge launcher. Home stays an overview: submitting opens the
 * shared Workspace Room and sends the text as a message there.
 */
export function HomeQuickStart() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [going, setGoing] = useState(false);

  function start(prompt: string) {
    if (!prompt.trim() || going) return;
    setGoing(true);
    router.push(workspaceRoomHref(prompt));
  }

  return (
    <div className="flex flex-col gap-2.5">
      <form
        className="flex items-center gap-2 rounded-lg border border-border bg-card p-1.5 pl-3 shadow-none focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50"
        onSubmit={(e) => {
          e.preventDefault();
          start(text);
        }}
      >
        <Sparkles
          className="size-3.5 shrink-0 text-primary"
          aria-hidden
        />
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask Forge in the Workspace Room…"
          aria-label="Ask Forge in the Workspace Room"
          className="h-8 border-0 bg-transparent px-0 text-[13px] shadow-none focus-visible:border-transparent focus-visible:ring-0"
        />
        <Button
          type="submit"
          size="sm"
          disabled={!text.trim() || going}
          className="shrink-0"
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
            className="rounded-md bg-secondary px-2.5 py-1 text-left text-[12px] text-secondary-foreground transition-colors hover:bg-muted disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  );
}
