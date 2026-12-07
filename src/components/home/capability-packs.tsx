"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  ArrowRight,
  BarChart3,
  Handshake,
  Rocket,
  Search,
  AlertTriangle,
} from "lucide-react";
import {
  activatePackAction,
  type ActivatePackState,
} from "@/app/pack-actions";
import type { PackStatus } from "@/lib/packs/types";
import { cn } from "@/lib/utils";

const CATEGORY_ICON = {
  growth: Search,
  partnerships: Handshake,
  product: Rocket,
  insights: BarChart3,
} as const;

const initial: ActivatePackState = {};

function PackCard({ status }: { status: PackStatus }) {
  const { pack, activated, blocked, missingConnectors } = status;
  const Icon = CATEGORY_ICON[pack.category] ?? Rocket;
  const [state, action, pending] = useActionState(activatePackAction, initial);

  return (
    <li
      className="flex h-full flex-col gap-3 rounded-lg bg-white px-4 py-3.5 ring-1 ring-[var(--console-line)]"
      data-testid={`pack-card-${pack.id}`}
      data-activated={activated ? "true" : "false"}
      data-blocked={blocked ? "true" : "false"}
    >
      <div className="flex items-start gap-2.5">
        <Icon
          className="mt-0.5 size-4 shrink-0 text-[var(--console-accent)]"
          aria-hidden
        />
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-[var(--console-ink)]">
            {pack.outcome}
          </p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--console-muted)]">
            {pack.summary}
          </p>
        </div>
      </div>

      {blocked && missingConnectors.length > 0 ? (
        <p className="flex items-start gap-1.5 text-[11px] text-amber-800">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span>
            Needs{" "}
            {missingConnectors.map((c, i) => (
              <span key={c.key}>
                {i > 0 ? ", " : ""}
                <Link
                  href={c.href}
                  className="underline underline-offset-2 hover:text-amber-950"
                >
                  {c.name}
                  {!c.available ? " (soon)" : ""}
                </Link>
              </span>
            ))}
            . You can still activate and draft work.
          </span>
        </p>
      ) : null}

      {state.error ? (
        <p className="text-[12px] text-red-600" role="alert">
          {state.error}
        </p>
      ) : null}

      <form action={action} className="mt-auto">
        <input type="hidden" name="packId" value={pack.id} />
        <button
          type="submit"
          disabled={pending}
          className={cn(
            "inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md px-3 text-[12px] transition",
            activated
              ? "bg-white text-[var(--console-ink)] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
              : "bg-[var(--console-ink)] text-white hover:bg-[var(--console-accent)]",
            pending && "opacity-70",
          )}
        >
          {pending
            ? "Starting…"
            : activated
              ? "Open with Forge"
              : "Get help with this"}
          <ArrowRight className="size-3.5" aria-hidden />
        </button>
      </form>
    </li>
  );
}

/** Outcome-first pairing: activate a pack without knowing SEO/eng jargon. */
export function CapabilityPacksSection({
  statuses,
}: {
  statuses: PackStatus[];
}) {
  return (
    <section
      id="capability-packs"
      className="animate-rise-delay scroll-mt-6 rounded-xl bg-[var(--console-surface)] px-5 py-6 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
      data-testid="capability-packs"
    >
      <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
        Get help with…
      </h2>
      <p className="mt-1 text-[12px] text-[var(--console-muted)]">
        Pick a business outcome. Consol pairs you with a specialist teammate,
        a guided flow, and playbooks — you confirm before anything runs.
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {statuses.map((status) => (
          <PackCard key={status.pack.id} status={status} />
        ))}
      </ul>
    </section>
  );
}
