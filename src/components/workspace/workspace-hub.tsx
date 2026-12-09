"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Bot,
  Cable,
  Crosshair,
  Plus,
  Target,
} from "lucide-react";
import { TargetProgressBar } from "@/components/targets/target-progress-bar";
import type { TargetWithProgress } from "@/lib/targets";
import {
  addWorkspacePackAction,
  disableProjectConnectorAction,
  enableProjectConnectorAction,
  type WorkspaceActionState,
} from "@/app/workspace-actions";
import {
  WorkspaceSwitcher,
  type WorkspaceOption,
} from "@/components/workspace/workspace-switcher";
import type { PackStatus } from "@/lib/packs/types";
import type { WorkspaceProfile } from "@/lib/workspace/types";
import type { WorkspaceConnector } from "@/lib/workspace/connectors";
import type {
  RecommendedAgent,
  RecommendedConnector,
} from "@/lib/workspace/recommendations";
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

function ConnectorToggle({
  connectorKey,
  attached,
}: {
  connectorKey: string;
  attached: boolean;
}) {
  const [state, action, pending] = useActionState(
    attached ? disableProjectConnectorAction : enableProjectConnectorAction,
    initial,
  );
  return (
    <form action={action}>
      <input type="hidden" name="connectorKey" value={connectorKey} />
      <button
        type="submit"
        disabled={pending}
        className={cn(
          "inline-flex h-7 items-center rounded-md px-2.5 text-[11px] ring-1 transition",
          attached
            ? "bg-white text-[var(--console-muted)] ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
            : "bg-primary text-primary-foreground ring-transparent hover:bg-[var(--console-accent-hover)]",
          pending && "opacity-70",
        )}
      >
        {pending ? "…" : attached ? "Remove" : "Add to project"}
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
  projectConnectors = [],
  recommendedAgents = [],
  recommendedConnectors = [],
}: {
  orgName: string;
  profile: WorkspaceProfile;
  packStatuses: PackStatus[];
  targets?: TargetWithProgress[];
  workspaces?: WorkspaceOption[];
  projectConnectors?: WorkspaceConnector[];
  recommendedAgents?: RecommendedAgent[];
  recommendedConnectors?: RecommendedConnector[];
}) {
  const attachedKeys = new Set(projectConnectors.map((c) => c.key));
  const connectorRows =
    recommendedConnectors.length > 0
      ? recommendedConnectors.map((c) => ({
          key: c.key,
          name: c.name,
          description: c.description,
          href: c.href,
          required: c.required,
          attached: attachedKeys.has(c.key),
        }))
      : projectConnectors.map((c) => ({
          key: c.key,
          name: c.name,
          description: c.description,
          href: c.href,
          required: false,
          attached: true,
        }));

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-5 py-8 md:px-8 md:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[12px] text-[var(--console-faint)]">{orgName}</p>
          <h1
            className="mt-1 text-[28px] font-semibold tracking-tight text-[var(--console-ink)]"
            data-testid="workspace-hub-title"
          >
            {profile.name}
          </h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-[var(--console-muted)]">
            {profile.description ||
              "Describe goals for this project, then attach the connectors and agents that move them."}
          </p>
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
            Update goals
          </Link>
        </div>
      </header>

      <section>
        <div className="flex items-center gap-2">
          <Target className="size-4 text-[var(--console-ink)]" aria-hidden />
          <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
            Goals
          </h2>
        </div>
        {profile.objectives.length === 0 ? (
          <p className="mt-3 text-[13px] text-[var(--console-muted)]">
            No goals yet.{" "}
            <Link href="/app/workspace/setup" className="underline">
              Set goals
            </Link>{" "}
            and Consol will recommend agents and connectors.
          </p>
        ) : (
          <ol className="mt-3 space-y-2">
            {profile.objectives.map((o) => (
              <li
                key={o.id}
                className="border-b border-[var(--console-line)] py-3 last:border-b-0"
              >
                <p className="text-[14px] font-medium text-[var(--console-ink)]">
                  {o.priority}. {o.title}
                </p>
                {o.successSignal ? (
                  <p className="mt-1 text-[13px] text-[var(--console-muted)]">
                    Success: {o.successSignal}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crosshair
              className="size-4 text-[var(--console-ink)]"
              aria-hidden
            />
            <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
              Targets
            </h2>
          </div>
          <Link
            href="/app/targets/new"
            className="inline-flex items-center gap-1 text-[12px] text-[var(--console-ink)] underline-offset-2 hover:underline"
          >
            <Plus className="size-3.5" aria-hidden />
            Add target
          </Link>
        </div>
        {targets.length === 0 ? (
          <p className="mt-3 text-[13px] text-[var(--console-muted)]">
            Measurable outcomes for this project — e.g. get to 100 users.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {targets.slice(0, 4).map((t) => (
              <li key={t.id}>
                <Link
                  href={`/app/targets/${t.id}`}
                  className="block rounded-lg bg-white px-3 py-3 ring-1 ring-[var(--console-line)] transition hover:ring-zinc-400"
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
      </section>

      <section>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="size-4 text-[var(--console-ink)]" aria-hidden />
            <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
              Recommended agents
            </h2>
          </div>
          <Link
            href="/app/personas"
            className="text-[12px] text-[var(--console-ink)] underline-offset-2 hover:underline"
          >
            All personas
          </Link>
        </div>
        {recommendedAgents.length === 0 ? (
          <p className="mt-3 text-[13px] text-[var(--console-muted)]">
            Activate a capability below, or{" "}
            <Link href="/app/personas/catalog" className="underline">
              add a craft persona
            </Link>{" "}
            (e.g. WordPress developer) with its skillsets and requirements.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {recommendedAgents.map((agent) => (
              <li
                key={agent.presetId}
                className="flex items-start justify-between gap-3 border-b border-[var(--console-line)] py-3 last:border-b-0"
              >
                <div>
                  <p className="text-[13px] font-medium text-[var(--console-ink)]">
                    {agent.label}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                    {agent.role} — {agent.description}
                  </p>
                </div>
                <Link
                  href="/app/personas/catalog"
                  className="shrink-0 text-[12px] text-[var(--console-ink)] underline-offset-2 hover:underline"
                >
                  Add
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cable className="size-4 text-[var(--console-ink)]" aria-hidden />
            <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
              Project connectors
            </h2>
          </div>
          <Link
            href="/app/connectors"
            className="text-[12px] text-[var(--console-ink)] underline-offset-2 hover:underline"
          >
            Catalog
          </Link>
        </div>
        <p className="mt-1 text-[12px] text-[var(--console-muted)]">
          Attach tools to this project. Org OAuth stays shared; these bindings
          are project-specific.
        </p>
        {connectorRows.length === 0 ? (
          <p className="mt-3 text-[13px] text-[var(--console-muted)]">
            No connectors recommended yet. Add a capability or pick from the
            catalog.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {connectorRows.map((c) => (
              <li
                key={c.key}
                className="flex items-start justify-between gap-3 border-b border-[var(--console-line)] py-3 last:border-b-0"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[var(--console-ink)]">
                    {c.name}
                    {c.required ? (
                      <span className="ml-2 text-[11px] font-normal text-[var(--console-faint)]">
                        required
                      </span>
                    ) : null}
                    {c.attached ? (
                      <span className="ml-2 text-[11px] font-normal text-emerald-700">
                        on project
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                    {c.description}
                  </p>
                  <Link
                    href={c.href}
                    className="mt-1 inline-block text-[11px] text-[var(--console-ink)] underline-offset-2 hover:underline"
                  >
                    Configure
                  </Link>
                </div>
                <ConnectorToggle
                  connectorKey={c.key}
                  attached={c.attached}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
            Capabilities
          </h2>
          <Link
            href="/app#capability-packs"
            className="inline-flex items-center gap-1 text-[12px] text-[var(--console-ink)] underline-offset-2 hover:underline"
          >
            <Plus className="size-3.5" aria-hidden />
            From Home
          </Link>
        </div>
        <ul className="mt-3 space-y-3">
          {packStatuses.map((status) => (
            <li
              key={status.pack.id}
              className="flex flex-col gap-2 rounded-lg bg-white px-3 py-3 ring-1 ring-[var(--console-line)]"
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
                  <AlertTriangle
                    className="mt-0.5 size-3 shrink-0"
                    aria-hidden
                  />
                  <span>
                    Needs{" "}
                    {status.missingConnectors.map((c) => c.name).join(", ")}.
                    Drafts still work.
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

      <section className="border-t border-[var(--console-line)] pt-6">
        <Link
          href="/app/knowledge"
          className="inline-flex items-center gap-2 text-[13px] text-[var(--console-muted)] hover:text-[var(--console-ink)]"
        >
          <BookOpen className="size-4" aria-hidden />
          Knowledge for this project
        </Link>
      </section>
    </div>
  );
}
