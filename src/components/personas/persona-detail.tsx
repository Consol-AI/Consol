"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Sparkles } from "lucide-react";
import {
  removePersonaFromProjectAction,
  requestPersonaTaskAction,
  type PersonaActionState,
} from "@/app/persona-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type {
  PersonaReadiness,
  PersonaTask,
  WorkspacePersona,
} from "@/lib/personas";
import { cn } from "@/lib/utils";

const initial: PersonaActionState = {};

export function PersonaDetail({
  persona,
  readiness,
  tasks,
  exampleTasks,
  projectName,
}: {
  persona: WorkspacePersona;
  readiness: PersonaReadiness;
  tasks: PersonaTask[];
  exampleTasks: string[];
  projectName: string;
}) {
  const [taskState, taskAction, taskPending] = useActionState(
    requestPersonaTaskAction,
    initial,
  );
  const [removeState, removeAction, removePending] = useActionState(
    removePersonaFromProjectAction,
    initial,
  );

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-5 py-8 md:px-8 md:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[12px] text-[var(--console-faint)]">
            <Link
              href="/app/personas"
              className="hover:text-[var(--console-ink)]"
            >
              Personas
            </Link>
            <span className="mx-1.5">/</span>
            {persona.personaKey}
          </p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight text-[var(--console-ink)]">
            {persona.name}
          </h1>
          <p className="mt-2 text-[14px] text-[var(--console-muted)]">
            {persona.role} on {projectName}
          </p>
          <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-[var(--console-muted)]">
            {persona.brief}
          </p>
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          <Link
            href={`/app/teammates/${persona.teammateSlug}`}
            className="inline-flex h-8 items-center justify-center rounded-md bg-white px-3 text-[12px] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
          >
            Open chat
          </Link>
          <form action={removeAction}>
            <input type="hidden" name="personaKey" value={persona.personaKey} />
            <button
              type="submit"
              disabled={removePending}
              className="text-[11px] text-[var(--console-faint)] underline-offset-2 hover:underline"
            >
              {removePending ? "Removing…" : "Remove from project"}
            </button>
          </form>
          {removeState.error ? (
            <p className="text-[11px] text-red-600">{removeState.error}</p>
          ) : null}
        </div>
      </header>

      <section className="grid gap-6 sm:grid-cols-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-[var(--console-ink)]">
            <Sparkles className="size-4" aria-hidden />
            Skillsets
          </h2>
          <ul className="mt-3 space-y-3">
            {persona.skills.map((skill) => (
              <li key={skill.id} className="border-b border-[var(--console-line)] pb-3 last:border-b-0">
                <p className="text-[13px] font-medium text-[var(--console-ink)]">
                  {skill.label}
                </p>
                <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                  {skill.description}
                </p>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
            Requirements
          </h2>
          <p className="mt-1 text-[12px] text-[var(--console-muted)]">
            What this persona needs from the project before real work.
          </p>
          <ul className="mt-3 space-y-3">
            {readiness.checks.map((check) => (
              <li
                key={check.requirement.id}
                className="border-b border-[var(--console-line)] pb-3 last:border-b-0"
              >
                <div className="flex items-start gap-2">
                  {check.met ? (
                    <Check
                      className="mt-0.5 size-3.5 shrink-0 text-emerald-600"
                      aria-hidden
                    />
                  ) : (
                    <AlertTriangle
                      className={cn(
                        "mt-0.5 size-3.5 shrink-0",
                        check.requirement.severity === "hard"
                          ? "text-amber-600"
                          : "text-[var(--console-faint)]",
                      )}
                      aria-hidden
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[var(--console-ink)]">
                      {check.requirement.label}
                      <span className="ml-1.5 text-[10px] font-normal uppercase text-[var(--console-faint)]">
                        {check.requirement.severity}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                      {check.requirement.description}
                    </p>
                    {!check.met && check.actionHref ? (
                      <Link
                        href={check.actionHref}
                        className="mt-1 inline-block text-[11px] text-[var(--console-ink)] underline-offset-2 hover:underline"
                      >
                        {check.actionLabel ?? "Fix"}
                      </Link>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="rounded-xl bg-white px-4 py-4 ring-1 ring-[var(--console-line)]">
        <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
          Request a task
        </h2>
        <p className="mt-1 text-[12px] text-[var(--console-muted)]">
          Ask this persona to perform specific work. Hard connector
          requirements must be met first; include site/stack context in the
          brief when needed.
        </p>

        {exampleTasks.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-2">
            {exampleTasks.map((example) => (
              <li key={example}>
                <button
                  type="button"
                  className="rounded-md bg-[var(--console-panel)] px-2.5 py-1 text-left text-[11px] text-[var(--console-muted)] hover:text-[var(--console-ink)]"
                  onClick={() => {
                    const title = document.getElementById(
                      "persona-task-title",
                    ) as HTMLInputElement | null;
                    const brief = document.getElementById(
                      "persona-task-brief",
                    ) as HTMLTextAreaElement | null;
                    if (title) title.value = example;
                    if (brief && !brief.value) brief.value = example;
                  }}
                >
                  {example}
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <form action={taskAction} className="mt-4 space-y-3">
          <input type="hidden" name="personaKey" value={persona.personaKey} />
          <div>
            <label
              htmlFor="persona-task-title"
              className="text-[12px] font-medium text-[var(--console-ink)]"
            >
              Title
            </label>
            <Input
              id="persona-task-title"
              name="title"
              required
              className="mt-1"
              placeholder="e.g. Child-theme hero for the homepage"
            />
          </div>
          <div>
            <label
              htmlFor="persona-task-brief"
              className="text-[12px] font-medium text-[var(--console-ink)]"
            >
              Brief / context
            </label>
            <Textarea
              id="persona-task-brief"
              name="brief"
              rows={4}
              className="mt-1"
              placeholder="Staging URL, WP/PHP versions, theme, plugins, constraints…"
            />
          </div>
          {taskState.error ? (
            <p className="text-[12px] text-red-600">{taskState.error}</p>
          ) : null}
          <Button
            type="submit"
            disabled={taskPending}
            className="h-8 rounded-md bg-primary text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
          >
            {taskPending ? "Starting…" : "Request task"}
          </Button>
        </form>
      </section>

      {tasks.length > 0 ? (
        <section>
          <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
            Recent tasks
          </h2>
          <ul className="mt-3 divide-y divide-[var(--console-line)] rounded-xl bg-white ring-1 ring-[var(--console-line)]">
            {tasks.map((task) => (
              <li key={task.id} className="px-4 py-3">
                <p className="text-[13px] font-medium text-[var(--console-ink)]">
                  {task.title}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--console-faint)]">
                  {task.status} · {new Date(task.createdAt).toLocaleString()}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
