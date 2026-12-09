"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Check, Plus, Sparkles } from "lucide-react";
import {
  addPersonaToProjectAction,
  type PersonaActionState,
} from "@/app/persona-actions";
import type { PersonaDefinition } from "@/lib/personas";
import { cn } from "@/lib/utils";

const initial: PersonaActionState = {};

const CATEGORY_LABEL: Record<PersonaDefinition["category"], string> = {
  engineering: "Engineering",
  design: "Design",
  growth: "Growth",
  data: "Data",
  ops: "Ops",
};

function AddButton({
  personaKey,
  alreadyOnProject,
}: {
  personaKey: string;
  alreadyOnProject: boolean;
}) {
  const [state, action, pending] = useActionState(
    addPersonaToProjectAction,
    initial,
  );

  if (alreadyOnProject) {
    return (
      <Link
        href={`/app/personas/${personaKey}`}
        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
      >
        <Check className="size-3.5" aria-hidden />
        On project
      </Link>
    );
  }

  return (
    <form action={action}>
      <input type="hidden" name="personaKey" value={personaKey} />
      <button
        type="submit"
        disabled={pending}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]",
          pending && "opacity-70",
        )}
      >
        <Plus className="size-3.5" aria-hidden />
        {pending ? "Adding…" : "Add to project"}
      </button>
      {state.error ? (
        <p className="mt-1 text-[11px] text-red-600">{state.error}</p>
      ) : null}
    </form>
  );
}

export function PersonaCatalog({
  catalog,
  onProjectKeys,
  projectName,
}: {
  catalog: PersonaDefinition[];
  onProjectKeys: string[];
  projectName: string;
}) {
  const onProject = new Set(onProjectKeys);

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-5 py-8 md:px-8 md:py-10">
      <header>
        <p className="text-[12px] text-[var(--console-faint)]">
          <Link href="/app/personas" className="hover:text-[var(--console-ink)]">
            Personas
          </Link>
          <span className="mx-1.5">/</span>
          Catalog
        </p>
        <h1 className="mt-1 text-[28px] font-semibold tracking-tight text-[var(--console-ink)]">
          Persona catalog
        </h1>
        <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-[var(--console-muted)]">
          Each persona brings a skillset and requirements. Add one to{" "}
          <span className="text-[var(--console-ink)]">{projectName}</span>{" "}
          when that craft is needed.
        </p>
      </header>

      <ul className="space-y-4">
        {catalog.map((persona) => (
          <li
            key={persona.key}
            className="rounded-xl bg-white px-4 py-4 ring-1 ring-[var(--console-line)]"
            data-testid={`persona-catalog-${persona.key}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--console-faint)]">
                  {CATEGORY_LABEL[persona.category]}
                </p>
                <h2 className="mt-1 text-[16px] font-semibold text-[var(--console-ink)]">
                  {persona.label}
                </h2>
                <p className="mt-1 text-[13px] text-[var(--console-muted)]">
                  {persona.summary}
                </p>
              </div>
              <AddButton
                personaKey={persona.key}
                alreadyOnProject={onProject.has(persona.key)}
              />
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--console-ink)]">
                  <Sparkles className="size-3.5" aria-hidden />
                  Skillsets
                </p>
                <ul className="mt-2 space-y-1.5">
                  {persona.skills.map((skill) => (
                    <li key={skill.id} className="text-[12px]">
                      <span className="font-medium text-[var(--console-ink)]">
                        {skill.label}
                      </span>
                      <span className="text-[var(--console-muted)]">
                        {" "}
                        — {skill.description}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-[12px] font-medium text-[var(--console-ink)]">
                  Requirements
                </p>
                <ul className="mt-2 space-y-1.5">
                  {persona.requirements.map((req) => (
                    <li key={req.id} className="text-[12px]">
                      <span className="font-medium text-[var(--console-ink)]">
                        {req.label}
                      </span>
                      <span className="ml-1 text-[10px] uppercase text-[var(--console-faint)]">
                        {req.severity}
                      </span>
                      <span className="block text-[var(--console-muted)]">
                        {req.description}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
