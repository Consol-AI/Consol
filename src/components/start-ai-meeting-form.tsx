"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2, Users } from "lucide-react";
import {
  startAiMeetingNowAction,
  type StartAiMeetingState,
} from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const initialState: StartAiMeetingState = {};

/** Form to open an AI meeting on the discuss stage right away. */
export function StartAiMeetingForm() {
  const [state, formAction, pending] = useActionState(
    startAiMeetingNowAction,
    initialState,
  );

  return (
    <form
      action={formAction}
      className="space-y-5 rounded-xl bg-[var(--console-surface)] p-5 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)] md:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-teal-700 text-white">
          <Users className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
            Start meeting now
          </h2>
          <p className="mt-1 text-[12px] text-[var(--console-muted)]">
            Skip AI scheduling — open the discussion immediately. Prefer the AI
            to propose topics and times?{" "}
            <Link
              href="/app/work/new?flow=ai-meeting"
              className="text-teal-800 underline-offset-2 hover:underline"
            >
              Have AI set one up
            </Link>
            .
          </p>
        </div>
      </div>

      <div className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-[12px] font-medium text-[var(--console-ink)]">
            Title
          </span>
          <Input
            name="title"
            required
            placeholder="What is this check-in about?"
            className="border-[var(--console-line)] bg-white text-[13px]"
            disabled={pending}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-[12px] font-medium text-[var(--console-ink)]">
            Goal
          </span>
          <Textarea
            name="goal"
            required
            placeholder="What should be true when you give the go-ahead?"
            className="min-h-24 border-[var(--console-line)] bg-white text-[13px]"
            disabled={pending}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-[12px] font-medium text-[var(--console-ink)]">
            Topics{" "}
            <span className="font-normal text-[var(--console-faint)]">
              (optional, one per line)
            </span>
          </span>
          <Textarea
            name="topics"
            placeholder={"Scope\nRisks: launch blockers\nOpen questions"}
            className="min-h-24 border-[var(--console-line)] bg-white text-[13px]"
            disabled={pending}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-[12px] font-medium text-[var(--console-ink)]">
            Context{" "}
            <span className="font-normal text-[var(--console-faint)]">
              (optional)
            </span>
          </span>
          <Textarea
            name="context"
            placeholder="Links, constraints, prior decisions — anything useful for the discussion"
            className="min-h-20 border-[var(--console-line)] bg-white text-[13px]"
            disabled={pending}
          />
        </label>
      </div>

      {state.error ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-[12px] text-red-800">
          {state.error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="submit"
          disabled={pending}
          className="h-9 gap-1.5 bg-teal-700 text-white hover:bg-teal-800"
        >
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Start AI meeting
        </Button>
      </div>
    </form>
  );
}
