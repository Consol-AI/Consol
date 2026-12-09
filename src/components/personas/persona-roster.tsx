import Link from "next/link";
import { Bot, Plus, UserRound } from "lucide-react";
import type { WorkspacePersona } from "@/lib/personas";

export function PersonaRoster({
  personas,
  projectName,
}: {
  personas: WorkspacePersona[];
  projectName: string;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-5 py-8 md:px-8 md:py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[12px] text-[var(--console-faint)]">{projectName}</p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight text-[var(--console-ink)]">
            Personas
          </h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-[var(--console-muted)]">
            Craft roles with skillsets and requirements. Add one to this
            project, then request a specific task.
          </p>
        </div>
        <Link
          href="/app/personas/catalog"
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
        >
          <Plus className="size-3.5" aria-hidden />
          Browse catalog
        </Link>
      </header>

      {personas.length === 0 ? (
        <div className="rounded-xl bg-white px-6 py-14 text-center ring-1 ring-[var(--console-line)]">
          <UserRound
            className="mx-auto size-8 text-[var(--console-faint)]"
            aria-hidden
          />
          <p className="mt-4 text-[14px] font-medium text-[var(--console-ink)]">
            No personas on this project
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-[var(--console-muted)]">
            Start with a WordPress developer, engineer, or another craft role.
            Each one declares what it can do and what it needs.
          </p>
          <Link
            href="/app/personas/catalog"
            className="mt-5 inline-flex h-8 items-center rounded-md bg-primary px-3 text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
          >
            Browse catalog
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--console-line)] overflow-hidden rounded-xl bg-white ring-1 ring-[var(--console-line)]">
          {personas.map((persona) => (
            <li key={persona.id}>
              <Link
                href={`/app/personas/${persona.personaKey}`}
                className="flex items-center gap-3 px-4 py-3.5 transition hover:bg-[var(--console-hover)]"
                data-testid={`persona-row-${persona.personaKey}`}
              >
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--console-agent)] text-[var(--console-accent)]">
                  <Bot className="size-3.5" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-[var(--console-ink)]">
                    {persona.name}
                  </p>
                  <p className="mt-0.5 truncate text-[12px] text-[var(--console-muted)]">
                    {persona.role}
                    <span className="text-[var(--console-faint)]">
                      {" "}
                      · {persona.skills.length} skills ·{" "}
                      {persona.requirements.length} requirements
                    </span>
                  </p>
                </div>
                <span className="font-mono text-[11px] text-[var(--console-faint)]">
                  {persona.personaKey}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
