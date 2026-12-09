"use client";

import { useActionState, useMemo, useState } from "react";
import {
  confirmWorkspaceSetupAction,
  proposeWorkspaceAction,
  type WorkspaceActionState,
} from "@/app/workspace-actions";
import type { WorkspaceSetupProposal } from "@/lib/workspace/types";
import {
  recommendAgentsForPacks,
  recommendConnectorsForPacks,
} from "@/lib/workspace/recommendations";
import { cn } from "@/lib/utils";

type TemplateOption = {
  key: string;
  name: string;
  blurb: string;
};

type PackOption = {
  id: string;
  outcome: string;
  summary: string;
};

const initial: WorkspaceActionState = {};

export function WorkspaceSetupWizard({
  templates,
  packs,
  initialProposal = null,
  workspaceName = "Project",
}: {
  templates: TemplateOption[];
  packs: PackOption[];
  initialProposal?: WorkspaceSetupProposal | null;
  workspaceName?: string;
}) {
  /** When true, stay on the pick step even if a proposal exists (Back). */
  const [forcePick, setForcePick] = useState(false);
  const [templateKey, setTemplateKey] = useState(
    initialProposal?.templateKey ?? "",
  );
  const [description, setDescription] = useState(
    initialProposal?.description ?? "",
  );
  const [proposeState, proposeAction, proposing] = useActionState(
    proposeWorkspaceAction,
    initial,
  );
  const [confirmState, confirmAction, confirming] = useActionState(
    confirmWorkspaceSetupAction,
    initial,
  );

  const reviewProposal = forcePick
    ? null
    : (confirmState.proposal ??
      proposeState.proposal ??
      initialProposal);

  const objectivesJson = useMemo(
    () => JSON.stringify(reviewProposal?.objectives ?? []),
    [reviewProposal],
  );

  const selectedPackIds = useMemo(
    () => reviewProposal?.packIds ?? [],
    [reviewProposal],
  );
  const recommendedAgents = useMemo(
    () => recommendAgentsForPacks(selectedPackIds),
    [selectedPackIds],
  );
  const recommendedConnectors = useMemo(
    () => recommendConnectorsForPacks(selectedPackIds),
    [selectedPackIds],
  );

  if (reviewProposal) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-8 md:px-8">
        <header>
          <p className="text-[12px] text-[var(--console-faint)]">
            {workspaceName} · setup
          </p>
          <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            Confirm goals & recommendations
          </h1>
          <p className="mt-1 text-[13px] text-[var(--console-muted)]">
            Nothing is created until you confirm. Consol will activate packs,
            attach project connectors, and seed the matching agents.
          </p>
          {reviewProposal.rationale ? (
            <p className="mt-3 rounded-md bg-[var(--console-hover)] px-3 py-2 text-[12px] text-[var(--console-muted)]">
              {reviewProposal.rationale}
            </p>
          ) : null}
        </header>

        <form action={confirmAction} className="flex flex-col gap-5">
          <input
            type="hidden"
            name="templateKey"
            value={reviewProposal.templateKey ?? ""}
          />
          <input type="hidden" name="rationale" value={reviewProposal.rationale} />
          <input type="hidden" name="objectivesJson" value={objectivesJson} />

          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium text-[var(--console-ink)]">
              Goals / description
            </span>
            <textarea
              name="description"
              defaultValue={reviewProposal.description}
              rows={4}
              className="rounded-md bg-white px-3 py-2 text-[13px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] outline-none focus:ring-zinc-400"
            />
          </label>

          {reviewProposal.objectives.length > 0 ? (
            <div>
              <p className="text-[12px] font-medium text-[var(--console-ink)]">
                Objectives
              </p>
              <ul className="mt-2 space-y-2">
                {reviewProposal.objectives.map((o) => (
                  <li
                    key={o.id}
                    className="rounded-md bg-white px-3 py-2 ring-1 ring-[var(--console-line)]"
                  >
                    <p className="text-[13px] font-medium text-[var(--console-ink)]">
                      {o.title}
                    </p>
                    {o.successSignal ? (
                      <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                        Success: {o.successSignal}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <fieldset>
            <legend className="text-[12px] font-medium text-[var(--console-ink)]">
              Capability packs
            </legend>
            <ul className="mt-2 space-y-2">
              {packs.map((pack) => {
                const checked = reviewProposal.packIds.includes(pack.id);
                return (
                  <li key={pack.id}>
                    <label className="flex cursor-pointer gap-3 rounded-md bg-white px-3 py-2.5 ring-1 ring-[var(--console-line)] hover:ring-zinc-400">
                      <input
                        type="checkbox"
                        name="packId"
                        value={pack.id}
                        defaultChecked={checked}
                        className="mt-1"
                      />
                      <span>
                        <span className="block text-[13px] font-medium text-[var(--console-ink)]">
                          {pack.outcome}
                        </span>
                        <span className="block text-[12px] text-[var(--console-muted)]">
                          {pack.summary}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          {recommendedAgents.length > 0 ? (
            <div>
              <p className="text-[12px] font-medium text-[var(--console-ink)]">
                Recommended agents
              </p>
              <ul className="mt-2 space-y-1.5">
                {recommendedAgents.map((agent) => (
                  <li
                    key={agent.presetId}
                    className="rounded-md bg-[var(--console-hover)] px-3 py-2 text-[12px] text-[var(--console-muted)]"
                  >
                    <span className="font-medium text-[var(--console-ink)]">
                      {agent.label}
                    </span>
                    {" — "}
                    {agent.description}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {recommendedConnectors.length > 0 ? (
            <div>
              <p className="text-[12px] font-medium text-[var(--console-ink)]">
                Recommended connectors
              </p>
              <p className="mt-1 text-[11px] text-[var(--console-faint)]">
                Attached to this project on confirm. Connect OAuth from the
                catalog when you are ready.
              </p>
              <ul className="mt-2 space-y-1.5">
                {recommendedConnectors.map((c) => (
                  <li
                    key={c.key}
                    className="rounded-md bg-[var(--console-hover)] px-3 py-2 text-[12px] text-[var(--console-muted)]"
                  >
                    <span className="font-medium text-[var(--console-ink)]">
                      {c.name}
                    </span>
                    {c.required ? " · required" : " · suggested"}
                    {" — "}
                    {c.description}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {(confirmState.error || proposeState.error) && (
            <p className="text-[12px] text-red-600" role="alert">
              {confirmState.error || proposeState.error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setForcePick(true)}
              className="inline-flex h-9 items-center rounded-md bg-white px-4 text-[13px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={confirming}
              className={cn(
                "inline-flex h-9 items-center rounded-md bg-primary px-4 text-[13px] text-primary-foreground hover:bg-[var(--console-accent-hover)]",
                confirming && "opacity-70",
              )}
            >
              {confirming ? "Setting up…" : "Confirm & set up project"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-8 md:px-8">
      <header>
        <p className="text-[12px] text-[var(--console-faint)]">
          {workspaceName} · setup
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          Set up your project
        </h1>
        <p className="mt-1 text-[13px] text-[var(--console-muted)]">
          Pick a template or describe your goals. Consol recommends agents and
          connectors — you confirm before anything is created.
        </p>
      </header>

      <form
        action={proposeAction}
        onSubmit={() => setForcePick(false)}
        className="flex flex-col gap-5"
      >
        <fieldset>
          <legend className="text-[12px] font-medium text-[var(--console-ink)]">
            Template
          </legend>
          <ul className="mt-2 grid gap-2 sm:grid-cols-1">
            {templates.map((t) => (
              <li key={t.key}>
                <label
                  className={cn(
                    "flex cursor-pointer gap-3 rounded-md bg-white px-3 py-3 ring-1 transition",
                    templateKey === t.key
                      ? "ring-zinc-900"
                      : "ring-[var(--console-line)] hover:ring-zinc-400",
                  )}
                >
                  <input
                    type="radio"
                    name="templateKey"
                    value={t.key}
                    checked={templateKey === t.key}
                    onChange={() => setTemplateKey(t.key)}
                    className="mt-1"
                  />
                  <span>
                    <span className="block text-[13px] font-medium text-[var(--console-ink)]">
                      {t.name}
                    </span>
                    <span className="block text-[12px] text-[var(--console-muted)]">
                      {t.blurb}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-[var(--console-ink)]">
            Or describe your goals
          </span>
          <textarea
            name="description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            placeholder="e.g. Grow organic traffic for our listing marketplace and ship product changes weekly…"
            className="rounded-md bg-white px-3 py-2 text-[13px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] outline-none focus:ring-zinc-400"
          />
        </label>

        {proposeState.error ? (
          <p className="text-[12px] text-red-600" role="alert">
            {proposeState.error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={proposing || (!templateKey && !description.trim())}
          className={cn(
            "inline-flex h-9 w-fit items-center rounded-md bg-primary px-4 text-[13px] text-primary-foreground hover:bg-[var(--console-accent-hover)] disabled:opacity-50",
            proposing && "opacity-70",
          )}
        >
          {proposing ? "Drafting…" : "Continue to review"}
        </button>
      </form>
    </div>
  );
}
