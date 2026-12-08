"use client";

import { useMemo, useState, useTransition } from "react";
import {
  CalendarPlus,
  Check,
  Loader2,
  RotateCcw,
  Users,
} from "lucide-react";
import {
  confirmMeetingSlotAction,
  finishMeetingAction,
  startMeetingNowAction,
  updateMeetingTopicsAction,
} from "@/app/actions";
import { card } from "@/components/agent-activity";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_FEEDBACK_LENGTH } from "@/lib/flows/feedback";
import { googleCalendarUrl } from "@/lib/meetings/calendar";
import type { Meeting, MeetingTopic } from "@/lib/meetings/types";
import { cn } from "@/lib/utils";

type Props = {
  meeting: Meeting;
  pendingAdvance: boolean;
  pendingAction: string | null;
  canDecide: boolean;
  outcomes: string[];
  onAdvance: (
    outcome: string,
    options?: { execute?: boolean; feedback?: string },
  ) => void;
};

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** AI-proposed meeting: confirm a slot or meet now, discuss topics, then decide. */
export function MeetingSetupPanel({
  meeting: initial,
  pendingAdvance,
  pendingAction,
  canDecide,
  outcomes,
  onAdvance,
}: Props) {
  const [meeting, setMeeting] = useState(initial);
  const [requesting, setRequesting] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const trimmed = feedback.trim();
  const busy = pending || pendingAdvance;

  const calendarUrl = useMemo(
    () => (meeting.scheduled_at ? googleCalendarUrl(meeting) : null),
    [meeting],
  );

  function run(
    label: string,
    work: () => Promise<Meeting | void>,
    after?: () => void,
  ) {
    setError(null);
    startTransition(async () => {
      try {
        const next = await work();
        if (next) setMeeting(next);
        after?.();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong");
      }
    });
  }

  function toggleTopic(topicId: string) {
    const topics = meeting.topics.map((topic) =>
      topic.id === topicId ? { ...topic, covered: !topic.covered } : topic,
    );
    run("topics", () =>
      updateMeetingTopicsAction({ meetingId: meeting.id, topics }),
    );
  }

  function saveNotes(topicId: string, notes: string) {
    const topics = meeting.topics.map((topic) =>
      topic.id === topicId ? { ...topic, notes } : topic,
    );
    run("topics", () =>
      updateMeetingTopicsAction({ meetingId: meeting.id, topics }),
    );
  }

  function decide(outcome: string, opts?: { feedback?: string }) {
    run(
      outcome,
      () =>
        finishMeetingAction({
          meetingId: meeting.id,
          outcome: outcome === "approve" ? "approve" : "reject",
          feedback: opts?.feedback,
        }),
      () => onAdvance(outcome, opts),
    );
  }

  const decisions =
    canDecide && (meeting.status === "active" || meeting.status === "confirmed") ? (
      <div className="flex flex-wrap gap-1.5">
        {outcomes.map((outcome) => (
          <Button
            key={outcome}
            type="button"
            size="sm"
            variant={outcome === "reject" ? "outline" : "default"}
            disabled={busy || (outcome === "reject" && requesting)}
            onClick={() =>
              outcome === "reject" ? setRequesting(true) : decide(outcome)
            }
            className={cn(
              "h-8 gap-1.5 text-[12px]",
              outcome === "reject"
                ? "border-[var(--console-line)] bg-white text-[var(--console-ink)] hover:border-teal-300 hover:bg-teal-50 hover:text-teal-900"
                : "bg-teal-700 text-white hover:bg-teal-800",
            )}
          >
            {pendingAction === outcome || (pending && !requesting && outcome === "approve") ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : outcome === "reject" ? (
              <RotateCcw className="size-3.5" />
            ) : (
              <Check className="size-3.5" />
            )}
            {outcome === "approve"
              ? "Go ahead"
              : outcome === "reject"
                ? "Keep working"
                : outcome}
          </Button>
        ))}
      </div>
    ) : null;

  const feedbackForm = requesting ? (
    <form
      className="space-y-2 border-b border-teal-200 bg-teal-50/40 px-5 py-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!trimmed || busy) return;
        decide("reject", { feedback: trimmed });
      }}
    >
      <label
        htmlFor={`meeting-feedback-${meeting.id}`}
        className="block text-[12px] font-medium text-[var(--console-ink)]"
      >
        What should the AI work on next?
      </label>
      <Textarea
        id={`meeting-feedback-${meeting.id}`}
        autoFocus
        value={feedback}
        maxLength={MAX_FEEDBACK_LENGTH}
        onChange={(event) => setFeedback(event.target.value)}
        placeholder="Feedback for the next round of work…"
        className="min-h-24 bg-white text-[13px]"
        disabled={busy}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--console-faint)]">
          {feedback.length}/{MAX_FEEDBACK_LENGTH}
        </span>
        <div className="flex gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setRequesting(false);
              setFeedback("");
            }}
            className="h-8 border-[var(--console-line)] bg-white text-[12px]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={busy || !trimmed}
            className="h-8 gap-1.5 bg-[var(--console-ink)] text-[12px] text-white hover:bg-teal-800"
          >
            {pending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RotateCcw className="size-3.5" />
            )}
            Send & keep working
          </Button>
        </div>
      </div>
    </form>
  ) : null;

  return (
    <section className={cn(card, "ring-teal-300")}>
      <div className="flex flex-wrap items-center gap-3 border-b border-teal-200 bg-teal-50 px-5 py-4">
        <Users className="size-5 shrink-0 text-teal-800" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-teal-900">
            {meeting.status === "proposed"
              ? "AI proposed a meeting"
              : meeting.status === "confirmed"
                ? "Meeting scheduled"
                : "AI meeting"}
          </p>
          <p className="mt-0.5 text-[16px] font-semibold text-[var(--console-ink)]">
            {meeting.title}
          </p>
          {meeting.reason ? (
            <p className="mt-1 text-[12px] text-teal-950/80">{meeting.reason}</p>
          ) : null}
          {meeting.scheduled_at ? (
            <p className="mt-1 text-[12px] text-teal-900/70">
              {formatWhen(meeting.scheduled_at)} · {meeting.duration_minutes} min
            </p>
          ) : (
            <p className="mt-1 text-[12px] text-teal-900/70">
              {meeting.duration_minutes} min · pick a time or meet now
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {meeting.status === "proposed" || meeting.status === "confirmed" ? (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() =>
                run("start", () => startMeetingNowAction({ meetingId: meeting.id }))
              }
              className="h-8 bg-teal-700 text-[12px] text-white hover:bg-teal-800"
            >
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Meet now
            </Button>
          ) : null}
          {calendarUrl ? (
            <a
              href={calendarUrl}
              target="_blank"
              rel="noreferrer"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "h-8 gap-1.5 border-[var(--console-line)] bg-white text-[12px]",
              )}
            >
              <CalendarPlus className="size-3.5" />
              Add to Google Calendar
            </a>
          ) : null}
          {decisions}
        </div>
      </div>

      {error ? (
        <p className="border-b border-red-100 bg-red-50 px-5 py-3 text-[12px] text-red-800">
          {error}
        </p>
      ) : null}
      {feedbackForm}

      {meeting.status === "proposed" ? (
        <div className="space-y-4 px-5 py-4">
          <TopicsList topics={meeting.topics} />
          <div>
            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--console-faint)]">
              Suggested times
            </p>
            <ul className="space-y-2">
              {meeting.suggested_slots.map((slot) => (
                <li
                  key={slot.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--console-panel)]/60 px-3 py-2"
                >
                  <span className="text-[13px] text-[var(--console-ink)]">
                    {slot.label || formatWhen(slot.start)}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      run("confirm", () =>
                        confirmMeetingSlotAction({
                          meetingId: meeting.id,
                          slotStart: slot.start,
                        }),
                      )
                    }
                    className="h-8 border-[var(--console-line)] bg-white text-[12px]"
                  >
                    Confirm
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {meeting.status === "confirmed" ? (
        <div className="space-y-3 px-5 py-4">
          <p className="text-[13px] text-[var(--console-muted)]">
            Meeting is on the calendar. Join when you&apos;re ready to walk the
            topics, or wait until the scheduled time.
          </p>
          <TopicsList topics={meeting.topics} />
        </div>
      ) : null}

      {meeting.status === "active" ? (
        <div className="space-y-4 px-5 py-4">
          <p className="text-[13px] text-[var(--console-muted)]">
            Discuss each topic. Mark covered items, leave notes, then go ahead
            or send the AI back to work.
          </p>
          <ul className="space-y-3">
            {meeting.topics.map((topic) => (
              <li
                key={topic.id}
                className="rounded-lg border border-[var(--console-line)] bg-white px-3 py-3"
              >
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={Boolean(topic.covered)}
                    disabled={busy}
                    onChange={() => toggleTopic(topic.id)}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block text-[13px] font-medium text-[var(--console-ink)]",
                        topic.covered && "line-through opacity-60",
                      )}
                    >
                      {topic.title}
                    </span>
                    {topic.detail ? (
                      <span className="mt-0.5 block text-[12px] text-[var(--console-muted)]">
                        {topic.detail}
                      </span>
                    ) : null}
                  </span>
                </label>
                <Textarea
                  value={topic.notes ?? ""}
                  disabled={busy}
                  placeholder="Notes from the discussion…"
                  className="mt-2 min-h-16 bg-[var(--console-panel)]/40 text-[12px]"
                  onChange={(event) => {
                    const notes = event.target.value;
                    setMeeting((prev) => ({
                      ...prev,
                      topics: prev.topics.map((entry) =>
                        entry.id === topic.id ? { ...entry, notes } : entry,
                      ),
                    }));
                  }}
                  onBlur={(event) => saveNotes(topic.id, event.target.value)}
                />
              </li>
            ))}
          </ul>
          {decisions && !requesting ? (
            <div className="flex justify-end border-t border-[var(--console-line)] pt-3">
              {decisions}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function TopicsList({ topics }: { topics: MeetingTopic[] }) {
  return (
    <div>
      <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--console-faint)]">
        Topics to discuss
      </p>
      <ol className="list-decimal space-y-2 pl-4">
        {topics.map((topic) => (
          <li key={topic.id} className="text-[13px] text-[var(--console-ink)]">
            <span className="font-medium">{topic.title}</span>
            {topic.detail ? (
              <span className="mt-0.5 block text-[12px] text-[var(--console-muted)]">
                {topic.detail}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
