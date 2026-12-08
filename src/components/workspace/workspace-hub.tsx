"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  BookOpen,
  Cable,
  Crosshair,
  Database,
  GitBranch,
  Plus,
  Target,
  Users,
  AlertTriangle,
  ArrowRight,
  Briefcase,
} from "lucide-react";
import { TargetProgressBar } from "@/components/targets/target-progress-bar";
import { FavoriteToggle } from "@/components/workspace/favorite-toggle";
import type { TargetWithProgress } from "@/lib/targets";
import {
  addWorkspacePackAction,
  type WorkspaceActionState,
} from "@/app/workspace-actions";
import {
  WorkspaceSwitcher,
  type WorkspaceOption,
} from "@/components/workspace/workspace-switcher";
import type { PackStatus } from "@/lib/packs/types";
import type { WorkspaceProfile } from "@/lib/workspace/types";
import { cn } from "@/lib/utils";

const initial: WorkspaceActionState = {};

function AddPackButton({
  packId,
  activated,
}: {
  packId: string;
  activated: boolean;
}) {
  const [state, action, pending] = useActionState(
    addWorkspacePackAction,
    initial,
  );
  return (
    <form action={action}>
      <input type="hidden" name="packId" value={packId} />
      <button
        type="submit"
        disabled={pending}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] transition",
          activated
            ? "bg-white text-[var(--console-ink)] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
            : "bg-primary text-primary-foreground hover:bg-[var(--console-accent-hover)]",
          pending && "opacity-70",
        )}
      >
        {pending
          ? "Starting…"
          : activated
            ? "Open with Forge"
            : "Add capability"}
        <ArrowRight className="size-3.5" aria-hidden />
      </button>
      {state.error ? (
        <p className="mt-1 text-[11px] text-red-600">{state.error}</p>
      ) : null}
    </form>
  );
}

export function WorkspaceHub({
  orgName,
  profile,
  packStatuses,
  targets = [],
  workspaces = [],
}: {
  orgName: string;
  profile: WorkspaceProfile;
  packStatuses: PackStatus[];
  targets?: TargetWithProgress[];
  workspaces?: WorkspaceOption[];
}) {
  const delivery = [
    { href: "/app/work", label: "Work", icon: Briefcase },
    { href: "/app/flows", label: "Flows", icon: GitBranch },
  ];
  const strategy = [
    { href: "/app/targets", label: "Targets", icon: Crosshair },
    { href: "/app/facts", label: "Facts", icon: Database },
  ];
  const more = [
    { href: "/app/knowledge", label: "Knowledge", icon: BookOpen },
    { href: "/app/teammates", label: "Teammates", icon: Users },
    { href: "/app/connectors", label: "Connectors", icon: Cable },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-5 py-6 md:px-8 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[12px] text-[var(--console-faint)]">{orgName}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <h1
              className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]"
              data-testid="workspace-hub-title"
            >
              {profile.name}
            </h1>
            <FavoriteToggle leafId="overview" />
          </div>
          <p className="mt-1 max-w-2xl text-[13px] text-[var(--console-muted)]">
            {profile.description ||
              "Space home — Delivery, Strategy, and the factory surfaces this Space owns."}
          </p>
          {profile.templateKey ? (
            <p className="mt-1 text-[11px] text-[var(--console-faint)]">
              Template: {profile.templateKey}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
          {workspaces.length > 0 ? (
            <div className="w-full min-w-[200px] sm:w-56">
              <WorkspaceSwitcher
                activeId={profile.id}
                activeName={profile.name}
                workspaces={workspaces}
              />
            </div>
          ) : null}
          <Link
            href="/app/workspace/setup"
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-white px-3 text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
          >
            Re-run setup
          </Link>
        </div>
      </header>

      <section className="rounded-xl bg-[var(--console-surface)] px-5 py-5 ring-1 ring-[var(--console-line)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crosshair
              className="size-4 text-[var(--console-accent)]"
              aria-hidden
            />
            <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
              Targets
            </h2>
          </div>
          <Link
            href="/app/targets/new"
            className="inline-flex items-center gap-1 text-[12px] text-[var(--console-accent)] hover:underline"
          >
            <Plus className="size-3.5" aria-hidden />
            New
          </Link>
        </div>
        {targets.length === 0 ? (
          <p className="mt-2 text-[12px] text-[var(--console-muted)]">
            No measurable targets yet.{" "}
            <Link href="/app/targets/new" className="underline">
              Set one
            </Link>{" "}
            (e.g. get to 100 users) and propose objectives that move toward it.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {targets.slice(0, 4).map((t) => (
              <li key={t.id}>
                <Link
                  href={`/app/targets/${t.id}`}
                  className="block rounded-md bg-white px-3 py-2.5 ring-1 ring-[var(--console-line)] transition hover:ring-[var(--console-accent)]"
                >
                  <p className="text-[13px] font-medium text-[var(--console-ink)]">
                    {t.title}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                    {t.progress.summary}
                  </p>
                  <TargetProgressBar
                    className="mt-2"
                    ratio={t.progress.ratio}
                    achieved={t.progress.achieved}
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {targets.length > 4 ? (
          <Link
            href="/app/targets"
            className="mt-2 inline-block text-[12px] text-[var(--console-accent)] hover:underline"
          >
            View all targets
          </Link>
        ) : null}
      </section>

      <section className="rounded-xl bg-[var(--console-surface)] px-5 py-5 ring-1 ring-[var(--console-line)]">
        <div className="flex items-center gap-2">
          <Target className="size-4 text-[var(--console-accent)]" aria-hidden />
          <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
            Objectives
          </h2>
        </div>
        {profile.objectives.length === 0 ? (
          <p className="mt-2 text-[12px] text-[var(--console-muted)]">
            No objectives yet.{" "}
            <Link href="/app/workspace/setup" className="underline">
              Update setup
            </Link>{" "}
            to add some.
          </p>
        ) : (
          <ol className="mt-3 space-y-2">
            {profile.objectives.map((o) => (
              <li
                key={o.id}
                className="rounded-md bg-white px-3 py-2.5 ring-1 ring-[var(--console-line)]"
              >
                <p className="text-[13px] font-medium text-[var(--console-ink)]">
                  {o.priority}. {o.title}
                </p>
                {o.successSignal ? (
                  <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                    Success: {o.successSignal}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="rounded-xl bg-[var(--console-surface)] px-5 py-5 ring-1 ring-[var(--console-line)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
            Capability packs
          </h2>
          <Link
            href="/app#capability-packs"
            className="inline-flex items-center gap-1 text-[12px] text-[var(--console-accent)] hover:underline"
          >
            <Plus className="size-3.5" aria-hidden />
            From Home
          </Link>
        </div>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {packStatuses.map((status) => (
            <li
              key={status.pack.id}
              className="flex flex-col gap-2 rounded-md bg-white px-3 py-3 ring-1 ring-[var(--console-line)]"
              data-testid={`hub-pack-${status.pack.id}`}
            >
              <div>
                <p className="text-[13px] font-medium text-[var(--console-ink)]">
                  {status.pack.outcome}
                </p>
                <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                  {status.pack.summary}
                </p>
                <p className="mt-1 text-[11px] text-[var(--console-faint)]">
                  {status.activated ? "Active" : "Not activated"}
                </p>
              </div>
              {status.blocked && status.missingConnectors.length > 0 ? (
                <p className="flex items-start gap-1.5 text-[11px] text-amber-800">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden />
                  <span>
                    Needs{" "}
                    {status.missingConnectors.map((c) => c.name).join(", ")}
                    . Drafts still work.
                  </span>
                </p>
              ) : null}
              <AddPackButton
                packId={status.pack.id}
                activated={status.activated}
              />
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl bg-[var(--console-surface)] px-5 py-5 ring-1 ring-[var(--console-line)]">
        <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
          Space lists
        </h2>
        <div className="mt-3 grid gap-4 md:grid-cols-3">
          {(
            [
              { label: "Delivery", items: delivery },
              { label: "Strategy", items: strategy },
              { label: "More", items: more },
            ] as const
          ).map((group) => (
            <div key={group.label}>
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--console-faint)]">
                {group.label}
              </p>
              <ul className="grid gap-2">
                {group.items.map((s) => (
                  <li key={s.href}>
                    <Link
                      href={s.href}
                      className="flex items-center gap-2 rounded-md bg-white px-3 py-2.5 ring-1 ring-[var(--console-line)] transition hover:ring-[var(--console-accent)]"
                    >
                      <s.icon
                        className="size-4 text-[var(--console-accent)]"
                        aria-hidden
                      />
                      <span className="text-[12px] font-medium text-[var(--console-ink)]">
                        {s.label}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
